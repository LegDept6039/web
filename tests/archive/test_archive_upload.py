"""Local authenticated upload tests; no Synology, Supabase or tunnel access."""

import hashlib
import http.client
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.parse import urlencode
import uuid


SCRIPT = Path(__file__).resolve().parents[2] / "scripts/archive/serve-archive-upload.py"
SPEC = importlib.util.spec_from_file_location("archive_upload_server", SCRIPT)
ARCHIVE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(ARCHIVE)
TOKEN = "local-test-only-token-" + "a" * 40
PDF = b"%PDF-1.7\nnew local test PDF\n%%EOF\n"
OLD_PDF = b"%PDF-1.4\nprevious local test PDF\n%%EOF\n"
PATH = "Resolution/2026/RN2212026.pdf"


class ArchiveUploadTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.root = Path(self.directory.name) / "archive"
        self.root.mkdir()
        for folder in ARCHIVE.ARCHIVE_FOLDERS:
            (self.root / folder).mkdir()
        self.state = Path(self.directory.name) / "private-state"
        self.server = None
        self.start_server()

    def start_server(self):
        self.server = ARCHIVE.create_server(self.root, self.state, TOKEN, port=0)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def stop_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        self.server = None

    def tearDown(self):
        if self.server:
            self.stop_server()
        self.directory.cleanup()

    def request(self, target, method="GET", body=None, headers=None, authenticated=True):
        supplied = {"Authorization": "Bearer " + TOKEN} if authenticated else {}
        supplied.update(headers or {})
        connection = http.client.HTTPConnection(*self.server.server_address, timeout=5)
        try:
            connection.request(method, target, body=body, headers=supplied)
            response = connection.getresponse()
            result = response.read()
            return response.status, dict(response.getheaders()), json.loads(result) if result else None
        finally:
            connection.close()

    def check(self, path=PATH):
        return self.request("/v1/files?" + urlencode({"path": path}))

    def stage(self, path=PATH, expected="absent", payload=PDF, identifier=None):
        identifier = identifier or str(uuid.uuid4())
        result = self.request(
            "/v1/uploads/" + identifier + "?" + urlencode({"path": path, "expected": expected}),
            "PUT", payload, {"Content-Type": "application/pdf"},
        )
        return identifier, result

    def operation(self, identifier, operation):
        return self.request("/v1/uploads/" + identifier + "/" + operation, "POST")

    def write_existing(self, payload=OLD_PDF, path=PATH):
        destination = self.root.joinpath(*path.split("/"))
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(payload)
        return destination

    def test_binds_loopback_and_authenticates_before_any_lookup(self):
        self.assertEqual(self.server.server_address[0], "127.0.0.1")
        for target, method in (("/", "GET"), ("/v1/files?path=../../secret", "GET"), ("/v1/uploads/bad/activate", "POST")):
            for authorization in (None, "Bearer wrong", "Basic wrong"):
                with self.subTest(target=target, authorization=authorization):
                    headers = {"Authorization": authorization} if authorization else {}
                    status, response_headers, payload = self.request(target, method, headers=headers, authenticated=False)
                    self.assertEqual(status, 401)
                    self.assertEqual(payload["code"], "unauthorized")
                    self.assertEqual(response_headers["Cache-Control"], "no-store")
        self.assertTrue(all(not list((self.root / folder).iterdir()) for folder in ARCHIVE.ARCHIVE_FOLDERS))

    def test_existing_check_is_private_and_reports_exact_revision(self):
        self.assertEqual(self.check()[2], {"path": PATH, "exists": False, "revision": None})
        self.write_existing()
        status, headers, payload = self.check()
        self.assertEqual(status, 200)
        self.assertEqual(payload, {"path": PATH, "exists": True, "revision": hashlib.sha256(OLD_PDF).hexdigest()})
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertNotIn("Access-Control-Allow-Origin", headers)

    def test_new_upload_is_staged_then_activated_and_finalized(self):
        identifier, (status, _, payload) = self.stage()
        self.assertEqual((status, payload["state"]), (201, "staged"))
        destination = self.root / PATH
        self.assertFalse(destination.exists())
        marker = destination.with_name("." + destination.name + ".upload-pending")
        self.assertFalse(marker.exists())
        self.assertEqual(self.operation(identifier, "activate")[2]["state"], "active")
        self.assertEqual(destination.read_bytes(), PDF)
        self.assertEqual(json.loads(marker.read_text("utf-8")), {"uploadId": identifier})
        if os.name != "nt":
            self.assertEqual(destination.stat().st_mode & 0o777, 0o640)
            self.assertEqual(marker.stat().st_mode & 0o777, 0o640)
        self.assertEqual(self.operation(identifier, "activate")[0], 200)
        self.assertEqual(self.operation(identifier, "finalize")[2]["state"], "finalized")
        self.assertFalse(marker.exists())
        self.assertEqual(self.operation(identifier, "finalize")[0], 200)
        self.assertEqual(self.operation(identifier, "rollback")[0], 409)
        self.assertEqual(self.check()[2]["revision"], hashlib.sha256(PDF).hexdigest())
        self.assertFalse((self.state / identifier / "staged.pdf").exists())

    def test_leading_zeros_suffix_and_ordinance_destination_are_preserved(self):
        for path in ("Resolution/2026/RN001-A2026.pdf", "Ordinance/2025/ONAO-022025.pdf", "Ordinance/2026/ON0032026.pdf"):
            with self.subTest(path=path):
                identifier, (status, _, _) = self.stage(path=path)
                self.assertEqual(status, 201)
                self.assertEqual(self.operation(identifier, "activate")[0], 200)
                self.assertEqual((self.root / path).read_bytes(), PDF)
                self.assertEqual(self.operation(identifier, "finalize")[0], 200)

    def test_minutes_and_agenda_use_confirmed_calendar_date_names(self):
        paths = (
            "Minutes/2026/MINUTE19102026.pdf",
            "Agenda/2026/AGENDA19102026.pdf",
            "Minutes/2024/MINUTE29022024.pdf",
            "Agenda/2024/AGENDA29022024.pdf",
        )
        for path in paths:
            with self.subTest(path=path):
                self.assertEqual(self.check(path)[2], {"path": path, "exists": False, "revision": None})
                identifier, (status, _, receipt) = self.stage(path=path)
                self.assertEqual((status, receipt["path"]), (201, path))
                self.assertEqual(self.operation(identifier, "activate")[0], 200)
                self.assertEqual((self.root / path).read_bytes(), PDF)
                self.assertEqual(self.check(path)[0], 409)
                self.assertEqual(self.operation(identifier, "finalize")[0], 200)
                self.assertEqual(self.check(path)[2]["revision"], hashlib.sha256(PDF).hexdigest())

    def test_minutes_and_agenda_replacements_require_revision_and_rollback(self):
        for path in ("Minutes/2026/MINUTE19102026.pdf", "Agenda/2026/AGENDA19102026.pdf"):
            with self.subTest(path=path):
                destination = self.write_existing(path=path)
                self.assertEqual(self.stage(path=path)[1][0], 409)
                identifier, (status, _, _) = self.stage(path=path, expected=self.check(path)[2]["revision"])
                self.assertEqual(status, 201)
                self.assertEqual(self.operation(identifier, "activate")[0], 200)
                self.assertEqual(destination.read_bytes(), PDF)
                self.assertEqual(self.operation(identifier, "rollback")[0], 200)
                self.assertEqual(destination.read_bytes(), OLD_PDF)
                self.assertFalse(destination.with_name("." + destination.name + ".upload-pending").exists())
                self.assertEqual(self.check(path)[2]["revision"], hashlib.sha256(OLD_PDF).hexdigest())

    def test_minutes_and_agenda_invalid_dates_years_or_conventions_are_rejected(self):
        for path in (
            "Minutes/2026/MINUTE19102025.pdf", "Agenda/2026/AGENDA19102025.pdf",
            "Minutes/2026/MINUTE20261019.pdf", "Agenda/2026/AGENDA20261019.pdf",
            "Minutes/2026/MINUTE29022026.pdf", "Agenda/2025/AGENDA29022025.pdf",
            "Minutes/2026/MINUTE31042026.pdf", "Agenda/2026/AGENDA00012026.pdf",
            "Minutes/2026/MINUTE19132026.pdf", "Agenda/2026/AGENDA19002026.pdf",
            "Minutes/2026/AGENDA19102026.pdf", "Agenda/2026/MINUTE19102026.pdf",
            "Minutes/2026/MINUTES19102026.pdf", "Agenda/2026/agenda19102026.pdf",
            "Minutes/2026/MINUTE19102026.PDF", "Agenda/2026/AGENDA19102026 (1).pdf",
            "Minutes/2026/legacy-minutes.pdf", "Agenda/2026/legacy-agenda.pdf",
            "Minutes/2026/MINUTE19102026.pdf\n", "Agenda/2026/AGENDA19102026%2f.pdf",
        ):
            with self.subTest(path=path):
                self.assertEqual(self.check(path)[0], 400)
                self.assertEqual(self.stage(path=path)[1][0], 400)

    def test_top_level_type_folders_are_required_and_never_created(self):
        path = "Minutes/2026/MINUTE19102026.pdf"
        (self.root / "Minutes").rmdir()
        self.assertEqual(self.check(path)[0], 503)
        self.assertEqual(self.stage(path=path)[1][0], 503)
        with self.assertRaises(ARCHIVE.ArchiveError) as error:
            self.server.store.destination(path, create=True)
        self.assertEqual(error.exception.code, "archive_folder_unavailable")
        self.assertFalse((self.root / "Minutes").exists())

    def test_activation_creates_only_year_inside_existing_type_folder(self):
        original_mkdir = Path.mkdir
        def no_archive_root_creation(selected, *args, **kwargs):
            if selected.parent == self.root:
                raise AssertionError("The service attempted to create a top-level archive folder")
            return original_mkdir(selected, *args, **kwargs)
        with patch.object(Path, "mkdir", no_archive_root_creation):
            identifier, (status, _, _) = self.stage(path="Agenda/2027/AGENDA01012027.pdf")
            self.assertEqual(status, 201)
            self.assertEqual(self.operation(identifier, "activate")[0], 200)
            self.assertEqual(self.operation(identifier, "finalize")[0], 200)
        self.assertEqual((self.root / "Agenda/2027/AGENDA01012027.pdf").read_bytes(), PDF)

    def test_existing_requires_confirmed_current_revision(self):
        destination = self.write_existing()
        for expected in ("absent", "0" * 64):
            _, (status, _, payload) = self.stage(expected=expected)
            self.assertEqual((status, payload["code"]), (409, "revision_changed"))
            self.assertEqual(destination.read_bytes(), OLD_PDF)
        revision = self.check()[2]["revision"]
        identifier, (status, _, _) = self.stage(expected=revision)
        self.assertEqual(status, 201)
        self.assertEqual(destination.read_bytes(), OLD_PDF)
        self.assertEqual(self.operation(identifier, "activate")[0], 200)
        self.assertEqual(destination.read_bytes(), PDF)
        self.assertEqual((self.state / identifier / "previous.pdf").read_bytes(), OLD_PDF)
        self.assertEqual(self.operation(identifier, "finalize")[0], 200)
        self.assertTrue((self.state / identifier / "previous.pdf").exists())

    def test_failed_database_save_can_restore_previous_pdf(self):
        destination = self.write_existing()
        identifier, _ = self.stage(expected=self.check()[2]["revision"])
        self.assertEqual(self.operation(identifier, "activate")[0], 200)
        self.assertEqual(self.operation(identifier, "rollback")[2]["state"], "rolled_back")
        self.assertEqual(destination.read_bytes(), OLD_PDF)
        self.assertFalse(destination.with_name("." + destination.name + ".upload-pending").exists())
        self.assertEqual(self.operation(identifier, "rollback")[0], 200)
        self.assertEqual(destination.read_bytes(), OLD_PDF)

    def test_failed_new_record_save_removes_only_its_new_pdf(self):
        identifier, _ = self.stage()
        self.assertEqual(self.operation(identifier, "activate")[0], 200)
        self.assertEqual(self.operation(identifier, "rollback")[0], 200)
        self.assertFalse((self.root / PATH).exists())
        self.assertEqual(self.operation(identifier, "rollback")[0], 200)
        self.assertEqual(self.stage()[1][0], 201)

    def test_cancelling_staged_upload_does_not_change_existing_file(self):
        destination = self.write_existing()
        identifier, _ = self.stage(expected=self.check()[2]["revision"])
        self.assertEqual(self.operation(identifier, "rollback")[0], 200)
        self.assertEqual(destination.read_bytes(), OLD_PDF)
        self.assertEqual(self.operation(identifier, "activate")[0], 409)

    def test_concurrent_path_transaction_is_blocked_until_finalized(self):
        first, _ = self.stage()
        _, second = self.stage()
        self.assertEqual((second[0], second[2]["code"]), (409, "archive_busy"))
        self.assertEqual(self.operation(first, "activate")[0], 200)
        _, second = self.stage(expected=hashlib.sha256(PDF).hexdigest())
        self.assertEqual(second[0], 409)
        self.assertEqual(self.operation(first, "finalize")[0], 200)
        self.assertEqual(self.stage(expected=hashlib.sha256(PDF).hexdigest())[1][0], 201)

    def test_existing_file_check_blocks_staged_and_active_transactions(self):
        identifier, _ = self.stage()
        self.assertEqual(self.check()[0], 409)
        self.assertEqual(self.operation(identifier, "rollback")[0], 200)
        self.assertEqual(self.check()[2], {"path": PATH, "exists": False, "revision": None})
        identifier, _ = self.stage()
        self.assertEqual(self.operation(identifier, "activate")[0], 200)
        self.assertEqual(self.check()[0], 409)
        self.assertEqual(self.operation(identifier, "finalize")[0], 200)
        self.assertEqual(self.check()[2], {"path": PATH, "exists": True, "revision": hashlib.sha256(PDF).hexdigest()})

    def test_existing_file_check_blocks_orphan_or_foreign_pending_marker(self):
        destination = self.write_existing()
        marker = destination.with_name("." + destination.name + ".upload-pending")
        for contents in ("orphan invalid metadata", json.dumps({"uploadId": str(uuid.uuid4())})):
            marker.write_text(contents, encoding="utf-8")
            status, _, payload = self.check()
            self.assertEqual((status, payload["code"]), (409, "archive_busy"))
            self.assertEqual(destination.read_bytes(), OLD_PDF)
        marker.unlink()
        self.assertEqual(self.check()[0], 200)

    def test_current_pdf_changed_after_confirmation_is_never_replaced(self):
        destination = self.write_existing()
        identifier, _ = self.stage(expected=self.check()[2]["revision"])
        changed = b"%PDF-1.7\nChanged outside service\n%%EOF"
        destination.write_bytes(changed)
        self.assertEqual(self.operation(identifier, "activate")[0], 409)
        self.assertEqual(destination.read_bytes(), changed)
        self.assertEqual(self.operation(identifier, "rollback")[0], 200)
        self.assertEqual(destination.read_bytes(), changed)

    def test_rollback_refuses_to_destroy_later_external_changes(self):
        identifier, _ = self.stage()
        self.operation(identifier, "activate")
        changed = b"%PDF-1.7\nExternal correction\n%%EOF"
        (self.root / PATH).write_bytes(changed)
        status, _, payload = self.operation(identifier, "rollback")
        self.assertEqual((status, payload["code"]), (409, "revision_changed"))
        self.assertEqual((self.root / PATH).read_bytes(), changed)

    def test_state_survives_restart_without_expiring_or_auto_rollback(self):
        destination = self.write_existing()
        identifier, _ = self.stage(expected=self.check()[2]["revision"])
        self.operation(identifier, "activate")
        self.stop_server()
        self.start_server()
        self.assertEqual(destination.read_bytes(), PDF)
        self.assertTrue(destination.with_name("." + destination.name + ".upload-pending").exists())
        self.assertEqual(self.request("/v1/uploads/" + identifier)[2]["state"], "active")
        self.assertEqual(self.stage(expected=hashlib.sha256(PDF).hexdigest())[1][0], 409)
        self.assertEqual(self.operation(identifier, "rollback")[0], 200)
        self.assertEqual(destination.read_bytes(), OLD_PDF)

    def test_restart_reconciles_crash_after_atomic_activation(self):
        identifier, _ = self.stage()
        self.operation(identifier, "activate")
        record = self.server.store.records[identifier]
        record["state"] = "activating"
        self.server.store.save(record)
        self.stop_server()
        self.start_server()
        self.assertEqual(self.request("/v1/uploads/" + identifier)[2]["state"], "active")
        self.assertEqual((self.root / PATH).read_bytes(), PDF)
        self.assertEqual(self.operation(identifier, "rollback")[0], 200)

    def test_restart_reconciles_crash_before_atomic_activation(self):
        identifier, _ = self.stage()
        record = self.server.store.records[identifier]
        record["state"] = "activating"
        self.server.store.save(record)
        self.stop_server()
        self.start_server()
        self.assertEqual(self.request("/v1/uploads/" + identifier)[2]["state"], "staged")
        self.assertFalse((self.root / PATH).exists())
        self.assertEqual(self.operation(identifier, "activate")[0], 200)

    def test_storage_failure_before_replacement_preserves_old_pdf(self):
        destination = self.write_existing()
        identifier, _ = self.stage(expected=self.check()[2]["revision"])
        with patch.object(self.server.store, "copy_private_to_destination", side_effect=OSError("local disk failure")):
            self.assertEqual(self.operation(identifier, "activate")[0], 503)
        self.assertEqual(destination.read_bytes(), OLD_PDF)
        self.assertTrue(destination.with_name("." + destination.name + ".upload-pending").exists())
        self.assertEqual(self.operation(identifier, "rollback")[0], 200)
        self.assertEqual(destination.read_bytes(), OLD_PDF)
        self.assertFalse(destination.with_name("." + destination.name + ".upload-pending").exists())

    def test_foreign_pending_marker_is_never_replaced_or_removed(self):
        destination = self.write_existing()
        identifier, _ = self.stage(expected=self.check()[2]["revision"])
        marker = destination.with_name("." + destination.name + ".upload-pending")
        foreign_id = str(uuid.uuid4())
        marker.write_text(json.dumps({"uploadId": foreign_id}), encoding="utf-8")
        self.assertEqual(self.operation(identifier, "activate")[0], 409)
        self.assertEqual(self.operation(identifier, "rollback")[0], 409)
        self.assertEqual(json.loads(marker.read_text("utf-8"))["uploadId"], foreign_id)
        self.assertEqual(destination.read_bytes(), OLD_PDF)

    def test_corrupt_staged_pdf_never_replaces_previous_pdf(self):
        destination = self.write_existing()
        identifier, _ = self.stage(expected=self.check()[2]["revision"])
        (self.state / identifier / "staged.pdf").write_bytes(b"%PDF-1.7\nchanged staged bytes")
        self.assertEqual(self.operation(identifier, "activate")[0], 503)
        self.assertEqual(destination.read_bytes(), OLD_PDF)
        self.assertEqual(self.operation(identifier, "rollback")[0], 200)

    def test_restart_finishes_only_an_explicitly_requested_rollback(self):
        destination = self.write_existing()
        identifier, _ = self.stage(expected=self.check()[2]["revision"])
        self.operation(identifier, "activate")
        record = self.server.store.records[identifier]
        record["state"] = "rolling_back"
        self.server.store.save(record)
        self.stop_server()
        self.start_server()
        self.assertEqual(self.request("/v1/uploads/" + identifier)[2]["state"], "rolled_back")
        self.assertEqual(destination.read_bytes(), OLD_PDF)

    def test_rollback_idempotence_preserves_later_pdf(self):
        identifier, _ = self.stage()
        self.operation(identifier, "activate")
        self.operation(identifier, "rollback")
        self.write_existing()
        self.assertEqual(self.operation(identifier, "rollback")[0], 200)
        self.assertEqual((self.root / PATH).read_bytes(), OLD_PDF)

    def test_invalid_types_headers_and_sizes_never_write_a_pdf(self):
        identifier = str(uuid.uuid4())
        target = "/v1/uploads/" + identifier + "?" + urlencode({"path": PATH, "expected": "absent"})
        cases = [
            (b"%PDF-1.7\nhello", {"Content-Type": "text/plain"}, 415),
            (b"not a PDF file", {"Content-Type": "application/pdf"}, 400),
            (b"%PDF-xx invalid", {"Content-Type": "application/pdf"}, 400),
            (b"short", {"Content-Type": "application/pdf"}, 413),
        ]
        for payload, headers, expected_status in cases:
            self.assertEqual(self.request(target, "PUT", payload, headers)[0], expected_status)
        # Reject the declared over-limit size without receiving the body.
        self.assertEqual(self.request(target, "PUT", b"", {"Content-Type": "application/pdf", "Content-Length": str(ARCHIVE.MAX_PDF_BYTES + 1)})[0], 413)
        self.assertFalse((self.root / PATH).exists())

    def test_path_grammar_blocks_traversal_encoding_and_unrelated_folders(self):
        invalid = [
            "", "../secret.pdf", "/Resolution/2026/RN2212026.pdf", "Resolution/2026/../RN2212026.pdf",
            "Resolution/2026/%2e%2e.pdf", "Resolution/2026/RN221%252F2026.pdf", "Resolution\\2026\\RN2212026.pdf",
            "Resolutions/2026/RN2212026.pdf", "Draft/2026/RN2212026.pdf", "Resolution/0999/RN2210999.pdf",
            "Resolution/2026/RN2212025.pdf", "Resolution/2026/ON2212026.pdf", "Resolution/2026/RN2026.pdf",
            "Resolution/2026/RN2212026.PDF", "Resolution/2026/RN221-2026.pdf\n", "Resolution/2026/RN221 2026.pdf",
            "Resolution/2026/RN221..2026.pdf", "Resolution/2026/RN221--A2026.pdf", "Resolution/2026/RN" + "1" * 81 + "2026.pdf",
        ]
        for path in invalid:
            with self.subTest(path=path):
                self.assertEqual(self.check(path)[0], 400)
                self.assertEqual(self.stage(path=path)[1][0], 400)
        self.assertTrue(all(not list((self.root / folder).iterdir()) for folder in ARCHIVE.ARCHIVE_FOLDERS))

    def test_symlink_or_junction_escape_is_rejected(self):
        outside = Path(self.directory.name) / "private"
        outside.mkdir()
        (outside / "RN2212026.pdf").write_bytes(OLD_PDF)
        collection = self.root / "Resolution"
        collection.mkdir(exist_ok=True)
        link = collection / "2026"
        junction = False
        try:
            link.symlink_to(outside, target_is_directory=True)
        except OSError:
            if os.name != "nt":
                raise
            import _winapi
            _winapi.CreateJunction(str(outside), str(link))
            junction = True
        try:
            self.assertEqual(self.check()[0], 400)
            self.assertEqual(self.stage()[1][0], 400)
            self.assertEqual((outside / "RN2212026.pdf").read_bytes(), OLD_PDF)
        finally:
            link.rmdir() if junction else link.unlink()

    def test_non_pdf_existing_file_is_preserved(self):
        destination = self.write_existing(b"private non-PDF")
        self.assertEqual(self.check()[0], 409)
        self.assertEqual(self.stage()[1][0], 409)
        self.assertEqual(destination.read_bytes(), b"private non-PDF")

    def test_no_directory_listing_public_get_or_unknown_endpoint(self):
        for target in ("/", "/Resolution/", "/Resolution/2026/", "/Minutes/", "/Minutes/2026/", "/Agenda/", "/Agenda/2026/", "/" + PATH, "/admin", "/v1/files", "/v1/uploads"):
            self.assertEqual(self.request(target)[0], 404)
        self.assertEqual(self.request("/v1/files?path=" + PATH + "&path=" + PATH)[0], 400)
        self.assertEqual(self.request("/v1/uploads/not-a-uuid/activate", "POST")[0], 400)
        self.assertEqual(self.operation(str(uuid.uuid4()), "activate")[0], 404)

    def test_state_directory_must_be_private_and_outside_archive(self):
        for state in (self.root / "state", self.root):
            with self.assertRaises(ValueError):
                ARCHIVE.UploadStore(self.root, state)
        if os.name != "nt":
            self.assertEqual(self.state.stat().st_mode & 0o777, 0o700)

    def test_same_state_root_cannot_have_two_writer_processes(self):
        with self.assertRaises(OSError):
            ARCHIVE.UploadStore(self.root, self.state)

    def test_short_missing_and_whitespace_tokens_are_rejected(self):
        for token in (None, "", "a" * 31, "a" * 32 + " ", "a" * 513):
            with self.assertRaises(ValueError):
                ARCHIVE.create_server(self.root, Path(self.directory.name) / "unused", token, port=0)


if __name__ == "__main__":
    unittest.main()
