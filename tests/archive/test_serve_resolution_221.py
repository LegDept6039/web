"""Isolated HTTP tests; never read the real archive or open a tunnel."""

import http.client
import importlib.util
from pathlib import Path
import tempfile
import threading
import unittest


SCRIPT = Path(__file__).resolve().parents[2] / "scripts/archive/serve-resolution-221.py"
SPEC = importlib.util.spec_from_file_location("single_pdf_server", SCRIPT)
SERVER_MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SERVER_MODULE)


class SinglePDFServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory()
        cls.pdf = Path(cls.directory.name) / "RN2212026.pdf"
        cls.payload = b"%PDF-1.7\n" + bytes(range(256)) * 700 + b"\n%%EOF\n"
        cls.pdf.write_bytes(cls.payload)
        # Neighboring files deliberately exist; none can be requested.
        (cls.pdf.parent / "draft.pdf").write_bytes(b"private draft")
        (cls.pdf.parent / ".env").write_text("PRIVATE_TEST_VALUE=hidden")
        cls.server = SERVER_MODULE.create_server(cls.pdf, port=0)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)
        cls.directory.cleanup()

    def request(self, path, method="GET", headers=None):
        connection = http.client.HTTPConnection(*self.server.server_address, timeout=5)
        try:
            connection.request(method, path, headers=headers or {})
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def test_exact_pdf_streams_completely_with_inline_pdf_headers(self):
        status, headers, body = self.request("/RN2212026.pdf")
        self.assertEqual(status, 200)
        self.assertEqual(body, self.payload)
        self.assertEqual(headers["Content-Type"], "application/pdf")
        self.assertEqual(headers["Content-Disposition"], 'inline; filename="RN2212026.pdf"')
        self.assertEqual(int(headers["Content-Length"]), len(self.payload))
        self.assertEqual(headers["Accept-Ranges"], "bytes")
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertEqual(self.server.server_address[0], "127.0.0.1")

    def test_query_is_allowed_and_head_does_not_send_body(self):
        status, _, body = self.request("/RN2212026.pdf?viewer=mobile")
        self.assertEqual((status, body), (200, self.payload))
        status, headers, body = self.request("/RN2212026.pdf", method="HEAD")
        self.assertEqual((status, body), (200, b""))
        self.assertEqual(int(headers["Content-Length"]), len(self.payload))

    def test_valid_ranges_include_closed_open_suffix_and_clamped_end(self):
        cases = [
            ("bytes=0-4", 0, 4),
            ("bytes=65530-65550", 65530, 65550),
            ("bytes=100-", 100, len(self.payload) - 1),
            ("bytes=-10", len(self.payload) - 10, len(self.payload) - 1),
            ("bytes=0-999999", 0, len(self.payload) - 1),
        ]
        for value, start, end in cases:
            with self.subTest(value=value):
                status, headers, body = self.request("/RN2212026.pdf", headers={"Range": value})
                self.assertEqual(status, 206)
                self.assertEqual(body, self.payload[start : end + 1])
                self.assertEqual(headers["Content-Range"], "bytes %d-%d/%d" % (start, end, len(self.payload)))
                self.assertEqual(int(headers["Content-Length"]), end - start + 1)

    def test_invalid_unsatisfiable_and_multiple_ranges_are_rejected(self):
        for value in ["bytes=999999-", "bytes=4-3", "bytes=-0", "bytes=-", "bytes=a-b", "items=0-4", "bytes=0-4,10-20"]:
            with self.subTest(value=value):
                status, headers, body = self.request("/RN2212026.pdf", headers={"Range": value})
                self.assertEqual((status, body), (416, b""))
                self.assertEqual(headers["Content-Range"], "bytes */%d" % len(self.payload))

    def test_if_range_without_validator_gets_full_pdf(self):
        status, _, body = self.request("/RN2212026.pdf", headers={"Range": "bytes=0-4", "If-Range": '"unknown"'})
        self.assertEqual((status, body), (200, self.payload))

    def test_root_listing_traversal_drafts_admin_and_env_are_404(self):
        paths = ["/", "/?list=1", "/draft.pdf", "/admin", "/.env", "/../RN2212026.pdf", "/%2e%2e/RN2212026.pdf", "//RN2212026.pdf", "/RN2212026.pdf/", "/%52N2212026.pdf", "/mnt/archive/RN2212026.pdf"]
        for path in paths:
            for method in ["GET", "HEAD"]:
                with self.subTest(path=path, method=method):
                    status, _, body = self.request(path, method=method)
                    self.assertEqual(status, 404)
                    self.assertNotIn(b"private draft", body)
                    self.assertNotIn(b"PRIVATE_TEST_VALUE", body)
                    self.assertNotIn(b"Directory listing", body)

    def test_writes_are_rejected(self):
        for method in ["POST", "PUT", "PATCH", "DELETE"]:
            with self.subTest(method=method):
                self.assertEqual(self.request("/RN2212026.pdf", method=method)[0], 405)
                self.assertEqual(self.request("/draft.pdf", method=method)[0], 404)

    def test_startup_rejects_wrong_filename_and_non_pdf_content(self):
        with self.assertRaises(ValueError):
            SERVER_MODULE.approved_pdf(self.pdf.parent / "draft.pdf")
        with tempfile.TemporaryDirectory() as other_directory:
            not_pdf = Path(other_directory) / "RN2212026.pdf"
            not_pdf.write_text("not a PDF")
            with self.assertRaises(ValueError):
                SERVER_MODULE.approved_pdf(not_pdf)


if __name__ == "__main__":
    unittest.main()
