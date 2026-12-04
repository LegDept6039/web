"""Local publication-stub tests; no real archive, Supabase, or tunnel access."""

import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import threading
import time
import unittest
from urllib.parse import parse_qs, quote, urlsplit


SCRIPT = Path(__file__).resolve().parents[2] / "scripts/archive/serve-published-archive.py"
SPEC = importlib.util.spec_from_file_location("published_archive_server", SCRIPT)
ARCHIVE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(ARCHIVE)


class PublicationStub(BaseHTTPRequestHandler):
    mode = "published"
    requests = []

    def log_message(self, *_args):
        pass

    def do_GET(self):
        parsed = urlsplit(self.path)
        path = parse_qs(parsed.query).get("path", [None])[0]
        type(self).requests.append((path, dict(self.headers)))
        mode = type(self).mode
        body = json.dumps({"published": True, "path": path}).encode("utf-8")
        status = 200
        content_type = "application/json"
        cache_control = "no-store"
        if mode in ("draft", "unattached", "unpublished"):
            status, body = 404, b'{"published":false}'
        elif mode == "outage":
            status, body = 503, b'{"error":"backend unavailable"}'
        elif mode == "redirect":
            status, body = 302, b""
        elif mode == "malformed":
            body = b"not JSON"
        elif mode == "wrong-boolean":
            body = json.dumps({"published": 1, "path": path}).encode("utf-8")
        elif mode == "wrong-path":
            body = b'{"published":true,"path":"Resolution/2026/another.pdf"}'
        elif mode == "missing-path":
            body = b'{"published":true}'
        elif mode == "extra-fields":
            body = json.dumps({"published": True, "path": path, "stale": True}).encode("utf-8")
        elif mode == "duplicate-field":
            body = ('{"published":false,"published":true,"path":' + json.dumps(path) + '}').encode("utf-8")
        elif mode == "oversized":
            body = b" " * (ARCHIVE.MAX_PUBLICATION_BYTES + 1) + body
        elif mode == "html":
            content_type, body = "text/html", b"<form>Login</form>"
        elif mode == "cacheable":
            cache_control = "public, max-age=60"
        elif mode == "slow":
            time.sleep(0.3)
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", cache_control)
        self.send_header("Content-Length", str(len(body)))
        if mode == "redirect":
            self.send_header("Location", "/api/archive/published?path=redirect-target")
        if mode == "stale":
            self.send_header("Age", "60")
        if mode == "stale-cdn":
            self.send_header("X-Vercel-Cache", "HIT")
        if mode == "stale-warning":
            self.send_header("Warning", '110 cache "Response is stale"')
        self.end_headers()
        try:
            self.wfile.write(body)
        except OSError:
            pass


class PublishedArchiveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory()
        cls.root = Path(cls.directory.name) / "archive"
        cls.pdf_path = cls.root / "Resolution/2026/RN2212026.pdf"
        cls.pdf_path.parent.mkdir(parents=True)
        cls.payload = b"%PDF-1.7\n" + bytes(range(256)) * 700 + b"\n%%EOF\n"
        cls.pdf_path.write_bytes(cls.payload)
        cls.ordinance_path = cls.root / "Ordinance/2026/ON001-2026 (approved).PDF"
        cls.ordinance_path.parent.mkdir(parents=True)
        cls.ordinance_path.write_bytes(cls.payload)
        cls.minutes_path = cls.root / "Minutes/2026/MINUTE19102026.pdf"
        cls.agenda_path = cls.root / "Agenda/2026/AGENDA19102026.pdf"
        for selected in (cls.minutes_path, cls.agenda_path):
            selected.parent.mkdir(parents=True)
            selected.write_bytes(cls.payload)
        cls.document_paths = (cls.pdf_path, cls.ordinance_path, cls.minutes_path, cls.agenda_path)
        (cls.root / "Resolution/2026/draft.pdf").write_bytes(cls.payload)
        (cls.root / "Resolution/2026/not-a-pdf.pdf").write_text("private non-PDF")
        (cls.root / ".env").write_text("PRIVATE=hidden")
        cls.publication_server = ThreadingHTTPServer(("127.0.0.1", 0), PublicationStub)
        cls.publication_server.daemon_threads = True
        cls.publication_thread = threading.Thread(target=cls.publication_server.serve_forever, daemon=True)
        cls.publication_thread.start()
        cls.publication_url = "http://127.0.0.1:%d/api/archive/published" % cls.publication_server.server_port
        cls.server = ARCHIVE.create_server(
            cls.root,
            cls.publication_url,
            port=0,
            publication_timeout=0.1,
            allow_loopback_http=True,
        )
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)
        cls.publication_server.shutdown()
        cls.publication_server.server_close()
        cls.publication_thread.join(timeout=5)
        cls.directory.cleanup()

    def setUp(self):
        PublicationStub.mode = "published"
        PublicationStub.requests = []

    def request(self, path="/Resolution/2026/RN2212026.pdf", method="GET", headers=None):
        connection = http.client.HTTPConnection(*self.server.server_address, timeout=5)
        try:
            connection.request(method, path, headers=headers or {})
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def test_published_pdf_is_complete_inline_and_never_cached(self):
        status, headers, body = self.request()
        self.assertEqual((status, body), (200, self.payload))
        self.assertEqual(headers["Content-Type"], "application/pdf")
        self.assertEqual(headers["Content-Disposition"], 'inline; filename="RN2212026.pdf"')
        self.assertEqual(int(headers["Content-Length"]), len(self.payload))
        self.assertEqual(headers["Accept-Ranges"], "bytes")
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertEqual(self.server.server_address[0], "127.0.0.1")
        self.assertEqual(PublicationStub.requests[0][0], "Resolution/2026/RN2212026.pdf")

    def test_head_checks_publication_without_sending_body(self):
        status, headers, body = self.request(method="HEAD")
        self.assertEqual((status, body), (200, b""))
        self.assertEqual(int(headers["Content-Length"]), len(self.payload))
        self.assertEqual(len(PublicationStub.requests), 1)

    def test_pending_save_marker_blocks_public_get_head_and_range(self):
        for selected in self.document_paths:
            marker = selected.with_name("." + selected.name + ".upload-pending")
            marker.write_text('{"uploadId":"local-test"}', encoding="utf-8")
            try:
                path = "/" + quote(selected.relative_to(self.root).as_posix(), safe="/")
                for method, request_headers in (("GET", {}), ("HEAD", {}), ("GET", {"Range": "bytes=0-4"})):
                    status, headers, body = self.request(path, method=method, headers=request_headers)
                    self.assertEqual((status, body), (503, b""))
                    self.assertEqual(headers["Cache-Control"], "no-store")
                    self.assertEqual(headers["Retry-After"], "5")
                self.assertEqual(PublicationStub.requests, [])
            finally:
                marker.unlink()
        self.assertEqual(self.request()[0], 200)

    def test_head_range_checks_publication_and_reports_the_selected_length(self):
        status, headers, body = self.request(method="HEAD", headers={"Range": "bytes=0-4"})
        self.assertEqual((status, body), (206, b""))
        self.assertEqual(headers["Content-Length"], "5")
        self.assertEqual(headers["Content-Range"], "bytes 0-4/%d" % len(self.payload))
        self.assertEqual(len(PublicationStub.requests), 1)

    def test_ordinance_with_encoded_spaces_and_uppercase_extension_is_allowed(self):
        request_path = "/" + quote("Ordinance/2026/ON001-2026 (approved).PDF", safe="/")
        status, headers, body = self.request(request_path)
        self.assertEqual((status, body), (200, self.payload))
        self.assertIn('filename="ON001-2026 (approved).PDF"', headers["Content-Disposition"])
        self.assertEqual(PublicationStub.requests[0][0], "Ordinance/2026/ON001-2026 (approved).PDF")

    def test_minutes_and_agenda_check_publication_and_stream_inline_ranges(self):
        for selected in (self.minutes_path, self.agenda_path):
            path = selected.relative_to(self.root).as_posix()
            for method in ("GET", "HEAD"):
                with self.subTest(path=path, method=method):
                    status, headers, body = self.request("/" + path, method=method, headers={"Range": "bytes=0-4"})
                    self.assertEqual(status, 206)
                    self.assertEqual(headers["Content-Type"], "application/pdf")
                    self.assertEqual(headers["Cache-Control"], "no-store")
                    self.assertEqual(body, b"%PDF-" if method == "GET" else b"")
                    self.assertEqual(PublicationStub.requests[-1][0], path)

    def test_minutes_and_agenda_preserve_safe_legacy_pdf_basenames(self):
        for folder in ("Minutes", "Agenda"):
            selected = self.root / folder / "2026/session record (signed).PDF"
            selected.write_bytes(self.payload)
            try:
                path = selected.relative_to(self.root).as_posix()
                status, _, body = self.request("/" + quote(path, safe="/"))
                self.assertEqual((status, body), (200, self.payload))
                self.assertEqual(PublicationStub.requests[-1][0], path)
            finally:
                selected.unlink()

    def test_minutes_and_agenda_drafts_unattached_and_unpublished_are_denied(self):
        for mode in ("draft", "unattached", "unpublished"):
            PublicationStub.mode = mode
            for selected in (self.minutes_path, self.agenda_path):
                for method in ("GET", "HEAD"):
                    path = "/" + selected.relative_to(self.root).as_posix()
                    status, headers, body = self.request(path, method=method, headers={"Range": "bytes=0-4"})
                    self.assertEqual(status, 404)
                    self.assertEqual(headers["Cache-Control"], "no-store")
                    self.assertNotIn(b"%PDF-", body)

    def test_draft_unattached_and_unpublished_are_not_served(self):
        for mode in ("draft", "unattached", "unpublished"):
            for method in ("GET", "HEAD"):
                with self.subTest(mode=mode, method=method):
                    PublicationStub.mode = mode
                    status, headers, body = self.request(method=method)
                    self.assertEqual(status, 404)
                    self.assertEqual(headers["Cache-Control"], "no-store")
                    self.assertNotIn(b"%PDF-", body)

    def test_unpublishing_blocks_the_next_get_head_and_range(self):
        self.assertEqual(self.request()[0], 200)
        PublicationStub.mode = "unpublished"
        self.assertEqual(self.request()[0], 404)
        self.assertEqual(self.request(method="HEAD")[0], 404)
        self.assertEqual(self.request(headers={"Range": "bytes=0-4"})[0], 404)
        self.assertEqual(len(PublicationStub.requests), 4)

    def test_publication_outages_malformed_stale_and_redirects_fail_closed(self):
        modes = (
            "outage", "malformed", "wrong-boolean", "wrong-path", "missing-path", "extra-fields", "duplicate-field",
            "oversized", "html", "cacheable", "stale", "stale-cdn", "stale-warning", "redirect", "slow",
        )
        for mode in modes:
            with self.subTest(mode=mode):
                PublicationStub.mode = mode
                count_before = len(PublicationStub.requests)
                status, headers, body = self.request()
                self.assertEqual((status, body), (503, b""))
                self.assertEqual(headers["Cache-Control"], "no-store")
                self.assertEqual(len(PublicationStub.requests), count_before + 1)

    def test_no_stale_allowance_is_reused_during_an_outage(self):
        self.assertEqual(self.request()[0], 200)
        PublicationStub.mode = "outage"
        self.assertEqual(self.request()[0], 503)
        self.assertEqual(self.request(method="HEAD")[0], 503)
        self.assertEqual(self.request(headers={"Range": "bytes=0-4"})[0], 503)
        self.assertEqual(len(PublicationStub.requests), 4)

    def test_valid_ranges_are_checked_individually_and_stream_correct_bytes(self):
        cases = [
            ("bytes=0-4", 0, 4),
            ("bytes=65530-65550", 65530, 65550),
            ("bytes=100-", 100, len(self.payload) - 1),
            ("bytes=-10", len(self.payload) - 10, len(self.payload) - 1),
            ("bytes=0-999999", 0, len(self.payload) - 1),
        ]
        for value, start, end in cases:
            with self.subTest(value=value):
                status, headers, body = self.request(headers={"Range": value})
                self.assertEqual(status, 206)
                self.assertEqual(body, self.payload[start : end + 1])
                self.assertEqual(headers["Content-Range"], "bytes %d-%d/%d" % (start, end, len(self.payload)))
                self.assertEqual(int(headers["Content-Length"]), end - start + 1)
        self.assertEqual(len(PublicationStub.requests), len(cases))

    def test_invalid_ranges_are_416_after_live_publication_check(self):
        ranges = ["bytes=999999-", "bytes=4-3", "bytes=-0", "bytes=-", "bytes=a-b", "items=0-4", "bytes=0-4,10-20"]
        for value in ranges:
            with self.subTest(value=value):
                status, headers, body = self.request(headers={"Range": value})
                self.assertEqual((status, body), (416, b""))
                self.assertEqual(headers["Content-Range"], "bytes */%d" % len(self.payload))
        self.assertEqual(len(PublicationStub.requests), len(ranges))

    def test_if_range_without_validator_gets_full_pdf(self):
        status, _, body = self.request(headers={"Range": "bytes=0-4", "If-Range": '"unknown"'})
        self.assertEqual((status, body), (200, self.payload))

    def test_root_private_paths_traversal_and_invalid_names_are_404(self):
        paths = [
            "/", "/.env", "/admin", "/Resolution", "/Resolution/2026/", "/Minutes", "/Minutes/2026/", "/Agenda", "/Agenda/2026/", "/Agendas/2026/AGENDA19102026.pdf", "/Resolutions/2026/RN2212026.pdf",
            "/resolution/2026/RN2212026.pdf", "/Resolution/026/RN2212026.pdf", "/Resolution/0999/RN2212026.pdf",
            "/Resolution/10000/RN2212026.pdf", "/Resolution/2026/../RN2212026.pdf", "/Resolution/2026/%2e%2e%2fRN2212026.pdf",
            "/Resolution/2026/%252e%252e%252fRN2212026.pdf", "//Resolution/2026/RN2212026.pdf",
            "/Resolution/2026/.RN2212026.pdf", "/Resolution/2026/RN..2212026.pdf", "/Resolution/2026/RN2212026.pdf/",
            "/Resolution/2026/RN2212026.pdf?download=1", "/Resolution/2026/RN2212026.pdf%3Fdownload=1",
            "/Resolution/2026/RN2212026%23.pdf", "/Resolution/2026/RN2212026%0a.pdf", "/Resolution/2026/RN2212026%5c.pdf",
            "/Resolution/2026/RN2212026:private.pdf", "/Resolution/2026/" + "a" * 177 + ".pdf",
        ]
        for path in paths:
            with self.subTest(path=path):
                status, headers, body = self.request(path)
                self.assertEqual(status, 404)
                self.assertEqual(headers["Cache-Control"], "no-store")
                self.assertNotIn(b"%PDF-", body)
                self.assertNotIn(b"Directory listing", body)
                self.assertNotIn(b"PRIVATE=hidden", body)
        self.assertEqual(len(PublicationStub.requests), 0)

    def test_symlink_or_junction_escape_is_rejected(self):
        outside_directory = Path(self.directory.name) / "private"
        outside_directory.mkdir(exist_ok=True)
        outside = outside_directory / "private.pdf"
        outside.write_bytes(self.payload)
        link = self.root / "Resolution/2026/outside.pdf"
        junction = None
        try:
            link.symlink_to(outside)
        except OSError as error:
            if os.name != "nt":
                self.skipTest("Creating symlinks requires OS permission: %s" % error)
            # Windows file symlinks need elevated permission on some hosts.
            # An actual directory junction tests the same escape boundary.
            import _winapi

            junction = self.root / "Resolution/2027"
            _winapi.CreateJunction(str(outside_directory), str(junction))
        try:
            request_path = "/Resolution/2027/private.pdf" if junction else "/Resolution/2026/outside.pdf"
            self.assertEqual(self.request(request_path)[0], 404)
            self.assertEqual(len(PublicationStub.requests), 0)
        finally:
            if junction:
                junction.rmdir()
            else:
                link.unlink()

    def test_missing_and_non_pdf_files_are_not_served(self):
        for path in ("/Resolution/2026/missing.pdf", "/Resolution/2026/not-a-pdf.pdf"):
            with self.subTest(path=path):
                self.assertEqual(self.request(path)[0], 404)
        self.assertEqual(len(PublicationStub.requests), 0)

    def test_incoming_credentials_are_never_forwarded_to_publication_endpoint(self):
        status, _, _ = self.request(headers={"Authorization": "Bearer visitor-test-value", "Cookie": "staff_session=test-value"})
        self.assertEqual(status, 200)
        _, received_headers = PublicationStub.requests[0]
        received = {name.lower(): value for name, value in received_headers.items()}
        self.assertNotIn("authorization", received)
        self.assertNotIn("cookie", received)
        self.assertEqual(received["cache-control"], "no-cache, no-store")

    def test_write_methods_are_unavailable(self):
        for method in ("POST", "PUT", "PATCH", "DELETE"):
            with self.subTest(method=method):
                self.assertEqual(self.request(method=method)[0], 405)
                self.assertEqual(self.request("/admin", method=method)[0], 404)

    def test_cli_endpoint_validation_rejects_auth_queries_and_plain_http(self):
        for url in (
            "http://preview.example/api/archive/published", self.publication_url,
            "https://user:password@preview.example/api/archive/published",
            "https://preview.example/api/archive/published?token=test",
            "https://preview.example/api/archive/published#fragment",
            "https://preview.example/other", "https://preview.example:99999/api/archive/published",
        ):
            with self.subTest(url=url):
                with self.assertRaises(ValueError):
                    ARCHIVE.PublicationVerifier(url)
        ARCHIVE.PublicationVerifier("https://preview.example/api/archive/published")


if __name__ == "__main__":
    unittest.main()
