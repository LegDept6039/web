#!/usr/bin/env python3
"""Serve attached, published PDFs only after a live public publication check.

The HTTP origin always binds to 127.0.0.1:8765. A separate tunnel can expose
this origin; the filesystem root is never exposed through directory listing.
"""

import argparse
from http.client import HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import stat
from urllib.error import HTTPError, URLError
from urllib.parse import unquote_to_bytes, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


CHUNK_SIZE = 64 * 1024
MAX_PUBLICATION_BYTES = 2048
FILENAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9 _().-]*[.][Pp][Dd][Ff]\Z")


class PublicationUnavailable(Exception):
    """A fresh positive publication decision could not be verified."""


class RejectRedirects(HTTPRedirectHandler):
    def redirect_request(self, request, file_pointer, code, message, headers, new_url):
        return None


def canonical_path(request_target):
    """Decode exactly once, then accept the shared three-segment grammar."""
    if not request_target.startswith("/") or "?" in request_target or "#" in request_target:
        raise ValueError("Invalid archive path")
    try:
        decoded = unquote_to_bytes(request_target).decode("utf-8", errors="strict")
    except (UnicodeError, ValueError):
        raise ValueError("Invalid archive path") from None
    segments = decoded.split("/")
    if len(segments) != 4 or segments[0] != "":
        raise ValueError("Invalid archive path")
    collection, year, filename = segments[1:]
    if collection not in ("Resolution", "Ordinance", "Minutes", "Agenda"):
        raise ValueError("Invalid archive collection")
    if re.fullmatch(r"[1-9][0-9]{3}", year) is None:
        raise ValueError("Invalid archive year")
    if len(filename) > 180 or ".." in filename or FILENAME.fullmatch(filename) is None:
        raise ValueError("Invalid PDF filename")
    return "/".join((collection, year, filename))


def resolve_pdf(archive_root, relative_path):
    resolved = archive_root.joinpath(*relative_path.split("/")).resolve(strict=True)
    if not resolved.is_relative_to(archive_root) or not resolved.is_file():
        raise ValueError("PDF is outside the archive root")
    return resolved


def unique_json_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON field")
        result[key] = value
    return result


class PublicationVerifier:
    def __init__(self, url, timeout=5, allow_loopback_http=False):
        try:
            parsed = urlsplit(url)
            port = parsed.port
        except (TypeError, ValueError):
            raise ValueError("Invalid publication endpoint URL") from None
        local_test = allow_loopback_http and parsed.scheme == "http" and parsed.hostname == "127.0.0.1"
        if (
            not (parsed.scheme == "https" or local_test)
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.path != "/api/archive/published"
            or parsed.query
            or parsed.fragment
            or any(character.isspace() for character in url)
            or (port is not None and not 1 <= port <= 65535)
        ):
            raise ValueError("Use an HTTPS /api/archive/published endpoint without credentials or query")
        self.url = url
        self.timeout = timeout
        self.opener = build_opener(RejectRedirects())

    def is_published(self, relative_path):
        # Only the canonical path goes upstream. Never forward the visitor's
        # cookies, Authorization header, or any incoming request headers.
        request = Request(
            self.url + "?" + urlencode({"path": relative_path}),
            headers={
                "Accept": "application/json",
                "Cache-Control": "no-cache, no-store",
                "Pragma": "no-cache",
                "User-Agent": "PublishedArchive/1.0",
            },
            method="GET",
        )
        try:
            response = self.opener.open(request, timeout=self.timeout)
        except HTTPError as error:
            with error:
                if error.code == 404:
                    return False
            raise PublicationUnavailable() from None
        except (HTTPException, URLError, OSError, TimeoutError, ValueError):
            raise PublicationUnavailable() from None
        try:
            with response:
                if response.status != 200:
                    raise PublicationUnavailable()
                if response.headers.get_content_type() != "application/json":
                    raise PublicationUnavailable()
                directives = {part.strip().lower() for part in response.headers.get("Cache-Control", "").split(",")}
                if "no-store" not in directives:
                    raise PublicationUnavailable()
                age = response.headers.get("Age")
                if age is not None and (re.fullmatch(r"[0-9]+", age.strip()) is None or int(age) != 0):
                    raise PublicationUnavailable()
                if any(response.headers.get(header, "").upper() in ("HIT", "STALE", "UPDATING") for header in ("X-Vercel-Cache", "CF-Cache-Status")):
                    raise PublicationUnavailable()
                if re.search(r"(?:^|,)\s*(?:110|111)\b", response.headers.get("Warning", "")):
                    raise PublicationUnavailable()
                body = response.read(MAX_PUBLICATION_BYTES + 1)
                if len(body) > MAX_PUBLICATION_BYTES:
                    raise PublicationUnavailable()
                payload = json.loads(body.decode("utf-8"), object_pairs_hook=unique_json_object)
                if (
                    not isinstance(payload, dict)
                    or set(payload) != {"published", "path"}
                    or payload["published"] is not True
                    or payload["path"] != relative_path
                ):
                    raise PublicationUnavailable()
                return True
        except (HTTPException, URLError, OSError, TimeoutError, ValueError, UnicodeError):
            raise PublicationUnavailable() from None


def byte_range(header, size):
    match = re.fullmatch(r"bytes=([0-9]*)-([0-9]*)", header.strip())
    if match is None or size <= 0:
        raise ValueError("Unsupported byte range")
    first, last = match.groups()
    if not first and not last:
        raise ValueError("Empty byte range")
    if not first:
        length = int(last)
        if length <= 0:
            raise ValueError("Empty suffix range")
        return max(0, size - length), size - 1
    start = int(first)
    end = min(int(last), size - 1) if last else size - 1
    if start >= size or end < start:
        raise ValueError("Unsatisfiable byte range")
    return start, end


def create_server(archive_root, publication_url, port=8765, publication_timeout=5, allow_loopback_http=False):
    root = Path(archive_root).expanduser().resolve(strict=True)
    if not root.is_dir():
        raise ValueError("The archive root must be a directory")
    verifier = PublicationVerifier(publication_url, publication_timeout, allow_loopback_http)

    class PublishedPDFHandler(BaseHTTPRequestHandler):
        server_version = "PublishedArchive/1.0"
        sys_version = ""
        protocol_version = "HTTP/1.1"

        def setup(self):
            super().setup()
            self.connection.settimeout(15)

        def log_message(self, *_args):
            pass

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            super().end_headers()

        def request_path(self):
            # Use the raw request target: BaseHTTPRequestHandler normalizes
            # leading double slashes in self.path before the handler runs.
            return canonical_path(self.requestline.split()[1])

        def do_GET(self):
            self.serve_pdf(send_body=True)

        def do_HEAD(self):
            self.serve_pdf(send_body=False)

        def reject_method(self):
            try:
                self.request_path()
            except ValueError:
                self.send_error(404, "Not found")
                return
            self.send_response(405)
            self.send_header("Allow", "GET, HEAD")
            self.send_header("Content-Length", "0")
            self.end_headers()

        do_POST = reject_method
        do_PUT = reject_method
        do_PATCH = reject_method
        do_DELETE = reject_method
        do_OPTIONS = reject_method

        def serve_pdf(self, send_body):
            try:
                relative_path = self.request_path()
                pending = root.joinpath(*relative_path.split("/")[:-1], "." + relative_path.rsplit("/", 1)[1] + ".upload-pending")
                if pending.exists() or pending.is_symlink():
                    self.send_response(503)
                    self.send_header("Retry-After", "5")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                selected_pdf = resolve_pdf(root, relative_path)
                pdf = selected_pdf.open("rb")
            except (OSError, ValueError):
                self.send_error(404, "Not found")
                return
            with pdf:
                # If activation began between the first check and open(), deny
                # rather than expose new bytes before their record save commits.
                if pending.exists() or pending.is_symlink():
                    self.send_response(503)
                    self.send_header("Retry-After", "5")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                if not stat.S_ISREG(os.fstat(pdf.fileno()).st_mode) or pdf.read(5) != b"%PDF-":
                    self.send_error(404, "Not found")
                    return
                try:
                    published = verifier.is_published(relative_path)
                except PublicationUnavailable:
                    self.send_response(503)
                    self.send_header("Retry-After", "5")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                if not published:
                    self.send_error(404, "Not found")
                    return
                pdf.seek(0, 2)
                size = pdf.tell()
                start, end = 0, size - 1
                status = 200
                requested_range = self.headers.get("Range")
                if requested_range and not self.headers.get("If-Range"):
                    try:
                        start, end = byte_range(requested_range, size)
                    except ValueError:
                        self.send_response(416)
                        self.send_header("Content-Range", "bytes */%d" % size)
                        self.send_header("Content-Length", "0")
                        self.end_headers()
                        return
                    status = 206
                length = end - start + 1
                self.send_response(status)
                self.send_header("Content-Type", "application/pdf")
                self.send_header("Content-Disposition", 'inline; filename="%s"' % relative_path.rsplit("/", 1)[1])
                self.send_header("Content-Length", str(length))
                self.send_header("Accept-Ranges", "bytes")
                if status == 206:
                    self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
                self.end_headers()
                if not send_body:
                    return
                pdf.seek(start)
                remaining = length
                try:
                    while remaining:
                        chunk = pdf.read(min(CHUNK_SIZE, remaining))
                        if not chunk:
                            self.close_connection = True
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
                except (BrokenPipeError, ConnectionResetError, TimeoutError):
                    self.close_connection = True

    server = ThreadingHTTPServer(("127.0.0.1", port), PublishedPDFHandler)
    server.daemon_threads = True
    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, help="Archive filesystem root, for example /mnt/archive")
    parser.add_argument("--publication-url", required=True, help="HTTPS Preview endpoint ending /api/archive/published")
    args = parser.parse_args()
    try:
        server = create_server(args.root, args.publication_url)
    except (OSError, ValueError) as error:
        parser.exit(1, "Cannot start published archive server: %s\n" % error)
    print("Published archive origin listening on http://127.0.0.1:8765", flush=True)
    print("Every PDF GET/HEAD checks publication live; failures deny access.", flush=True)
    print("Keep this terminal open. Press Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
