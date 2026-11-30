"""Build rules 1, 2, 4, 5 and 6 in scripts/lesson.py.

Run from the repo root: python3 -m unittest discover -s tests
"""
import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "notes-to-study-page" / "scripts"))

import lesson  # noqa: E402
from lesson import LessonError  # noqa: E402

BOX = {"x": 0.1, "y": 0.1, "w": 0.8, "h": 0.05}

VALID = {
    "meta": {"topic": "stacks", "page": 1, "widget": "stack"},
    "lines": [
        {"n": 1, "text": "Stack = LIFO", "box": BOX},
        {"n": 2, "text": "push(x) -> add to top", "box": BOX, "values": []},
        {"n": 3, "text": "peek() -> remove top + return it", "box": BOX},
        {"n": 4, "text": "used for: undo, br?ckets", "box": BOX, "unclear": [[16, 24]]},
        {"n": 5, "text": "push 3, push 7", "box": BOX, "values": [[5, 6], [13, 14]]},
    ],
    "added": [{"after_line": 2, "text": "pop() on an empty stack is an error called underflow"}],
    "corrections": [
        {
            "line": 3,
            "reading": "peek removes the top item and returns it",
            "issue": "peek doesn't remove anything",
            "correct": "peek() returns the top item and leaves the stack unchanged",
            "variant": "peek_removes_top",
            "ops": [{"op": "push", "arg": 3}, {"op": "peek", "line": 3}],
        },
        {
            "line": 1,
            "reading": "a stack is last in, first out",
            "issue": "none, but LIFO is worth spelling out",
            "correct": "LIFO: the last item pushed is the first popped",
            "misconception": "no misconception; clarification only",
        },
    ],
    "scenes": [{"ops": [{"op": "push", "arg": 3, "line": 2}, {"op": "pop", "line": 2}]}],
}


class LessonTestCase(unittest.TestCase):
    def setUp(self):
        self._tmp = None
        self.fresh_folder()

    def fresh_folder(self):
        """Start over with a new lesson folder (used between subtests)."""
        if self._tmp is not None:
            self._tmp.cleanup()
        self._tmp = tempfile.TemporaryDirectory()
        self.folder = Path(self._tmp.name)
        (self.folder / "photo.jpg").write_bytes(b"\xff\xd8 synthetic photo bytes \xff\xd9")
        lesson.write_ingest_record(self.folder, "photo.jpg", orientation=6, date="2026-11-28")

    def tearDown(self):
        self._tmp.cleanup()

    def write_lesson(self, data):
        (self.folder / "lesson.json").write_text(json.dumps(data), encoding="utf-8")

    def assertRule(self, rule, field_part, data=None):
        if data is not None:
            self.write_lesson(data)
        with self.assertRaises(LessonError) as caught:
            lesson.check_lesson(self.folder)
        self.assertEqual(caught.exception.rule, rule, str(caught.exception))
        self.assertIn(field_part, caught.exception.field, str(caught.exception))
        return caught.exception

    def ingest_record(self):
        return json.loads((self.folder / "ingest.json").read_text(encoding="utf-8"))


class ValidLesson(LessonTestCase):
    def test_valid_lesson_passes_and_is_returned(self):
        self.write_lesson(VALID)
        self.assertEqual(lesson.check_lesson(self.folder), VALID)

    def test_lesson_without_widget_needs_no_misconception(self):
        data = copy.deepcopy(VALID)
        data["meta"]["widget"] = None
        data["lines"][4]["values"] = []
        data["corrections"] = [dict(VALID["corrections"][1])]
        del data["corrections"][0]["misconception"]
        data["scenes"] = []
        self.write_lesson(data)
        lesson.check_lesson(self.folder)

    def test_ingest_record_has_expected_fields(self):
        record = self.ingest_record()
        self.assertEqual(record["photo"]["orientation"], 6)
        self.assertEqual(record["date"], "2026-11-28")
        self.assertEqual(record["photo"]["sha256"], lesson.sha256_file(self.folder / "photo.jpg"))
        self.assertIsNone(record["lines_sha256"])


class FrozenLines(LessonTestCase):
    """Rule 6 and eng review D4: the lock is taken before any other rule."""

    def test_first_check_locks_line_text(self):
        self.write_lesson(VALID)
        lesson.check_lesson(self.folder)
        texts = [line["text"] for line in VALID["lines"]]
        self.assertEqual(self.ingest_record()["lines_sha256"], lesson.lines_fingerprint(texts))

    def test_failed_first_check_still_locks_lines(self):
        data = copy.deepcopy(VALID)
        data["meta"]["topic"] = "Stacks!"
        self.assertRule(1, "meta.topic", data)
        self.assertIsNotNone(self.ingest_record()["lines_sha256"])

    def test_repair_that_edits_a_line_is_rejected(self):
        broken = copy.deepcopy(VALID)
        broken["meta"]["topic"] = "Stacks!"
        self.assertRule(1, "meta.topic", broken)
        repaired = copy.deepcopy(VALID)
        repaired["lines"][3]["text"] = "used for: undo, brackets"  # "fixed" the unclear word
        self.assertRule(6, "lines[].text", repaired)

    def test_repair_that_keeps_lines_passes(self):
        broken = copy.deepcopy(VALID)
        broken["meta"]["page"] = 0
        self.assertRule(1, "meta.page", broken)
        self.write_lesson(VALID)
        lesson.check_lesson(self.folder)

    def test_no_readable_lines_means_no_lock_yet(self):
        self.assertRule(1, "lines", {"meta": VALID["meta"], "lines": []})
        self.assertIsNone(self.ingest_record()["lines_sha256"])


class Shape(LessonTestCase):
    """Rule 1."""

    def mutated(self, change):
        data = copy.deepcopy(VALID)
        change(data)
        return data

    def test_topic_that_could_escape_the_folder_is_rejected(self):
        for topic in ("../../x", "a/b", "Stacks", "", "x" * 41, 7):
            with self.subTest(topic=topic):
                self.fresh_folder()
                self.assertRule(1, "meta.topic", self.mutated(lambda d: d["meta"].update(topic=topic)))

    def test_page_must_be_a_positive_whole_number(self):
        for page in (0, -1, True, "1", 1.5):
            with self.subTest(page=page):
                self.fresh_folder()
                self.assertRule(1, "meta.page", self.mutated(lambda d: d["meta"].update(page=page)))

    def test_unknown_fields_are_rejected(self):
        self.assertRule(1, "(top level)", self.mutated(lambda d: d.update(notes="extra")))

    def test_missing_meta_field_is_named(self):
        error = self.assertRule(1, "meta", self.mutated(lambda d: d["meta"].pop("widget")))
        self.assertIn("widget", str(error))

    def test_lines_must_be_numbered_in_order(self):
        self.assertRule(1, "lines[1].n", self.mutated(lambda d: d["lines"][1].update(n=3)))

    def test_box_must_stay_inside_the_photo(self):
        self.assertRule(1, "lines[0].box", self.mutated(lambda d: d["lines"][0]["box"].update(x=0.5, w=0.6)))
        self.fresh_folder()
        self.assertRule(1, "lines[0].box.y", self.mutated(lambda d: d["lines"][0]["box"].update(y=-0.1)))

    def test_correction_without_variant_needs_misconception_when_widget_exists(self):
        self.assertRule(1, "corrections[1].misconception", self.mutated(lambda d: d["corrections"][1].pop("misconception")))

    def test_scene_op_needs_a_line(self):
        self.assertRule(1, "scenes[0].ops[0]", self.mutated(lambda d: d["scenes"][0]["ops"][0].pop("line")))

    def test_invalid_json_is_rule_1(self):
        (self.folder / "lesson.json").write_text("{not json", encoding="utf-8")
        self.assertRule(1, "lesson.json")


def without_widget(data):
    """VALID with no widget: no variants, ops or scenes left to play."""
    data["meta"]["widget"] = None
    data["corrections"] = [dict(VALID["corrections"][1])]
    data["scenes"] = []
    return data


class Ids(LessonTestCase):
    """Rule 3: the widget and every mistake variant exist in widgets/*.json."""

    def test_unknown_widget_lists_the_available_ones(self):
        data = copy.deepcopy(VALID)
        data["meta"]["widget"] = "queue"
        error = self.assertRule(3, "meta.widget", data)
        self.assertIn("stack", str(error))

    def test_widget_id_can_not_be_a_path(self):
        data = copy.deepcopy(VALID)
        data["meta"]["widget"] = "../stack"
        self.assertRule(1, "meta.widget", data)

    def test_unknown_variant_lists_the_known_ones(self):
        data = copy.deepcopy(VALID)
        data["corrections"][0]["variant"] = "push_adds_to_bottom"
        error = self.assertRule(3, "corrections[0].variant", data)
        self.assertIn("peek_removes_top", str(error))

    def test_variant_without_a_widget(self):
        data = without_widget(copy.deepcopy(VALID))
        data["corrections"] = [copy.deepcopy(VALID["corrections"][0])]
        data["lines"][4]["values"] = []
        self.assertRule(3, "corrections[0].variant", data)


class OpsAndValues(LessonTestCase):
    """Rule 4."""

    def test_variant_without_ops_is_rejected(self):
        data = copy.deepcopy(VALID)
        data["corrections"][0]["ops"] = []
        self.assertRule(4, "corrections[0].ops", data)

    def test_values_must_be_empty_without_a_widget(self):
        self.assertRule(4, "lines[4].values", without_widget(copy.deepcopy(VALID)))

    def test_scenes_need_a_widget(self):
        data = without_widget(copy.deepcopy(VALID))
        data["lines"][4]["values"] = []
        data["scenes"] = copy.deepcopy(VALID["scenes"])
        self.assertRule(4, "scenes[0].ops", data)

    def test_unknown_op_lists_the_widget_ops(self):
        data = copy.deepcopy(VALID)
        data["scenes"][0]["ops"][0]["op"] = "enqueue"
        error = self.assertRule(4, "scenes[0].ops[0].op", data)
        self.assertIn("push", str(error))

    def test_push_needs_a_whole_number(self):
        for arg in (None, "3", 2.5):  # true/false is already a rule 1 (shape) error
            with self.subTest(arg=arg):
                self.fresh_folder()
                data = copy.deepcopy(VALID)
                op = data["corrections"][0]["ops"][0]
                if arg is None:
                    del op["arg"]
                else:
                    op["arg"] = arg
                self.assertRule(4, "corrections[0].ops[0].arg", data)

    def test_pop_takes_no_argument(self):
        data = copy.deepcopy(VALID)
        data["scenes"][0]["ops"][1]["arg"] = 1
        self.assertRule(4, "scenes[0].ops[1].arg", data)

    def test_tappable_value_must_be_a_whole_number(self):
        data = copy.deepcopy(VALID)
        data["lines"][4]["values"] = [[0, 4]]  # "push" is a word, not a value
        error = self.assertRule(4, "lines[4].values[0]", data)
        self.assertIn("'push'", str(error))


GRAPH = {
    "meta": {"topic": "graphs", "page": 1, "widget": "graph"},
    "lines": [
        {"n": 1, "text": "edges: A-B, A-C, B-D", "box": BOX},
        {"n": 2, "text": "BFS from A -> A B C D", "box": BOX, "values": [[9, 10]]},
    ],
    "corrections": [],
    "scenes": [{"ops": [
        {"op": "add_edge", "arg": "A-B", "line": 1},
        {"op": "add_edge", "arg": "A-C", "line": 1},
        {"op": "bfs", "arg": "A", "line": 2},
        {"op": "step", "line": 2},
    ]}],
}


class GraphLessons(LessonTestCase):
    """Rule 4 for widgets whose ops take node names and edges."""

    def test_graph_lesson_passes(self):
        self.write_lesson(GRAPH)
        lesson.check_lesson(self.folder)

    def test_edge_must_look_like_a_dash_b(self):
        for arg in ("AB", "A--B", "A-", 3, "A B"):
            with self.subTest(arg=arg):
                self.fresh_folder()
                data = copy.deepcopy(GRAPH)
                data["scenes"][0]["ops"][0]["arg"] = arg
                self.assertRule(4, "scenes[0].ops[0].arg", data)

    def test_start_node_must_be_a_name(self):
        for arg in ("A-B", "", "toolongname", 7):
            with self.subTest(arg=arg):
                self.fresh_folder()
                data = copy.deepcopy(GRAPH)
                data["scenes"][0]["ops"][2]["arg"] = arg
                self.assertRule(4, "scenes[0].ops[2].arg", data)

    def test_tappable_value_must_be_a_node_name(self):
        data = copy.deepcopy(GRAPH)
        data["lines"][1]["values"] = [[3, 9]]  # " from " has spaces, so it can't be a node name
        self.assertRule(4, "lines[1].values[0]", data)


WEIGHTED = {
    "meta": {"topic": "shortest-paths", "page": 1, "widget": "weighted"},
    "lines": [
        {"n": 1, "text": "A-B 4, A-C 1, C-B 2", "box": BOX},
        {"n": 2, "text": "Dijkstra from A", "box": BOX, "values": [[14, 15]]},
    ],
    "scenes": [{"ops": [
        {"op": "add_edge", "arg": "A-B:4", "line": 1},
        {"op": "add_edge", "arg": "A-C:1", "line": 1},
        {"op": "add_edge", "arg": "C-B:-2", "line": 1},
        {"op": "dijkstra", "arg": "A", "line": 2},
        {"op": "step", "line": 2},
    ]}],
}


class WeightedLessons(LessonTestCase):
    """Rule 4 for edges that carry a weight, like A-B:4."""

    def test_weighted_lesson_passes(self):
        self.write_lesson(WEIGHTED)
        lesson.check_lesson(self.folder)

    def test_weighted_edge_needs_a_whole_number_weight(self):
        for arg in ("A-B", "A-B:", "A-B:4.5", "A-B:1000", "A-B 4", "A-B=4", 4):
            with self.subTest(arg=arg):
                self.fresh_folder()
                data = copy.deepcopy(WEIGHTED)
                data["scenes"][0]["ops"][0]["arg"] = arg
                error = self.assertRule(4, "scenes[0].ops[0].arg", data)
                self.assertIn("A-B:4", str(error))


class HeapLessons(LessonTestCase):
    """Rule 4: an op with a fixed list of choices only accepts those."""

    def lesson(self, order_arg):
        return {
            "meta": {"topic": "heaps", "page": 1, "widget": "heap"},
            "lines": [{"n": 1, "text": "max-heap: insert 4, 9", "box": BOX}],
            "scenes": [{"ops": [
                {"op": "order", "arg": order_arg, "line": 1},
                {"op": "insert", "arg": 4, "line": 1},
                {"op": "insert", "arg": 9, "line": 1},
                {"op": "step", "line": 1},
            ]}],
        }

    def test_min_and_max_are_accepted(self):
        for choice in ("min", "max"):
            with self.subTest(choice=choice):
                self.fresh_folder()
                self.write_lesson(self.lesson(choice))
                lesson.check_lesson(self.folder)

    def test_other_orders_are_rejected(self):
        error = self.assertRule(4, "scenes[0].ops[0].arg", self.lesson("big"))
        self.assertIn("min, max", str(error))


class References(LessonTestCase):
    """Rule 2."""

    def test_correction_on_a_missing_line(self):
        data = copy.deepcopy(VALID)
        data["corrections"][0]["line"] = 9
        self.assertRule(2, "corrections[0].line", data)

    def test_added_after_line_zero(self):
        data = copy.deepcopy(VALID)
        data["added"][0]["after_line"] = 0
        self.assertRule(2, "added[0].after_line", data)

    def test_scene_op_on_a_missing_line(self):
        data = copy.deepcopy(VALID)
        data["scenes"][0]["ops"][1]["line"] = 6
        self.assertRule(2, "scenes[0].ops[1].line", data)

    def test_span_past_the_end_of_the_line(self):
        data = copy.deepcopy(VALID)
        data["lines"][3]["unclear"] = [[16, 99]]
        self.assertRule(2, "lines[3].unclear[0]", data)

    def test_empty_span(self):
        data = copy.deepcopy(VALID)
        data["lines"][4]["values"] = [[5, 5]]
        self.assertRule(2, "lines[4].values[0]", data)


class Photo(LessonTestCase):
    """Rule 5."""

    def test_changed_photo_is_rejected(self):
        self.write_lesson(VALID)
        (self.folder / "photo.jpg").write_bytes(b"\xff\xd8 edited \xff\xd9")
        self.assertRule(5, "photo.jpg")

    def test_missing_photo_is_rejected(self):
        self.write_lesson(VALID)
        (self.folder / "photo.jpg").unlink()
        self.assertRule(5, "photo.jpg")

    def test_missing_ingest_record_is_rejected(self):
        self.write_lesson(VALID)
        (self.folder / "ingest.json").unlink()
        self.assertRule(5, "ingest.json")

    def test_hand_edited_ingest_record_is_rejected(self):
        self.write_lesson(VALID)
        record = self.ingest_record()
        record["photo"]["sha256"] = "not-a-fingerprint"
        (self.folder / "ingest.json").write_text(json.dumps(record), encoding="utf-8")
        self.assertRule(5, "photo.sha256")

    def test_png_and_webp_photos_are_accepted(self):
        for photo_file in ("photo.png", "photo.webp"):
            with self.subTest(photo_file=photo_file):
                self.fresh_folder()
                (self.folder / "photo.jpg").rename(self.folder / photo_file)
                lesson.write_ingest_record(self.folder, photo_file, orientation=6, date="2026-11-28")
                self.write_lesson(VALID)
                self.assertEqual(lesson.check_lesson(self.folder), VALID)

    def test_photo_with_another_name_is_rejected(self):
        self.write_lesson(VALID)
        record = self.ingest_record()
        record["photo"]["file"] = "photo.gif"
        (self.folder / "ingest.json").write_text(json.dumps(record), encoding="utf-8")
        self.assertRule(5, "photo.file")

    def test_ingest_record_with_extra_keys_is_rejected(self):
        self.write_lesson(VALID)
        record = self.ingest_record()
        record["topic"] = "stacks"
        (self.folder / "ingest.json").write_text(json.dumps(record), encoding="utf-8")
        self.assertRule(5, "(top level)")


if __name__ == "__main__":
    unittest.main()
