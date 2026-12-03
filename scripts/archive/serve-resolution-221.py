#!/usr/bin/env python3
"""Temporary, loopback-only server for the approved RN2212026.pdf copy.

No archive directory is exposed. Run behind a separate public test tunnel.
"""

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re


PDF_NAME = "RN2212026.pdf"
PUBLIC_PATH = "/" + PDF_NAME
CHUNK_SIZE = 64 * 1024


def approved_pdf(path):
    supplied = Path(path).expanduser()
    if supplied.name != PDF_NAME:
        raise ValueError("The selected file must be named RN2212026.pdf")
    resolved = supplied.resolve(strict=True)
    if not resolved.is_file():
        raise ValueError("Select a regular PDF file")
    with resolved.open("rb") as pdf:
        if pdf.read(5) != b"%PDF-":
            raise ValueError("The selected file does not have a PDF header")
    return resolved


def byte_range(header, size):
    """Return one inclusive byte range; reject malformed/multiple ranges."""
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", header.strip())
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


def create_server(pdf_path, port=8765):
    """Only the port is configurable for local tests; the bind stays loopback."""
    selected_pdf = approved_pdf(pdf_path)

    class SinglePDFHandler(BaseHTTPRequestHandler):
        server_version = "SinglePDF/1.0"
        sys_version = ""
        protocol_version = "HTTP/1.1"

        def setup(self):
            super().setup()
            self.connection.settimeout(15)

        def log_message(self, *_args):
            # Avoid recording query strings or unrelated request paths.
            pass

        def is_pdf_request(self):
            # Do not decode/normalize a filesystem path from the request.
            # BaseHTTPRequestHandler normalizes a leading // in self.path;
            # retain the original target to enforce the exact route too.
            target = self.requestline.split()[1]
            return target.partition("?")[0] == PUBLIC_PATH

        def do_GET(self):
            self.serve_pdf(send_body=True)

        def do_HEAD(self):
            self.serve_pdf(send_body=False)

        def reject_method(self):
            if not self.is_pdf_request():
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
            if not self.is_pdf_request():
                self.send_error(404, "Not found")
                return
            try:
                pdf = selected_pdf.open("rb")
            except OSError:
                self.send_error(404, "Not found")
                return
            with pdf:
                pdf.seek(0, 2)
                size = pdf.tell()
                start, end = 0, size - 1
                status = 200
                requested_range = self.headers.get("Range")
                # No validator is advertised: an If-Range request gets the
                # complete representation instead of an unverified fragment.
                if requested_range and not self.headers.get("If-Range"):
                    try:
                        start, end = byte_range(requested_range, size)
                    except ValueError:
                        self.send_response(416)
                        self.send_header("Content-Range", "bytes */%d" % size)
                        self.send_header("Content-Length", "0")
                        self.send_header("Cache-Control", "no-store")
                        self.end_headers()
                        return
                    status = 206
                length = end - start + 1
                self.send_response(status)
                self.send_header("Content-Type", "application/pdf")
                self.send_header("Content-Disposition", 'inline; filename="RN2212026.pdf"')
                self.send_header("Content-Length", str(length))
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Content-Type-Options", "nosniff")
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
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
                except (BrokenPipeError, ConnectionResetError, TimeoutError):
                    # PDF viewers may abandon one range and request another.
                    self.close_connection = True

    server = ThreadingHTTPServer(("127.0.0.1", port), SinglePDFHandler)
    server.daemon_threads = True
    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", required=True, help="Path to the isolated RN2212026.pdf copy")
    args = parser.parse_args()
    try:
        server = create_server(args.file)
    except (OSError, ValueError) as error:
        parser.exit(1, "Cannot start PDF test server: %s\n" % error)
    print("Serving only http://127.0.0.1:8765/RN2212026.pdf", flush=True)
    print("Keep this terminal open. Press Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
