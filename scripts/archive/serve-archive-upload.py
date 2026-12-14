#!/usr/bin/env python3
"""Authenticated, transactional PDF writer; never use as the public reader.

Bind only to 127.0.0.1:8766 and expose it through a separate HTTPS tunnel.
ARCHIVE_UPLOAD_TOKEN must contain at least 32 random characters. Only the
Next.js server holds that token; browsers use the existing staff Server Action.
Transaction data and retained backups live outside the served archive root.
"""

import argparse
from datetime import date, datetime, timezone
import hashlib
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import shutil
import stat
import threading
from urllib.parse import parse_qsl, urlsplit
import uuid


MAX_PDF_BYTES = 10 * 1024 * 1024
REVISION = re.compile(r"[0-9a-f]{64}\Z")
NUMBER = re.compile(r"[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\Z")
ARCHIVE_FOLDERS = ("Resolution", "Ordinance", "Minutes", "Agenda")
PENDING = {"staged", "activating", "active", "rolling_back", "conflicted"}


class ArchiveError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code = status, code


def canonical_path(value):
    if not isinstance(value, str) or len(value) > 180:
        raise ArchiveError(400, "invalid_path", "Invalid generated archive path.")
    parts = value.split("/")
    if len(parts) != 3 or parts[0] not in ARCHIVE_FOLDERS:
        raise ArchiveError(400, "invalid_path", "Use Resolution, Ordinance, Minutes or Agenda and a four-digit year.")
    folder, year, filename = parts
    if re.fullmatch(r"[1-9][0-9]{3}", year) is None:
        raise ArchiveError(400, "invalid_path", "Use a four-digit archive year.")
    if folder in ("Minutes", "Agenda"):
        prefix = "MINUTE" if folder == "Minutes" else "AGENDA"
        matched = re.fullmatch(prefix + r"([0-9]{2})([0-9]{2})([1-9][0-9]{3})[.]pdf", filename)
        if matched is None or matched[3] != year:
            raise ArchiveError(400, "invalid_path", "The PDF filename must match its document type, date and archive year.")
        try:
            date(int(matched[3]), int(matched[2]), int(matched[1]))
        except ValueError:
            raise ArchiveError(400, "invalid_path", "The PDF filename must contain a real date in DDMMYYYY order.") from None
        return value
    prefix = "RN" if folder == "Resolution" else "ON"
    if not filename.startswith(prefix) or not filename.endswith(year + ".pdf"):
        raise ArchiveError(400, "invalid_path", "The generated PDF filename must match its document type and year.")
    number = filename[len(prefix):-(len(year) + 4)]
    if len(number) > 80 or NUMBER.fullmatch(number) is None:
        raise ArchiveError(400, "invalid_path", "Invalid generated document number.")
    return value


def upload_id(value):
    try:
        parsed = uuid.UUID(value)
    except (ValueError, AttributeError, TypeError):
        raise ArchiveError(400, "invalid_upload_id", "Use a UUID version 4 upload ID.") from None
    if parsed.version != 4 or str(parsed) != value:
        raise ArchiveError(400, "invalid_upload_id", "Use a UUID version 4 upload ID.")
    return value


def valid_pdf(payload):
    return 8 <= len(payload) <= MAX_PDF_BYTES and re.match(rb"%PDF-(?:1|2)[.][0-9]", payload) is not None


def digest_file(path):
    digest = hashlib.sha256()
    descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    with os.fdopen(descriptor, "rb") as source:
        if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            raise ArchiveError(400, "unsafe_path", "The archive destination is not a regular file.")
        if source.read(5) != b"%PDF-":
            raise ArchiveError(409, "not_pdf", "The destination exists but is not a PDF; it was preserved.")
        source.seek(0)
        for chunk in iter(lambda: source.read(64 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def is_link(path):
    info = path.lstat()
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400))


def sync_directory(path):
    # Linux supports directory fsync; Windows local tests do not.
    if os.name != "nt":
        descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
        try:
            os.fsync(descriptor)
        finally:
            os.close(descriptor)


def atomic_bytes(path, payload, mode=0o600):
    temporary = path.with_name("." + path.name + "." + uuid.uuid4().hex + ".tmp")
    try:
        with temporary.open("xb") as destination:
            os.chmod(temporary, mode)
            destination.write(payload)
            destination.flush()
            os.fsync(destination.fileno())
        os.replace(temporary, path)
        sync_directory(path.parent)
    finally:
        temporary.unlink(missing_ok=True)


def atomic_copy(path, source):
    """Retain an existing PDF without buffering an unbounded file in memory."""
    temporary = path.with_name("." + path.name + "." + uuid.uuid4().hex + ".tmp")
    try:
        with temporary.open("xb") as destination:
            os.chmod(temporary, 0o600)
            shutil.copyfileobj(source, destination, 64 * 1024)
            destination.flush()
            os.fsync(destination.fileno())
        os.replace(temporary, path)
        sync_directory(path.parent)
    finally:
        temporary.unlink(missing_ok=True)


class UploadStore:
    def __init__(self, archive_root, state_root):
        self.root = Path(archive_root).expanduser().resolve(strict=True)
        if not self.root.is_dir():
            raise ValueError("Archive root must be an existing directory.")
        supplied_state = Path(state_root).expanduser().absolute()
        supplied_state.mkdir(parents=True, mode=0o700, exist_ok=True)
        if is_link(supplied_state):
            raise ValueError("State root cannot be a symlink or junction.")
        self.state = supplied_state.resolve(strict=True)
        if self.state.is_relative_to(self.root) or self.root.is_relative_to(self.state):
            raise ValueError("Private state must be outside and separate from the archive root.")
        os.chmod(self.state, 0o700)
        self.mutex = threading.RLock()
        self.claims = {}
        self.records = {}
        self.process_lock = (self.state / ".service.lock").open("a+b")
        try:
            if os.name == "nt":
                import msvcrt
                self.process_lock.seek(0)
                self.process_lock.write(b"0")
                self.process_lock.flush()
                self.process_lock.seek(0)
                msvcrt.locking(self.process_lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(self.process_lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.load()
        except BaseException:
            self.process_lock.close()
            raise

    def close(self):
        self.process_lock.close()

    def transaction_directory(self, identifier):
        return self.state / upload_id(identifier)

    def save(self, record):
        directory = self.transaction_directory(record["uploadId"])
        directory.mkdir(mode=0o700, exist_ok=True)
        atomic_bytes(directory / "transaction.json", (json.dumps(record, sort_keys=True) + "\n").encode("utf-8"))
        self.records[record["uploadId"]] = record

    def load(self):
        for directory in self.state.iterdir():
            if directory.name.startswith("."):
                continue
            identifier = upload_id(directory.name)
            if is_link(directory) or not directory.is_dir():
                raise ValueError("Invalid private transaction directory.")
            metadata = directory / "transaction.json"
            if not metadata.exists():
                # A crash before the first metadata commit never changed a PDF.
                continue
            if is_link(metadata) or metadata.stat().st_size > 4096:
                raise ValueError("Invalid private transaction metadata.")
            record = json.loads(metadata.read_text("utf-8"))
            if (
                record.get("uploadId") != identifier or canonical_path(record.get("path")) != record["path"]
                or record.get("state") not in PENDING | {"rolled_back", "finalized"}
                or REVISION.fullmatch(record.get("revision", "")) is None
                or (record.get("expected") != "absent" and REVISION.fullmatch(record.get("expected", "")) is None)
            ):
                raise ValueError("Invalid private transaction metadata.")
            self.records[identifier] = record
            if record["state"] in PENDING:
                if record["path"] in self.claims:
                    raise ValueError("Conflicting saved archive transactions; manual recovery is required.")
                self.claims[record["path"]] = identifier
        # Never expire/roll back active uploads automatically: their DB save may
        # already have committed. Only finish explicitly requested rollback.
        for record in list(self.records.values()):
            if record["state"] == "activating":
                self.reconcile(record)
            elif record["state"] == "rolling_back":
                self.rollback(record["uploadId"])
            elif record["state"] in ("finalized", "rolled_back"):
                self.remove_marker(record)

    def destination(self, relative, create=False):
        canonical_path(relative)
        folder, year, filename = relative.split("/")
        current = self.root / folder
        # Type directories are provisioned by the archive operator. Never ask
        # the upload account to create directories at the shared archive root.
        if not current.exists() and not current.is_symlink():
            raise ArchiveError(503, "archive_folder_unavailable", "The archive type folder is missing or unavailable. Ask the archive operator to restore its mount.")
        if is_link(current) or not current.is_dir() or not current.resolve(strict=True).is_relative_to(self.root):
            raise ArchiveError(400, "unsafe_path", "Archive symlinks and junctions are not supported.")
        current = current / year
        if not current.exists() and not current.is_symlink():
            if create:
                try:
                    current.mkdir(mode=0o750)
                except FileExistsError:
                    pass
            else:
                return current / filename
        if is_link(current) or not current.is_dir() or not current.resolve(strict=True).is_relative_to(self.root):
            raise ArchiveError(400, "unsafe_path", "Archive symlinks and junctions are not supported.")
        destination = current / filename
        if destination.exists() or destination.is_symlink():
            if is_link(destination) or not destination.is_file() or not destination.resolve(strict=True).is_relative_to(self.root):
                raise ArchiveError(400, "unsafe_path", "The archive destination is not a regular file.")
        return destination

    def current_revision(self, relative):
        selected = self.destination(relative)
        try:
            return digest_file(selected)
        except FileNotFoundError:
            return None

    def check(self, relative):
        with self.mutex:
            if relative in self.claims:
                raise ArchiveError(409, "archive_busy", "A save for this PDF is pending. Finish or recover that save before linking it.")
            pending = self.marker({"path": relative})
            if pending.exists() or pending.is_symlink():
                raise ArchiveError(409, "archive_busy", "This PDF has a pending save marker. Finish or recover that save before linking it.")
            revision = self.current_revision(relative)
            return {"path": relative, "exists": revision is not None, "revision": revision}

    def receipt(self, record):
        return {key: record[key] for key in ("uploadId", "path", "revision", "state")}

    def marker(self, record):
        destination = self.destination(record["path"])
        return destination.with_name("." + destination.name + ".upload-pending")

    def marker_owner(self, marker):
        if not marker.exists() and not marker.is_symlink():
            return None
        if is_link(marker) or not marker.is_file() or marker.stat().st_size > 4096:
            raise ArchiveError(409, "archive_busy", "A pending PDF marker requires manual recovery.")
        try:
            payload = json.loads(marker.read_text("utf-8"))
            return upload_id(payload["uploadId"])
        except (ValueError, KeyError, TypeError):
            raise ArchiveError(409, "archive_busy", "A pending PDF marker requires manual recovery.") from None

    def ensure_marker(self, record):
        marker = self.marker(record)
        owner = self.marker_owner(marker)
        if owner is not None and owner != record["uploadId"]:
            raise ArchiveError(409, "archive_busy", "Another pending save owns this PDF.")
        if owner is None:
            atomic_bytes(marker, (json.dumps({"uploadId": record["uploadId"]}) + "\n").encode("utf-8"), mode=0o640)

    def remove_marker(self, record):
        marker = self.marker(record)
        owner = self.marker_owner(marker)
        if owner is None:
            return
        if owner != record["uploadId"]:
            raise ArchiveError(409, "archive_busy", "A different save owns the pending PDF marker; it was preserved.")
        marker.unlink()
        sync_directory(marker.parent)

    def record(self, identifier):
        upload_id(identifier)
        if identifier not in self.records:
            raise ArchiveError(404, "unknown_upload", "Upload transaction not found.")
        return self.records[identifier]

    def stage(self, identifier, relative, expected, payload):
        upload_id(identifier)
        canonical_path(relative)
        if expected != "absent" and REVISION.fullmatch(expected) is None:
            raise ArchiveError(400, "invalid_revision", "A current revision or absent is required.")
        if not valid_pdf(payload):
            raise ArchiveError(400, "invalid_pdf", "Select a PDF up to 10 MB with a valid PDF header.")
        with self.mutex:
            if identifier in self.records:
                raise ArchiveError(409, "upload_exists", "This upload ID is already used.")
            if relative in self.claims:
                raise ArchiveError(409, "archive_busy", "Another save for this PDF is pending. Finish or recover that save first.")
            current = self.current_revision(relative)
            if current != (None if expected == "absent" else expected):
                raise ArchiveError(409, "revision_changed", "The PDF changed. Check it again and explicitly confirm replacement.")
            directory = self.transaction_directory(identifier)
            directory.mkdir(mode=0o700)
            atomic_bytes(directory / "staged.pdf", payload)
            record = {
                "uploadId": identifier, "path": relative, "expected": expected,
                "revision": hashlib.sha256(payload).hexdigest(), "state": "staged",
                "createdAt": datetime.now(timezone.utc).isoformat(),
            }
            self.save(record)
            self.claims[relative] = identifier
            return self.receipt(record)

    def copy_private_to_destination(self, source, destination, identifier):
        if is_link(source) or not source.is_file():
            raise ArchiveError(503, "transaction_unavailable", "Private staged data is unavailable; the previous PDF was preserved.")
        # A process crash can leave a hidden candidate behind. A fresh random
        # name lets recovery retry safely without treating it as a public PDF.
        temporary = destination.with_name(".archive-upload-" + identifier + "-" + uuid.uuid4().hex + ".tmp")
        try:
            with source.open("rb") as incoming, temporary.open("xb") as outgoing:
                os.chmod(temporary, 0o640)
                shutil.copyfileobj(incoming, outgoing, 64 * 1024)
                outgoing.flush()
                os.fsync(outgoing.fileno())
            # Revalidate the directory immediately before the atomic move.
            if self.destination(destination.relative_to(self.root).as_posix(), create=True) != destination:
                raise ArchiveError(400, "unsafe_path", "Archive destination changed.")
            os.replace(temporary, destination)
            sync_directory(destination.parent)
        finally:
            temporary.unlink(missing_ok=True)

    def reconcile(self, record):
        current = self.current_revision(record["path"])
        previous = None if record["expected"] == "absent" else record["expected"]
        if current == record["revision"]:
            record["state"] = "active"
        elif current == previous:
            record["state"] = "staged"
        else:
            record["state"] = "conflicted"
        self.save(record)

    def activate(self, identifier):
        with self.mutex:
            record = self.record(identifier)
            if record["state"] == "activating":
                self.reconcile(record)
            if record["state"] in ("active", "finalized"):
                if self.current_revision(record["path"]) != record["revision"]:
                    raise ArchiveError(409, "revision_changed", "The PDF changed; it was preserved.")
                if record["state"] == "finalized":
                    self.remove_marker(record)
                return self.receipt(record)
            if record["state"] != "staged":
                raise ArchiveError(409, "invalid_state", "This upload cannot be activated.")
            previous = None if record["expected"] == "absent" else record["expected"]
            if self.current_revision(record["path"]) != previous:
                raise ArchiveError(409, "revision_changed", "The destination changed before saving. No file was replaced.")
            destination = self.destination(record["path"], create=True)
            # The read-only server denies this exact PDF until the database
            # commit is followed by finalize, or a failed save is rolled back.
            self.ensure_marker(record)
            directory = self.transaction_directory(identifier)
            staged = directory / "staged.pdf"
            if digest_file(staged) != record["revision"]:
                raise ArchiveError(503, "transaction_unavailable", "Staged PDF verification failed; the previous PDF was preserved.")
            if previous is not None:
                backup = directory / "previous.pdf"
                with destination.open("rb") as source:
                    atomic_copy(backup, source)
                if digest_file(backup) != previous:
                    raise ArchiveError(409, "revision_changed", "The destination changed while preparing the backup. No file was replaced.")
            record["state"] = "activating"
            self.save(record)
            self.copy_private_to_destination(staged, destination, identifier)
            record["state"] = "active"
            self.save(record)
            return self.receipt(record)

    def rollback(self, identifier):
        with self.mutex:
            record = self.record(identifier)
            if record["state"] == "activating":
                self.reconcile(record)
            if record["state"] == "rolled_back":
                self.remove_marker(record)
                self.claims.pop(record["path"], None)
                return self.receipt(record)
            if record["state"] == "finalized":
                raise ArchiveError(409, "already_finalized", "This completed save cannot be rolled back through the upload API.")
            if record["state"] == "staged":
                record["state"] = "rolled_back"
                self.save(record)
                self.remove_marker(record)
                self.claims.pop(record["path"], None)
                return self.receipt(record)
            if record["state"] not in ("active", "rolling_back"):
                raise ArchiveError(409, "invalid_state", "Manual recovery is required; no PDF was changed.")
            current = self.current_revision(record["path"])
            previous = None if record["expected"] == "absent" else record["expected"]
            if record["state"] == "rolling_back" and current == previous:
                pass
            elif current != record["revision"]:
                raise ArchiveError(409, "revision_changed", "Rollback refused because the PDF changed after this upload.")
            else:
                record["state"] = "rolling_back"
                self.save(record)
                destination = self.destination(record["path"])
                if previous is None:
                    destination.unlink()
                    sync_directory(destination.parent)
                else:
                    backup = self.transaction_directory(identifier) / "previous.pdf"
                    if digest_file(backup) != previous:
                        raise ArchiveError(503, "backup_unavailable", "Rollback backup is unavailable; manual recovery is required.")
                    self.copy_private_to_destination(backup, destination, identifier)
            record["state"] = "rolled_back"
            self.save(record)
            self.remove_marker(record)
            self.claims.pop(record["path"], None)
            return self.receipt(record)

    def finalize(self, identifier):
        with self.mutex:
            record = self.record(identifier)
            if record["state"] == "activating":
                self.reconcile(record)
            if record["state"] == "finalized":
                self.remove_marker(record)
                self.claims.pop(record["path"], None)
                return self.receipt(record)
            if record["state"] != "active":
                raise ArchiveError(409, "invalid_state", "Only an activated, saved PDF can be finalized.")
            if self.current_revision(record["path"]) != record["revision"]:
                raise ArchiveError(409, "revision_changed", "The PDF changed; manual recovery is required.")
            record["state"] = "finalized"
            self.save(record)
            self.remove_marker(record)
            self.claims.pop(record["path"], None)
            # Retain previous.pdf privately. Never expire an active transaction:
            # an unreachable client may already have committed its record save.
            (self.transaction_directory(identifier) / "staged.pdf").unlink(missing_ok=True)
            return self.receipt(record)


def create_server(archive_root, state_root, token, port=8766):
    if not isinstance(token, str) or len(token) < 32 or len(token) > 512 or any(character.isspace() for character in token):
        raise ValueError("ARCHIVE_UPLOAD_TOKEN must contain 32–512 random non-whitespace characters.")
    store = UploadStore(archive_root, state_root)

    class UploadHandler(BaseHTTPRequestHandler):
        server_version = "ArchiveUpload/1.0"
        sys_version = ""
        protocol_version = "HTTP/1.1"

        def setup(self):
            super().setup()
            self.connection.settimeout(20)

        def log_message(self, *_args):
            # Avoid logging credentials, paths, or upload identifiers.
            pass

        def respond(self, status, payload):
            body = (json.dumps(payload, separators=(",", ":")) + "\n").encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("CDN-Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(len(body)))
            if status == 401:
                self.send_header("WWW-Authenticate", 'Bearer realm="archive-upload"')
            self.send_header("Connection", "close")
            self.end_headers()
            self.close_connection = True
            if self.command != "HEAD":
                self.wfile.write(body)

        def handle_request(self):
            try:
                authorizations = self.headers.get_all("Authorization", [])
                supplied = authorizations[0] if len(authorizations) == 1 else ""
                if not hmac.compare_digest(supplied.encode("utf-8"), ("Bearer " + token).encode("utf-8")):
                    raise ArchiveError(401, "unauthorized", "Authentication required.")
                target = self.requestline.split()[1]
                if not target.startswith("/") or target.startswith("//") or "#" in target or any(ord(character) < 33 for character in target):
                    raise ArchiveError(400, "invalid_request", "Invalid request target.")
                parsed = urlsplit(target)
                pairs = parse_qsl(parsed.query, keep_blank_values=True, strict_parsing=True)
                query = dict(pairs)
                if len(query) != len(pairs):
                    raise ArchiveError(400, "invalid_request", "Duplicate query parameters are not supported.")
                if self.headers.get("Transfer-Encoding") is not None:
                    raise ArchiveError(400, "invalid_request", "Use a fixed Content-Length.")
                lengths = self.headers.get_all("Content-Length", [])
                if len(lengths) > 1 or (lengths and re.fullmatch(r"[0-9]+", lengths[0]) is None):
                    raise ArchiveError(400, "invalid_request", "Invalid Content-Length.")
                length = int(lengths[0]) if lengths else 0
                if parsed.path == "/v1/files" and self.command == "GET" and set(query) == {"path"} and not length:
                    self.respond(200, store.check(canonical_path(query["path"])))
                    return
                matched = re.fullmatch(r"/v1/uploads/([^/]+)(?:/(activate|rollback|finalize))?", parsed.path)
                if matched is None:
                    raise ArchiveError(404, "not_found", "Endpoint not found.")
                identifier = upload_id(matched[1])
                operation = matched[2]
                if self.command == "GET" and operation is None and not query and not length:
                    with store.mutex:
                        self.respond(200, store.receipt(store.record(identifier)))
                    return
                if self.command == "PUT" and operation is None and set(query) == {"path", "expected"}:
                    if not lengths or not 8 <= length <= MAX_PDF_BYTES:
                        raise ArchiveError(413, "pdf_size", "PDF uploads must be no larger than 10 MB.")
                    # Consume a bounded authenticated request before returning
                    # validation errors, so closing an unread upload cannot
                    # reset the connection and hide the useful error response.
                    payload = self.rfile.read(length)
                    if len(payload) != length:
                        raise ArchiveError(400, "incomplete_upload", "The PDF upload was interrupted; no archive file was changed.")
                    canonical_path(query["path"])
                    if self.headers.get_content_type() != "application/pdf":
                        raise ArchiveError(415, "invalid_type", "Content-Type must be application/pdf.")
                    self.respond(201, store.stage(identifier, query["path"], query["expected"], payload))
                    return
                if self.command == "POST" and operation and not query and not length:
                    self.respond(200, getattr(store, operation)(identifier))
                    return
                raise ArchiveError(405, "method_not_allowed", "Unsupported method, body, or query parameters.")
            except ArchiveError as error:
                self.respond(error.status, {"error": str(error), "code": error.code})
            except (ValueError, UnicodeError):
                self.respond(400, {"error": "Invalid request.", "code": "invalid_request"})
            except (OSError, TimeoutError):
                self.respond(503, {"error": "Archive storage is unavailable. The record must not be saved; retry or recover the upload transaction.", "code": "storage_unavailable"})

        do_GET = handle_request
        do_HEAD = handle_request
        do_POST = handle_request
        do_PUT = handle_request
        do_PATCH = handle_request
        do_DELETE = handle_request
        do_OPTIONS = handle_request

    class UploadServer(ThreadingHTTPServer):
        daemon_threads = True

        def server_close(self):
            super().server_close()
            store.close()

    try:
        server = UploadServer(("127.0.0.1", port), UploadHandler)
    except BaseException:
        store.close()
        raise
    server.store = store
    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default="/mnt/archive", help="Existing mounted archive directory")
    parser.add_argument("--state-root", default="/var/lib/municipal-archive-upload", help="Private durable state outside the public archive")
    args = parser.parse_args()
    try:
        server = create_server(args.root, args.state_root, os.environ.get("ARCHIVE_UPLOAD_TOKEN"))
    except (OSError, ValueError, ArchiveError) as error:
        parser.exit(1, "Cannot start archive upload service: %s\n" % error)
    print("Authenticated archive upload origin: http://127.0.0.1:8766", flush=True)
    print("Use a separate HTTPS tunnel. Keep the token server-only. Public reader remains read-only.", flush=True)
    print("Pending saves are retained across restart; never delete their state to clear a conflict.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
