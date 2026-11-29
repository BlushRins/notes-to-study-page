"""The skill's written instructions agree with the code they describe.

references/lesson-format.md: its example lesson passes every build rule, and
it names every field lesson.py accepts and every argument kind the widgets use.

Run from the repo root: python3 -m unittest discover -s tests
"""
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

SKILL = Path(__file__).resolve().parents[1] / "notes-to-study-page"
sys.path.insert(0, str(SKILL / "scripts"))

import lesson  # noqa: E402

FORMAT = (SKILL / "references" / "lesson-format.md").read_text(encoding="utf-8")
MANIFESTS = [json.loads(path.read_text(encoding="utf-8")) for path in sorted((SKILL / "widgets").glob("*.json"))]


def json_blocks(markdown):
    return [json.loads(block) for block in re.findall(r"```json\n(.*?)```", markdown, re.S)]


class LessonFormat(unittest.TestCase):
    def test_example_lesson_passes_every_build_rule(self):
        [example] = json_blocks(FORMAT)
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / "photo.jpg").write_bytes(b"\xff\xd8 synthetic photo bytes \xff\xd9")
            lesson.write_ingest_record(folder, "photo.jpg", orientation=1, date="2026-11-30")
            (folder / "lesson.json").write_text(json.dumps(example), encoding="utf-8")
            self.assertEqual(lesson.check_lesson(folder), example)

    def test_names_every_field_the_validator_accepts(self):
        fields = {"op", "arg", "line"}.union(
            lesson._TOP_REQUIRED, lesson._TOP_OPTIONAL, lesson._META_KEYS,
            lesson._LINE_REQUIRED, lesson._LINE_OPTIONAL, lesson._BOX_KEYS, lesson._ADDED_KEYS,
            lesson._CORRECTION_REQUIRED, lesson._CORRECTION_OPTIONAL,
        )
        for field in sorted(fields):
            with self.subTest(field=field):
                self.assertIn(f"`{field}`", FORMAT)

    def test_names_every_argument_kind_the_widgets_use(self):
        kinds = {spec["arg"] for manifest in MANIFESTS for spec in manifest["ops"].values()}
        for kind in sorted(kinds):
            with self.subTest(kind=kind):
                self.assertIn(f"| `{kind}` |", FORMAT)


if __name__ == "__main__":
    unittest.main()
