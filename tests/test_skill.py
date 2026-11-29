"""The skill's written instructions agree with the code they describe.

SKILL.md: valid frontmatter, every file it points at exists, the build rules
carry the validator's numbers and names, and it reads mistakes from
widgets/*.json instead of copying them (eng review, design-twice note).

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

SKILL_MD = (SKILL / "SKILL.md").read_text(encoding="utf-8")
FORMAT = (SKILL / "references" / "lesson-format.md").read_text(encoding="utf-8")
MANIFESTS = [json.loads(path.read_text(encoding="utf-8")) for path in sorted((SKILL / "widgets").glob("*.json"))]


def json_blocks(markdown):
    return [json.loads(block) for block in re.findall(r"```json\n(.*?)```", markdown, re.S)]


def frontmatter(markdown):
    match = re.match(r"---\n(.*?)\n---\n", markdown, re.S)
    if match is None:
        raise AssertionError("SKILL.md must start with a --- frontmatter block")
    return dict((part.strip() for part in row.split(":", 1)) for row in match.group(1).splitlines())


class SkillFile(unittest.TestCase):
    def test_frontmatter_names_and_describes_the_skill(self):
        fields = frontmatter(SKILL_MD)
        self.assertEqual(set(fields), {"name", "description"})
        self.assertEqual(fields["name"], SKILL.name, "the name matches the folder that gets installed")
        self.assertRegex(fields["name"], r"^[a-z0-9-]{1,64}$")
        description = fields["description"]
        self.assertTrue(0 < len(description) <= 1024)
        for unsafe in ("<", ">", ": ", " #"):
            self.assertNotIn(unsafe, description, "keeps the description a plain one-line YAML value")

    def test_every_file_it_points_at_exists(self):
        paths = re.findall(r"<skill>/([\w./*-]*[\w*])", SKILL_MD)
        self.assertTrue(paths)
        for path in paths:
            with self.subTest(path=path):
                self.assertTrue(list(SKILL.glob(path)), f"<skill>/{path} doesn't exist")

    def test_build_rules_carry_the_validators_numbers_and_names(self):
        names = lesson.RULE_NAMES
        self.assertIn(f"Rules 1 to 4 ({', '.join(names[n] for n in range(1, 5))})", SKILL_MD)
        self.assertIn(f"Rule 5 ({names[5]}) or rule 6 ({names[6]})", SKILL_MD)

    def test_reads_mistakes_from_the_manifests_instead_of_copying_them(self):
        for manifest in MANIFESTS:
            for variant in manifest["variants"]:
                with self.subTest(variant=variant):
                    self.assertNotIn(variant, SKILL_MD)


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
