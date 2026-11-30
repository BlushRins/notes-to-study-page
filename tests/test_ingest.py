"""`study.py ingest`: JPEG, PNG and WebP, metadata stripped, image data untouched.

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
import png_factory  # noqa: E402
import study  # noqa: E402
import webp_factory  # noqa: E402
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

    def test_rejects_formats_it_cant_read(self):
        samples = {
            "avif": bytes(4) + b"ftypavif" + bytes(40),
            "gif": b"GIF89a" + bytes(40),
            "riff but not webp": b"RIFF" + bytes(4) + b"WAVEfmt " + bytes(40),
            "text": b"hello",
            "empty": b"",
        }
        for name, data in samples.items():
            with self.subTest(name=name), self.assertRaises(PhotoError) as caught:
                study.clean_photo(data)
            self.assertEqual(str(caught.exception), study.NOT_SUPPORTED)

    def test_heic_gets_its_own_message(self):
        for brand in (b"heic", b"mif1"):
            with self.subTest(brand=brand), self.assertRaises(PhotoError) as caught:
                study.clean_photo((24).to_bytes(4, "big") + b"ftyp" + brand + bytes(4) + b"mif1heic")
            self.assertEqual(str(caught.exception), study.HEIC)
        self.assertIn("Most Compatible", study.HEIC)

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


class StripPng(unittest.TestCase):
    def test_removes_metadata_and_keeps_image_chunks(self):
        original, expected = png_factory.build()
        clean, _ = study.strip_png(original)
        self.assertEqual(clean, expected)
        for leaked in (jpeg_factory.GPS_TEXT, b"tEXt", b"iTXt", b"eXIf", b"tIME", b"acTL"):
            self.assertNotIn(leaked, clean)

    def test_clean_photo_picks_png_by_its_bytes(self):
        original, expected = png_factory.build()
        self.assertEqual(study.clean_photo(original), (expected, {"orientation": 6, "date": "2026-11-28"}, "png"))

    def test_reads_orientation_and_date_in_both_byte_orders(self):
        for order in ("II", "MM"):
            with self.subTest(order=order):
                original, _ = png_factory.build(exif_payload=jpeg_factory.exif(orientation=8, order=order))
                self.assertEqual(study.strip_png(original)[1], {"orientation": 8, "date": "2026-11-28"})

    def test_reads_exif_that_kept_the_jpeg_prefix(self):
        original, _ = png_factory.build()
        tiff = jpeg_factory.exif().removeprefix(b"Exif\x00\x00")
        original = original.replace(
            png_factory.chunk(b"eXIf", tiff), png_factory.chunk(b"eXIf", b"Exif\x00\x00" + tiff)
        )
        self.assertEqual(study.strip_png(original)[1], {"orientation": 6, "date": "2026-11-28"})

    def test_empty_exif_uses_defaults(self):
        original, expected = png_factory.build(exif_payload=b"")
        clean, info = study.strip_png(original)
        self.assertEqual(clean, expected)
        self.assertEqual(info, {"orientation": 1, "date": None})

    def test_rejects_truncated_png(self):
        original, _ = png_factory.build()
        end = original.index(png_factory.chunk(b"IEND", b""))
        for cut in (9, 20, 60, end):
            with self.subTest(cut=cut), self.assertRaises(PhotoError) as caught:
                study.strip_png(original[:cut])
            self.assertEqual(str(caught.exception), study.DAMAGED)

    def test_rejects_a_chunk_with_a_bad_checksum(self):
        original, _ = png_factory.build()
        at = original.index(b"IDAT") + 4  # first byte of the image data
        with self.assertRaises(PhotoError) as caught:
            study.strip_png(original[:at] + bytes((original[at] ^ 0xFF,)) + original[at + 1:])
        self.assertEqual(str(caught.exception), study.DAMAGED)

    def test_rejects_png_without_a_header_first_or_without_image_data(self):
        sig, chunk = png_factory.SIGNATURE, png_factory.chunk
        header = chunk(b"IHDR", (2).to_bytes(4, "big") * 2 + bytes((8, 0, 0, 0, 0)))
        samples = {
            "no header": sig + chunk(b"IDAT", b"x") + chunk(b"IEND", b""),
            "no image data": sig + header + chunk(b"IEND", b""),
        }
        for name, data in samples.items():
            with self.subTest(name=name), self.assertRaises(PhotoError) as caught:
                study.strip_png(data)
            self.assertEqual(str(caught.exception), study.DAMAGED)


class StripWebp(unittest.TestCase):
    def test_removes_metadata_and_keeps_image_chunks(self):
        original, expected = webp_factory.build()
        clean, _ = study.strip_webp(original)
        self.assertEqual(clean, expected)
        for leaked in (jpeg_factory.GPS_TEXT, b"EXIF", b"XMP ", b"ZZZZ"):
            self.assertNotIn(leaked, clean)

    def test_clears_the_exif_and_xmp_flags(self):
        clean, _ = study.strip_webp(webp_factory.build()[0])
        self.assertEqual(clean[20], webp_factory.ICC, "the VP8X flags byte keeps only the color profile flag")

    def test_clean_photo_picks_webp_by_its_bytes(self):
        original, expected = webp_factory.build()
        self.assertEqual(study.clean_photo(original), (expected, {"orientation": 6, "date": "2026-11-28"}, "webp"))

    def test_reads_orientation_and_date_in_both_byte_orders(self):
        for order in ("II", "MM"):
            with self.subTest(order=order):
                original, _ = webp_factory.build(exif_payload=jpeg_factory.exif(orientation=3, order=order))
                self.assertEqual(study.strip_webp(original)[1], {"orientation": 3, "date": "2026-11-28"})

    def test_reads_exif_that_kept_the_jpeg_prefix(self):
        chunk = webp_factory.chunk(b"EXIF", jpeg_factory.exif())
        original = webp_factory.riff(webp_factory.vp8x(webp_factory.EXIF) + webp_factory.IMAGE + chunk)
        self.assertEqual(study.strip_webp(original)[1], {"orientation": 6, "date": "2026-11-28"})

    def test_simple_webp_passes_through(self):
        original = webp_factory.riff(webp_factory.IMAGE)
        self.assertEqual(study.strip_webp(original), (original, {"orientation": 1, "date": None}))

    def test_rejects_truncated_webp(self):
        original, _ = webp_factory.build()
        end = 8 + int.from_bytes(original[4:8], "little")
        for cut in (13, 30, 50, end - 1):
            with self.subTest(cut=cut), self.assertRaises(PhotoError) as caught:
                study.strip_webp(original[:cut])
            self.assertEqual(str(caught.exception), study.DAMAGED)

    def test_rejects_webp_without_image_data(self):
        samples = {
            "header only": webp_factory.riff(webp_factory.vp8x(0)),
            "chunk longer than the file": webp_factory.riff(b"VP8L" + (99).to_bytes(4, "little") + bytes(8)),
        }
        for name, data in samples.items():
            with self.subTest(name=name), self.assertRaises(PhotoError) as caught:
                study.strip_webp(data)
            self.assertEqual(str(caught.exception), study.DAMAGED)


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

    def test_png_and_webp_keep_their_format(self):
        for extension, factory in (("png", png_factory), ("webp", webp_factory)):
            with self.subTest(extension=extension):
                original, expected = factory.build()
                self.photo.write_bytes(original)  # still named .jpg: ingest goes by the bytes
                folder = study.ingest(self.photo, self.root)
                photo_file = f"photo.{extension}"
                self.assertEqual(sorted(p.name for p in folder.iterdir()), ["ingest.json", photo_file])
                self.assertEqual((folder / photo_file).read_bytes(), expected)
                record = json.loads((folder / "ingest.json").read_text(encoding="utf-8"))
                self.assertEqual(record["photo"]["file"], photo_file)
                self.assertEqual(record["photo"]["orientation"], 6)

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
        self.photo.write_bytes(b"GIF89a")
        result = subprocess.run(
            [sys.executable, str(SCRIPTS / "study.py"), "ingest", str(self.photo), "--root", str(self.root)],
            capture_output=True, text=True, check=False,
        )
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stderr.strip(), f"error: {study.NOT_SUPPORTED}")


if __name__ == "__main__":
    unittest.main()
