"""`study.py build`: checks the lesson, writes one offline page.html, files it.

Run from the repo root: python3 -m unittest discover -s tests
"""
import base64
import copy
import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / "notes-to-study-page" / "scripts"
SKILL = SCRIPTS.parent
sys.path.insert(0, str(SCRIPTS))

import jpeg_factory  # noqa: E402
import png_factory  # noqa: E402
import study  # noqa: E402
import webp_factory  # noqa: E402
from lesson import LessonError  # noqa: E402
from test_lesson import VALID  # noqa: E402

TRICKY = 'if a < b && c > d: </script><script>alert("x")</script>'


class VisibleText(HTMLParser):
    """Text a reader sees with scripts off: everything outside <script>, <style> and hidden elements."""

    VOID = {"img", "input", "br", "meta", "link"}

    def __init__(self):
        super().__init__()
        self.stack = []
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag in self.VOID:
            return
        names = {name for name, _ in attrs}
        self.stack.append(tag in ("script", "style", "template") or "hidden" in names)

    def handle_endtag(self, tag):
        if tag not in self.VOID and self.stack:
            self.stack.pop()

    def handle_data(self, data):
        if not any(self.stack):
            self.parts.append(data)

    @classmethod
    def of(cls, html):
        parser = cls()
        parser.feed(html)
        return " ".join(" ".join(parser.parts).split())


def script_block(html, attr):
    match = re.search(rf'<script type="{attr}"[^>]*>(.*?)</script>', html, re.S)
    assert match, f"no {attr} script block"
    return match.group(1)


class BuildTestCase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name) / "study-pages"
        photo = Path(self._tmp.name) / "notes.jpg"
        photo.write_bytes(jpeg_factory.build()[0])
        self.photo = photo

    def tearDown(self):
        self._tmp.cleanup()

    def incoming(self, data):
        folder = study.ingest(self.photo, self.root)
        (folder / "lesson.json").write_text(json.dumps(data), encoding="utf-8")
        return folder

    def build(self, data):
        return study.build(self.incoming(data), self.root)


class Filing(BuildTestCase):
    def test_moves_the_lesson_to_its_topic_and_page(self):
        page = self.build(VALID)
        target = (self.root / "stacks" / "p1").resolve()
        self.assertEqual(page, target / "page.html")
        self.assertEqual(sorted(p.name for p in target.iterdir()), ["ingest.json", "lesson.json", "page.html", "photo.jpg"])
        self.assertEqual(list((self.root / "_incoming").iterdir()), [])

    def test_refuses_to_overwrite_an_existing_page(self):
        self.build(VALID)
        second = self.incoming(VALID)
        with self.assertRaises(study.BuildError):
            study.build(second, self.root)
        self.assertTrue((second / "lesson.json").is_file(), "the second lesson stays in _incoming")

    def test_rebuilds_in_place(self):
        page = self.build(VALID)
        page.unlink()
        self.assertEqual(study.build(page.parent, self.root), page)
        self.assertTrue(page.is_file())

    def test_invalid_lesson_is_not_moved_or_built(self):
        data = copy.deepcopy(VALID)
        data["meta"]["topic"] = "../escape"
        folder = self.incoming(data)
        with self.assertRaises(LessonError):
            study.build(folder, self.root)
        self.assertTrue(folder.is_dir())
        self.assertFalse((folder / "page.html").exists())

    def test_published_examples_build(self):
        examples = sorted(p for p in (SCRIPTS.parents[1] / "examples").iterdir() if p.is_dir())
        self.assertEqual([p.name for p in examples], [
            "avl-trees-p1", "graphs-p1", "heaps-p1", "shortest-paths-p1", "spanning-trees-p1",
            "stacks-p1", "topological-sort-p1", "trees-p1",
        ])
        for example in examples:
            with self.subTest(example=example.name):
                folder = self.root / "_incoming" / example.name
                shutil.copytree(example, folder)
                page = study.build(folder, self.root)
                lesson_data = json.loads((example / "lesson.json").read_text(encoding="utf-8"))
                self.assertIn(lesson_data["lines"][0]["text"], VisibleText.of(page.read_text(encoding="utf-8")))

    def test_cli_prints_the_page_path(self):
        folder = self.incoming(VALID)
        result = subprocess.run(
            [sys.executable, str(SCRIPTS / "study.py"), "build", str(folder), "--root", str(self.root)],
            capture_output=True, text=True, check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(Path(result.stdout.strip()).is_file())


class Page(BuildTestCase):
    def test_notes_show_without_scripts(self):
        html = self.build(VALID).read_text(encoding="utf-8")
        visible = VisibleText.of(html)
        for line in VALID["lines"][:3]:
            self.assertIn(line["text"], visible)
        self.assertIn("[unclear: br?ckets]", visible)
        self.assertIn(VALID["added"][0]["text"], visible)
        self.assertIn("I read line 3 as", visible)
        self.assertIn("peek removes the top item, like pop does", visible, "the variant's claim is on the card")

    def test_corrections_stay_hidden_until_answered(self):
        html = self.build(VALID).read_text(encoding="utf-8")
        visible = VisibleText.of(html)
        self.assertNotIn(VALID["corrections"][0]["correct"], visible)
        self.assertIn(VALID["corrections"][0]["correct"], html)

    def test_markup_in_notes_is_shown_as_text(self):
        data = copy.deepcopy(VALID)
        data["lines"][0]["text"] = TRICKY
        data["corrections"][0]["reading"] = TRICKY
        html = self.build(data).read_text(encoding="utf-8")
        self.assertEqual(html.count("<script"), 3, "only the page's own three script tags")
        self.assertIn(TRICKY, VisibleText.of(html))
        lesson_json = script_block(html, "application/json")
        self.assertNotIn("<", lesson_json)
        payload = json.loads(lesson_json)
        self.assertEqual(payload["lesson"]["lines"][0]["text"], TRICKY)

    def test_import_map_holds_the_code_files_unchanged(self):
        html = self.build(VALID).read_text(encoding="utf-8")
        imports = json.loads(script_block(html, "importmap"))["imports"]
        expected = {
            "core": SKILL / "lib" / "core.js",
            "page": SKILL / "lib" / "page.js",
            "widget": SKILL / "widgets" / "stack.js",
        }
        self.assertEqual(set(imports), set(expected))
        for name, path in expected.items():
            prefix = "data:text/javascript;base64,"
            self.assertTrue(imports[name].startswith(prefix))
            self.assertEqual(base64.b64decode(imports[name][len(prefix):]), path.read_bytes(), name)

    def test_photo_is_embedded_byte_for_byte(self):
        page = self.build(VALID)
        html = page.read_text(encoding="utf-8")
        embedded = re.search(r'src="data:image/jpeg;base64,([^"]+)"', html).group(1)
        self.assertEqual(base64.b64decode(embedded), (page.parent / "photo.jpg").read_bytes())

    def test_png_and_webp_photos_keep_their_media_type(self):
        for extension, factory in (("png", png_factory), ("webp", webp_factory)):
            with self.subTest(extension=extension):
                self.photo.write_bytes(factory.build()[0])
                page = study.build(self.incoming(dict(VALID, meta=dict(VALID["meta"], topic=extension))), self.root)
                html = page.read_text(encoding="utf-8")
                embedded = re.search(rf'src="data:image/{extension};base64,([^"]+)"', html).group(1)
                self.assertEqual(base64.b64decode(embedded), (page.parent / f"photo.{extension}").read_bytes())

    def test_line_boxes_hidden_until_the_photo_is_turned(self):
        html = self.build(VALID).read_text(encoding="utf-8")  # the synthetic photo has orientation 6
        boxes = re.findall(r'<div class="box"[^>]*>', html)
        self.assertEqual(len(boxes), len(VALID["lines"]))
        self.assertTrue(all(" hidden" in box for box in boxes))
        self.assertIn('style="left: 10.0000%; top: 10.0000%; width: 80.0000%; height: 5.0000%"', boxes[0])

    def test_lesson_without_widget_has_no_widget_module(self):
        data = copy.deepcopy(VALID)
        data["meta"]["widget"] = None
        data["lines"][4]["values"] = []
        data["corrections"] = [dict(VALID["corrections"][1])]
        del data["corrections"][0]["misconception"]
        data["scenes"] = []
        html = self.build(data).read_text(encoding="utf-8")
        self.assertNotIn("widget", json.loads(script_block(html, "importmap"))["imports"])
        self.assertIsNone(json.loads(script_block(html, "application/json"))["manifest"])


if __name__ == "__main__":
    unittest.main()
