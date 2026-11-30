"""Owner of the two records behind every study page.

- ingest.json: written once by `study.py ingest`. It holds the photo's
  fingerprint, orientation and date, plus the line-text lock that the first
  build adds. The AI never writes or edits it.
- lesson.json: written by Claude. It is data only: your lines word for word,
  fill-ins, corrections and widget scenes.

Only this module reads, writes, hashes or checks these files (eng review D2).

Build rules checked here, in this order:
  6  frozen lines  the first time a lesson is checked, its line text is locked
                   in ingest.json; every later check must match it (D4)
  1  shape         every field has the right type; topic is a slug and page a
                   positive whole number
  2  references    every line number and character offset points at real text
  3  ids           the widget and every mistake variant exist in widgets/*.json
  4  ops, values   every op and argument is one the widget accepts, and every
                   tappable value fits the widget's insert op
  5  photo         the photo file still matches the fingerprint taken at ingest
"""
from __future__ import annotations

import datetime as _dt
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path

INGEST_FILE = "ingest.json"
LESSON_FILE = "lesson.json"
INGEST_VERSION = 1

RULE_NAMES = {
    1: "shape",
    2: "references",
    3: "ids",
    4: "ops and values",
    5: "photo",
    6: "frozen lines",
}

_TOPIC_RE = re.compile(r"[a-z0-9-]{1,40}")
_WIDGET_RE = re.compile(r"[a-z0-9_-]{1,40}")
_INT_TEXT_RE = re.compile(r"-?[0-9]+")
_LABEL_RE = re.compile(r"[A-Za-z0-9]{1,8}")
_EDGE_RE = re.compile(r"[A-Za-z0-9]{1,8}-[A-Za-z0-9]{1,8}")
_WEIGHTED_EDGE_RE = re.compile(r"[A-Za-z0-9]{1,8}-[A-Za-z0-9]{1,8}:-?[0-9]{1,3}")
WIDGETS_DIR = Path(__file__).resolve().parents[1] / "widgets"
_SHA_RE = re.compile(r"[0-9a-f]{64}")
_PHOTO_FILE_RE = re.compile(r"photo\.(jpg|png|webp)")
_EPS = 1e-9


class LessonError(Exception):
    """A lesson or ingest record broke a build rule.

    `rule` is the build rule number and `field` the path of the bad field,
    for example ``lines[2].box.w``.
    """

    def __init__(self, rule: int, field: str, message: str):
        super().__init__(f"rule {rule} ({RULE_NAMES[rule]}): {field}: {message}")
        self.rule = rule
        self.field = field


# ---------------------------------------------------------------- ingest.json


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 16), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_ingest_record(folder: Path, photo_file: str, orientation: int, date: str) -> dict:
    """Fingerprint folder/photo_file and write ingest.json next to it."""
    record = {
        "version": INGEST_VERSION,
        "photo": {
            "file": photo_file,
            "sha256": sha256_file(folder / photo_file),
            "orientation": orientation,
        },
        "date": date,
        "lines_sha256": None,
    }
    _check_ingest_shape(record)
    _write_json(folder / INGEST_FILE, record)
    return record


def load_ingest(folder: Path) -> dict:
    path = folder / INGEST_FILE
    try:
        record = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise LessonError(5, INGEST_FILE, "missing; run `study.py ingest` on the photo first") from None
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise LessonError(5, INGEST_FILE, f"is not valid JSON ({exc})") from None
    _check_ingest_shape(record)
    return record


def _check_ingest_shape(record: object) -> None:
    def bad(field: str, message: str) -> LessonError:
        return LessonError(5, f"{INGEST_FILE}: {field}", f"{message}; ingest.json must stay exactly as ingest wrote it")

    if not isinstance(record, dict) or set(record) != {"version", "photo", "date", "lines_sha256"}:
        raise bad("(top level)", "unexpected keys")
    if record["version"] != INGEST_VERSION:
        raise bad("version", f"must be {INGEST_VERSION}")
    photo = record["photo"]
    if not isinstance(photo, dict) or set(photo) != {"file", "sha256", "orientation"}:
        raise bad("photo", "unexpected keys")
    if not isinstance(photo["file"], str) or not _PHOTO_FILE_RE.fullmatch(photo["file"]):
        raise bad("photo.file", "must be photo.jpg, photo.png or photo.webp")
    if not isinstance(photo["sha256"], str) or not _SHA_RE.fullmatch(photo["sha256"]):
        raise bad("photo.sha256", "must be a 64-character hex fingerprint")
    if not _is_int(photo["orientation"]) or not 1 <= photo["orientation"] <= 8:
        raise bad("photo.orientation", "must be a whole number from 1 to 8")
    if not isinstance(record["date"], str):
        raise bad("date", "must be a YYYY-MM-DD date")
    try:
        _dt.date.fromisoformat(record["date"])
    except ValueError:
        raise bad("date", "must be a YYYY-MM-DD date") from None
    lines_sha = record["lines_sha256"]
    if lines_sha is not None and (not isinstance(lines_sha, str) or not _SHA_RE.fullmatch(lines_sha)):
        raise bad("lines_sha256", "must be null or a 64-character hex fingerprint")


# ---------------------------------------------------------------- lesson.json


def load_lesson(folder: Path) -> object:
    path = folder / LESSON_FILE
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise LessonError(1, LESSON_FILE, "missing") from None
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise LessonError(1, LESSON_FILE, f"is not valid JSON ({exc})") from None


def check_lesson(folder: Path, widgets_dir: Path = WIDGETS_DIR) -> dict:
    """Check folder/lesson.json against rules 6, 1, 2, 3, 4 and 5; return the lesson.

    The line-text lock (rule 6) is taken before any other rule runs, so even
    the repairs Claude makes after a failed first check can't change your
    words (D4). If the first lesson has no readable line text at all, there
    is nothing to lock yet; rule 1 reports that, and the lock is taken on the
    next check.
    """
    ingest = load_ingest(folder)
    lesson = load_lesson(folder)
    _lock_lines(folder, ingest, lesson)
    _check_shape(lesson)
    _check_references(lesson)
    widget = lesson["meta"]["widget"]
    manifest = load_manifest(widgets_dir, widget) if widget is not None else None
    _check_ids(lesson, manifest)
    _check_ops_and_values(lesson, manifest)
    _check_photo(folder, ingest)
    return lesson


def load_manifest(widgets_dir: Path, widget: str) -> dict:
    """Load widgets/<widget>.json; an unknown widget id breaks rule 3."""
    path = widgets_dir / f"{widget}.json"
    if not path.is_file():
        available = ", ".join(sorted(p.stem for p in widgets_dir.glob("*.json"))) or "none"
        raise LessonError(3, "meta.widget", f"no widget named '{widget}'; available: {available}")
    return json.loads(path.read_text(encoding="utf-8"))


def lines_fingerprint(texts: list) -> str:
    blob = json.dumps(texts, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def _lock_lines(folder: Path, ingest: dict, lesson: object) -> None:
    texts = _line_texts(lesson)
    if texts is None:
        return
    fingerprint = lines_fingerprint(texts)
    if ingest["lines_sha256"] is None:
        ingest["lines_sha256"] = fingerprint
        _write_json(folder / INGEST_FILE, ingest)
    elif ingest["lines_sha256"] != fingerprint:
        raise LessonError(
            6,
            "lines[].text",
            "line text changed since it was locked; your words can't be edited. "
            "To redo the transcription, run ingest on the photo again",
        )


def _line_texts(lesson: object) -> list | None:
    if not isinstance(lesson, dict):
        return None
    lines = lesson.get("lines")
    if not isinstance(lines, list) or not lines:
        return None
    if not all(isinstance(line, dict) and isinstance(line.get("text"), str) for line in lines):
        return None
    return [line["text"] for line in lines]


# ------------------------------------------------------------------- rule 1


_TOP_REQUIRED = {"meta", "lines"}
_TOP_OPTIONAL = {"added", "corrections", "scenes"}
_META_KEYS = {"topic", "page", "widget"}
_LINE_REQUIRED = {"n", "text", "box"}
_LINE_OPTIONAL = {"unclear", "values"}
_BOX_KEYS = {"x", "y", "w", "h"}
_ADDED_KEYS = {"after_line", "text"}
_CORRECTION_REQUIRED = {"line", "reading", "issue", "correct"}
_CORRECTION_OPTIONAL = {"variant", "ops", "misconception", "unverified_steps"}


def _check_shape(lesson: object) -> None:
    if not isinstance(lesson, dict):
        raise LessonError(1, "(top level)", "must be a JSON object")
    _check_keys(lesson, "(top level)", _TOP_REQUIRED, _TOP_OPTIONAL)

    meta = lesson["meta"]
    if not isinstance(meta, dict):
        raise LessonError(1, "meta", "must be an object")
    _check_keys(meta, "meta", _META_KEYS, set())
    topic = meta["topic"]
    if not isinstance(topic, str) or not _TOPIC_RE.fullmatch(topic):
        raise LessonError(1, "meta.topic", "must be a slug like 'stacks': a-z, 0-9 and '-', at most 40 characters")
    if not _is_int(meta["page"]) or meta["page"] < 1:
        raise LessonError(1, "meta.page", "must be a whole number, 1 or more")
    widget = meta["widget"]
    if widget is not None and (not isinstance(widget, str) or not _WIDGET_RE.fullmatch(widget)):
        raise LessonError(1, "meta.widget", "must be a widget id like 'stack' or null")

    lines = lesson["lines"]
    if not isinstance(lines, list) or not lines:
        raise LessonError(1, "lines", "must be a non-empty list")
    for index, line in enumerate(lines):
        field = f"lines[{index}]"
        if not isinstance(line, dict):
            raise LessonError(1, field, "must be an object")
        _check_keys(line, field, _LINE_REQUIRED, _LINE_OPTIONAL)
        if not _is_int(line["n"]) or line["n"] != index + 1:
            raise LessonError(1, f"{field}.n", f"must be {index + 1}: lines are numbered 1, 2, 3... in order")
        if not isinstance(line["text"], str):
            raise LessonError(1, f"{field}.text", "must be a string")
        _check_box(line["box"], f"{field}.box")
        for key in ("unclear", "values"):
            _check_spans(line.get(key, []), f"{field}.{key}")

    for index, item in enumerate(_optional_list(lesson, "added")):
        field = f"added[{index}]"
        if not isinstance(item, dict):
            raise LessonError(1, field, "must be an object")
        _check_keys(item, field, _ADDED_KEYS, set())
        _require_int(item["after_line"], f"{field}.after_line")
        _require_text(item["text"], f"{field}.text")

    for index, item in enumerate(_optional_list(lesson, "corrections")):
        field = f"corrections[{index}]"
        if not isinstance(item, dict):
            raise LessonError(1, field, "must be an object")
        _check_keys(item, field, _CORRECTION_REQUIRED, _CORRECTION_OPTIONAL)
        _require_int(item["line"], f"{field}.line")
        for key in ("reading", "issue", "correct"):
            _require_text(item[key], f"{field}.{key}")
        if "variant" in item:
            _require_text(item["variant"], f"{field}.variant")
        if "ops" in item:
            _check_ops(item["ops"], f"{field}.ops", line_required=False)
        if "misconception" in item:
            _require_text(item["misconception"], f"{field}.misconception")
        elif widget is not None and "variant" not in item:
            raise LessonError(
                1,
                f"{field}.misconception",
                "required when the lesson has a widget and this correction has no variant: "
                "describe the mistake in general words, without quoting the notes",
            )
        if "unverified_steps" in item and not isinstance(item["unverified_steps"], list):
            raise LessonError(1, f"{field}.unverified_steps", "must be a list of states")

    for index, scene in enumerate(_optional_list(lesson, "scenes")):
        field = f"scenes[{index}]"
        if not isinstance(scene, dict):
            raise LessonError(1, field, "must be an object")
        _check_keys(scene, field, {"ops"}, set())
        _check_ops(scene["ops"], f"{field}.ops", line_required=True)
        if not scene["ops"]:
            raise LessonError(1, f"{field}.ops", "must list at least one op")


def _check_keys(obj: dict, field: str, required: set, optional: set) -> None:
    missing = sorted(required - set(obj))
    if missing:
        raise LessonError(1, field, f"missing {', '.join(missing)}")
    unknown = sorted(set(obj) - required - optional)
    if unknown:
        raise LessonError(1, field, f"unknown field(s) {', '.join(unknown)}")


def _check_box(box: object, field: str) -> None:
    if not isinstance(box, dict):
        raise LessonError(1, field, "must be an object with x, y, w and h")
    _check_keys(box, field, _BOX_KEYS, set())
    for key in ("x", "y", "w", "h"):
        value = box[key]
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= 1:
            raise LessonError(1, f"{field}.{key}", "must be a number from 0 to 1")
    if box["w"] <= 0 or box["h"] <= 0:
        raise LessonError(1, field, "w and h must be greater than 0")
    if box["x"] + box["w"] > 1 + _EPS or box["y"] + box["h"] > 1 + _EPS:
        raise LessonError(1, field, "must stay inside the photo (x + w and y + h at most 1)")


def _check_spans(spans: object, field: str) -> None:
    if not isinstance(spans, list):
        raise LessonError(1, field, "must be a list of [start, end] pairs")
    for index, span in enumerate(spans):
        if not (isinstance(span, list) and len(span) == 2 and all(_is_int(v) for v in span)):
            raise LessonError(1, f"{field}[{index}]", "must be a [start, end] pair of whole numbers")


def _check_ops(ops: object, field: str, line_required: bool) -> None:
    if not isinstance(ops, list):
        raise LessonError(1, field, "must be a list of ops")
    for index, op in enumerate(ops):
        op_field = f"{field}[{index}]"
        if not isinstance(op, dict):
            raise LessonError(1, op_field, "must be an object")
        _check_keys(op, op_field, {"op", "line"} if line_required else {"op"}, {"arg"} if line_required else {"arg", "line"})
        _require_text(op["op"], f"{op_field}.op")
        if "arg" in op and (isinstance(op["arg"], bool) or not isinstance(op["arg"], (int, float, str))):
            raise LessonError(1, f"{op_field}.arg", "must be a number or a string")
        if "line" in op:
            _require_int(op["line"], f"{op_field}.line")


def _optional_list(lesson: dict, key: str) -> list:
    value = lesson.get(key, [])
    if not isinstance(value, list):
        raise LessonError(1, key, "must be a list")
    return value


def _require_int(value: object, field: str) -> None:
    if not _is_int(value):
        raise LessonError(1, field, "must be a whole number")


def _require_text(value: object, field: str) -> None:
    if not isinstance(value, str) or not value.strip():
        raise LessonError(1, field, "must be non-empty text")


def _is_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


# ------------------------------------------------------------------- rule 3


def _check_ids(lesson: dict, manifest: dict | None) -> None:
    for index, item in enumerate(lesson.get("corrections", [])):
        if "variant" not in item:
            continue
        field = f"corrections[{index}].variant"
        if manifest is None:
            raise LessonError(3, field, "a mistake variant needs a widget; set meta.widget or drop the variant")
        if item["variant"] not in manifest["variants"]:
            known = ", ".join(sorted(manifest["variants"]))
            raise LessonError(3, field, f"'{item['variant']}' isn't a known {manifest['id']} mistake; known: {known}")


# ------------------------------------------------------------------- rule 4


def _check_ops_and_values(lesson: dict, manifest: dict | None) -> None:
    op_lists = [(f"scenes[{i}].ops", scene["ops"]) for i, scene in enumerate(lesson.get("scenes", []))]
    for index, item in enumerate(lesson.get("corrections", [])):
        if "variant" in item and not item.get("ops"):
            raise LessonError(4, f"corrections[{index}].ops", "a correction with a variant needs a non-empty ops list")
        if "ops" in item:
            op_lists.append((f"corrections[{index}].ops", item["ops"]))

    if manifest is None:
        for field, ops in op_lists:
            if ops:
                raise LessonError(4, field, "ops need a widget; set meta.widget or use unverified_steps")
        for index, line in enumerate(lesson["lines"]):
            if line.get("values"):
                raise LessonError(4, f"lines[{index}].values", "must be empty when the lesson has no widget")
        return

    for field, ops in op_lists:
        for index, op in enumerate(ops):
            _check_op(op, manifest, f"{field}[{index}]")
    insert_arg = manifest["ops"][manifest["insert_op"]]["arg"]
    token_re, kind = (_INT_TEXT_RE, "a whole number") if insert_arg == "int" else (_LABEL_RE, "a node name like A")
    for index, line in enumerate(lesson["lines"]):
        for span_index, (start, end) in enumerate(line.get("values", [])):
            token = line["text"][start:end]
            if not token_re.fullmatch(token):
                raise LessonError(
                    4,
                    f"lines[{index}].values[{span_index}]",
                    f"'{token}' isn't {kind}, so tapping it can't {manifest['insert_op']} it",
                )


def _check_op(op: dict, manifest: dict, field: str) -> None:
    spec = manifest["ops"].get(op["op"])
    if spec is None:
        known = ", ".join(manifest["ops"])
        raise LessonError(4, f"{field}.op", f"'{op['op']}' isn't a {manifest['id']} op; ops: {known}")
    if spec["arg"] == "none" and "arg" in op:
        raise LessonError(4, f"{field}.arg", f"{op['op']} takes no argument")
    if spec["arg"] == "int" and not _is_int(op.get("arg")):
        raise LessonError(4, f"{field}.arg", f"{op['op']} needs a whole number")
    if spec["arg"] == "label" and not (isinstance(op.get("arg"), str) and _LABEL_RE.fullmatch(op["arg"])):
        raise LessonError(4, f"{field}.arg", f"{op['op']} needs a node name like A (letters or digits, up to 8)")
    if spec["arg"] == "edge" and not (isinstance(op.get("arg"), str) and _EDGE_RE.fullmatch(op["arg"])):
        raise LessonError(4, f"{field}.arg", f"{op['op']} needs an edge like A-B")
    if spec["arg"] == "weighted_edge" and not (
        isinstance(op.get("arg"), str) and _WEIGHTED_EDGE_RE.fullmatch(op["arg"])
    ):
        raise LessonError(4, f"{field}.arg", f"{op['op']} needs an edge with a weight like A-B:4 (a whole number, up to 3 digits)")
    if "choices" in spec and op.get("arg") not in spec["choices"]:
        raise LessonError(4, f"{field}.arg", f"{op['op']} must be one of: {', '.join(spec['choices'])}")


# ------------------------------------------------------------------- rule 2


def _check_references(lesson: dict) -> None:
    lines = lesson["lines"]
    count = len(lines)

    def check_line(number: int, field: str) -> None:
        if not 1 <= number <= count:
            raise LessonError(2, field, f"line {number} doesn't exist; this lesson has lines 1 to {count}")

    for index, line in enumerate(lines):
        length = len(line["text"])
        for key in ("unclear", "values"):
            for span_index, (start, end) in enumerate(line.get(key, [])):
                if not 0 <= start < end <= length:
                    raise LessonError(
                        2,
                        f"lines[{index}].{key}[{span_index}]",
                        f"[{start}, {end}] must satisfy 0 <= start < end <= {length} (the line's length)",
                    )
    for index, item in enumerate(lesson.get("added", [])):
        check_line(item["after_line"], f"added[{index}].after_line")
    for index, item in enumerate(lesson.get("corrections", [])):
        check_line(item["line"], f"corrections[{index}].line")
        for op_index, op in enumerate(item.get("ops", [])):
            if "line" in op:
                check_line(op["line"], f"corrections[{index}].ops[{op_index}].line")
    for index, scene in enumerate(lesson.get("scenes", [])):
        for op_index, op in enumerate(scene["ops"]):
            check_line(op["line"], f"scenes[{index}].ops[{op_index}].line")


# ------------------------------------------------------------------- rule 5


def _check_photo(folder: Path, ingest: dict) -> None:
    photo = ingest["photo"]
    path = folder / photo["file"]
    if not path.is_file():
        raise LessonError(5, photo["file"], "the photo file is missing")
    if sha256_file(path) != photo["sha256"]:
        raise LessonError(5, photo["file"], "the photo changed after ingest; run ingest again on the original photo")


# ---------------------------------------------------------------- helpers


def _write_json(path: Path, data: dict) -> None:
    """Write JSON atomically so a crash never leaves a half-written record."""
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(data, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
