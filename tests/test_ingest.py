"""`study.py ingest`: JPEG-only, metadata stripped, image data untouched.

Run from the repo root: python3 -m unittest discover -s tests
"""
import datetime
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / "notes-to-study-page" / "scripts"
sys.path.insert(0, str(SCRIPTS))

import jpeg_factory  # noqa: E402
import lesson  # noqa: E402
import study  # noqa: E402
from study import PhotoError  # noqa: E402


class StripJpeg(unittest.TestCase):
    def test_removes_metadata_and_keeps_image_bytes(self):
        original, expected = jpeg_factory.build()
        clean, _ = study.strip_jpeg(original)
        self.assertEqual(clean, expected)
        for leaked in (jpeg_factory.GPS_TEXT, jpeg_factory.COMMENT, b"Exif", b"xmpmeta", b"MPF", b"Photoshop"):
            self.assertNotIn(leaked, clean)

    def test_keeps_color_profile_jfif_and_adobe_segments(self):
        clean, _ = study.strip_jpeg(jpeg_factory.build()[0])
        for kept in (b"ICC_PROFILE\x00", b"JFIF\x00", b"Adobe"):
            self.assertIn(kept, clean)

    def test_progressive_jpeg_with_two_scans(self):
        original, expected = jpeg_factory.build(progressive=True)
        self.assertEqual(study.strip_jpeg(original)[0], expected)

    def test_reads_orientation_and_date_in_both_byte_orders(self):
        for order in ("II", "MM"):
            with self.subTest(order=order):
                original, _ = jpeg_factory.build(exif_payload=jpeg_factory.exif(orientation=6, order=order))
                _, info = study.strip_jpeg(original)
                self.assertEqual(info, {"orientation": 6, "date": "2026-11-28"})

    def test_missing_exif_fields_use_defaults(self):
        original, _ = jpeg_factory.build(exif_payload=jpeg_factory.exif(orientation=None, date=None))
        self.assertEqual(study.strip_jpeg(original)[1], {"orientation": 1, "date": None})

    def test_garbled_exif_does_not_block_ingest(self):
        original, expected = jpeg_factory.build(exif_payload=b"Exif\x00\x00II*\x00\xff\xff\xff\x7f garbage")
        clean, info = study.strip_jpeg(original)
        self.assertEqual(clean, expected)
        self.assertEqual(info, {"orientation": 1, "date": None})

    def test_rejects_files_that_are_not_jpeg(self):
        samples = {
            "png": b"\x89PNG\r\n\x1a\n" + bytes(40),
            "heic": bytes(4) + b"ftypheic" + bytes(40),
            "webp": b"RIFF" + bytes(4) + b"WEBPVP8 " + bytes(40),
            "text": b"hello",
            "empty": b"",
        }
        for name, data in samples.items():
            with self.subTest(name=name), self.assertRaises(PhotoError) as caught:
                study.strip_jpeg(data)
            self.assertEqual(str(caught.exception), study.NOT_JPEG)

    def test_rejects_truncated_jpeg(self):
        original, _ = jpeg_factory.build()
        end_of_image = original.index(b"\xff\xd9" + b"\xff\xd8")  # the real end marker, before the trailer
        for cut in (3, 10, 200, end_of_image):
            with self.subTest(cut=cut), self.assertRaises(PhotoError) as caught:
                study.strip_jpeg(original[:cut])
            self.assertEqual(str(caught.exception), study.DAMAGED)

    def test_rejects_end_marker_before_any_image_data(self):
        with self.assertRaises(PhotoError):
            study.strip_jpeg(b"\xff\xd8" + jpeg_factory.segment(0xE0, b"JFIF\x00") + b"\xff\xd9")


class Ingest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name) / "study-pages"
        self.photo = Path(self._tmp.name) / "IMG_0001.jpg"
        self.original, self.expected = jpeg_factory.build()
        self.photo.write_bytes(self.original)

    def tearDown(self):
        self._tmp.cleanup()

    def test_writes_clean_photo_and_ingest_record(self):
        folder = study.ingest(self.photo, self.root)
        self.assertEqual(folder.parent, (self.root / "_incoming").resolve())
        self.assertEqual((folder / "photo.jpg").read_bytes(), self.expected)
        record = json.loads((folder / "ingest.json").read_text(encoding="utf-8"))
        self.assertEqual(record["photo"]["sha256"], lesson.sha256_file(folder / "photo.jpg"))
        self.assertEqual(record["photo"]["orientation"], 6)
        self.assertEqual(record["date"], "2026-11-28")
        self.assertIsNone(record["lines_sha256"])
        self.assertEqual(self.photo.read_bytes(), self.original, "the original photo must not be modified")

    def test_date_falls_back_to_today(self):
        original, _ = jpeg_factory.build(exif_payload=jpeg_factory.exif(date=None))
        self.photo.write_bytes(original)
        folder = study.ingest(self.photo, self.root)
        record = json.loads((folder / "ingest.json").read_text(encoding="utf-8"))
        self.assertEqual(record["date"], datetime.date.today().isoformat())

    def test_two_ingests_get_separate_folders(self):
        first = study.ingest(self.photo, self.root)
        second = study.ingest(self.photo, self.root)
        self.assertNotEqual(first, second)

    def test_refuses_a_root_inside_the_repo(self):
        inside = SCRIPTS.parents[1] / "study-pages-test"
        with self.assertRaises(study.StudyError):
            study.ingest(self.photo, inside)
        self.assertFalse(inside.exists())

    def test_cli_prints_the_new_folder(self):
        result = subprocess.run(
            [sys.executable, str(SCRIPTS / "study.py"), "ingest", str(self.photo), "--root", str(self.root)],
            capture_output=True, text=True, check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue((Path(result.stdout.strip()) / "ingest.json").is_file())

    def test_cli_reports_errors_without_a_traceback(self):
        self.photo.write_bytes(b"\x89PNG\r\n\x1a\n")
        result = subprocess.run(
            [sys.executable, str(SCRIPTS / "study.py"), "ingest", str(self.photo), "--root", str(self.root)],
            capture_output=True, text=True, check=False,
        )
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stderr.strip(), f"error: {study.NOT_JPEG}")


if __name__ == "__main__":
    unittest.main()
