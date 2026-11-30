#!/usr/bin/env python3
"""notes-to-study-page command line.

    python3 study.py ingest PHOTO [--root DIR]
    python3 study.py build FOLDER [--root DIR]

ingest copies a JPEG, PNG or WebP photo of your notes into a new folder under
~/study-pages/_incoming/ and prints that folder's path. The copy has its
location data and other metadata removed, while the image data itself is
kept byte for byte, along with the color profile. Then lesson.py records the
photo's fingerprint, orientation and date in ingest.json.

Set STUDY_PAGES_DIR, or pass --root, to keep study pages somewhere other
than ~/study-pages. Study pages never go inside this repo.

build checks the folder's lesson.json (lesson.py, rules 1-6), writes one
self-contained page.html (photo, styles, code and data inside it, so it
opens offline) and files the folder under <root>/<topic>/p<page>/.
"""
from __future__ import annotations

import argparse
import base64
import datetime as _dt
import json
import os
import sys
import zlib
from html import escape
from pathlib import Path
from string import Template

import lesson

NOT_SUPPORTED = "only JPEG, PNG and WebP photos are supported; share or export the photo as JPEG and try again"
HEIC = (
    "this is a HEIC photo, the iPhone's usual format, which ingest can't read; share or export it as JPEG "
    "and try again. To take JPEG photos from now on, set Settings > Camera > Formats to Most Compatible"
)
DAMAGED = "this photo looks damaged or incomplete; export it again and retry"

_SOS, _EOI = 0xDA, 0xD9
_APP0, _APP1, _APP2, _APP14 = 0xE0, 0xE1, 0xE2, 0xEE
_STANDALONE = {0x01, *range(0xD0, 0xD8)}  # TEM and RST0-RST7 carry no length
_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
# The PNG chunks that hold the picture or set how its colors display.
_PNG_KEEP = {
    b"IHDR", b"PLTE", b"IDAT", b"IEND", b"tRNS", b"bKGD", b"pHYs", b"sBIT",
    b"gAMA", b"cHRM", b"sRGB", b"iCCP", b"cICP", b"mDCV", b"cLLI",
}
# The WebP chunks that hold the picture (frames and transparency too) or its color profile.
_WEBP_KEEP = {b"VP8X", b"VP8 ", b"VP8L", b"ALPH", b"ANIM", b"ANMF", b"ICCP"}
_WEBP_IMAGE = {b"VP8 ", b"VP8L", b"ANMF"}
_VP8X_EXIF, _VP8X_XMP = 0x08, 0x04  # flags in the first byte of the VP8X chunk
_MEDIA_TYPES = {".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
_HEIC_BRANDS = {b"heic", b"heix", b"heim", b"heis", b"hevc", b"hevx", b"mif1", b"msf1"}
_REPO = Path(__file__).resolve().parents[2]
_SKILL = Path(__file__).resolve().parents[1]
_LIB = _SKILL / "lib"
_TEMPLATE = _SKILL / "template" / "study-page.html"
_JSON_LT = chr(92) + "u003c"  # JSON's escape for "<", so note text can't close the script tag
_ACRONYMS = {"avl", "bst", "bfs", "dfs", "dag", "mst"}  # shown in capitals in page titles


class StudyError(Exception):
    """Something the student can fix; the message says what to do."""


class PhotoError(StudyError):
    """The photo can't be ingested."""


class BuildError(StudyError):
    """The page can't be built or filed."""


# ----------------------------------------------------------- photo cleaning


def clean_photo(data: bytes) -> tuple[bytes, dict, str]:
    """Return (cleaned photo, info, file extension), going by the photo's bytes
    rather than its name. info is as described in strip_jpeg."""
    if data.startswith(b"\xff\xd8"):
        return (*strip_jpeg(data), "jpg")
    if data.startswith(_PNG_SIGNATURE):
        return (*strip_png(data), "png")
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return (*strip_webp(data), "webp")
    if data[4:8] == b"ftyp" and data[8:12] in _HEIC_BRANDS:
        raise PhotoError(HEIC)  # reading it would need a package beyond Python's own
    raise PhotoError(NOT_SUPPORTED)


def strip_jpeg(data: bytes) -> tuple[bytes, dict]:
    """Return (cleaned JPEG, info) for one JPEG file's bytes.

    Kept: every image segment and all image data byte for byte, the JFIF
    header (APP0), the ICC color profile (APP2 "ICC_PROFILE") and the Adobe
    color marker (APP14), so the photo looks exactly the same.
    Removed: Exif and XMP (APP1, which hold GPS location, camera and dates),
    every other APPn segment, comments, and anything after the end-of-image
    marker (phones append extra images there, with their own metadata).

    info["orientation"] is the Exif orientation (1-8, default 1) and
    info["date"] the Exif date taken as YYYY-MM-DD, or None.
    """
    if data[:2] != b"\xff\xd8":
        raise PhotoError(NOT_SUPPORTED)
    out = bytearray(data[:2])
    info = {"orientation": 1, "date": None}
    exif_read = False
    seen_scan = False
    i, size = 2, len(data)
    while True:
        if i >= size or data[i] != 0xFF:
            raise PhotoError(DAMAGED)
        while i < size and data[i] == 0xFF:  # fill bytes before a marker
            i += 1
        if i >= size:
            raise PhotoError(DAMAGED)
        marker = data[i]
        i += 1
        if marker == _EOI:
            if not seen_scan:
                raise PhotoError(DAMAGED)
            out += b"\xff\xd9"
            return bytes(out), info
        if marker in _STANDALONE:
            out += bytes((0xFF, marker))
            continue
        if i + 2 > size:
            raise PhotoError(DAMAGED)
        length = int.from_bytes(data[i:i + 2], "big")
        if length < 2 or i + length > size:
            raise PhotoError(DAMAGED)
        segment = b"\xff" + bytes((marker,)) + data[i:i + length]
        payload = data[i + 2:i + length]
        i += length
        if marker == _SOS:
            seen_scan = True
            out += segment
            i = _copy_scan(data, i, out)
        elif _keep(marker, payload):
            out += segment
        elif marker == _APP1 and payload.startswith(b"Exif\x00\x00") and not exif_read:
            info.update(read_exif(payload[6:]))
            exif_read = True


def _copy_scan(data: bytes, i: int, out: bytearray) -> int:
    """Copy entropy-coded image data up to the next real marker; return its index.

    Inside image data, 0xFF is always followed by 0x00 (a stuffed byte) or a
    restart marker, so the first 0xFF followed by anything else starts a marker.
    """
    size = len(data)
    start = i
    while True:
        j = data.find(b"\xff", i)
        if j == -1 or j + 1 >= size:
            raise PhotoError(DAMAGED)
        following = data[j + 1]
        if following == 0x00 or 0xD0 <= following <= 0xD7:
            i = j + 2
            continue
        out += data[start:j]
        return j


def _keep(marker: int, payload: bytes) -> bool:
    if marker == _APP0:
        return True
    if marker == _APP2:
        return payload.startswith(b"ICC_PROFILE\x00")
    if marker == _APP14:
        return payload.startswith(b"Adobe")
    if 0xE0 <= marker <= 0xEF or marker == 0xFE:  # other APPn, COM
        return False
    return True


def strip_png(data: bytes) -> tuple[bytes, dict]:
    """Return (cleaned PNG, info) for one PNG file's bytes.

    Kept, byte for byte: the header, palette and image data, and the chunks
    that set how the colors display (color profile, gamma, transparency).
    Removed: text chunks (which can hold XMP with GPS location), Exif, the
    timestamp, every other extra chunk (animation frames too, which leaves
    the still image), and anything after the end chunk.

    info is as described in strip_jpeg, read from the eXIf chunk.
    """
    if not data.startswith(_PNG_SIGNATURE):
        raise PhotoError(NOT_SUPPORTED)
    out = bytearray(_PNG_SIGNATURE)
    info = {"orientation": 1, "date": None}
    seen_data = False
    i, size = len(_PNG_SIGNATURE), len(data)
    while True:
        if i + 12 > size:
            raise PhotoError(DAMAGED)
        length = int.from_bytes(data[i:i + 4], "big")
        kind = data[i + 4:i + 8]
        end = i + 12 + length
        if end > size or zlib.crc32(data[i + 4:end - 4]) != int.from_bytes(data[end - 4:end], "big"):
            raise PhotoError(DAMAGED)
        if i == len(_PNG_SIGNATURE) and kind != b"IHDR":
            raise PhotoError(DAMAGED)
        if kind in _PNG_KEEP:
            out += data[i:end]
        elif kind == b"eXIf":
            info.update(read_exif(_tiff_block(data[i + 8:end - 4])))
        seen_data = seen_data or kind == b"IDAT"
        i = end
        if kind == b"IEND":
            if not seen_data:
                raise PhotoError(DAMAGED)
            return bytes(out), info


def strip_webp(data: bytes) -> tuple[bytes, dict]:
    """Return (cleaned WebP, info) for one WebP file's bytes.

    Kept, byte for byte: the image data (lossy or lossless, transparency and
    animation frames) and the color profile. Removed: Exif and XMP (which
    hold GPS location, camera and dates), any other chunk, and anything after
    the end the file states. The header's Exif and XMP flags are cleared to
    match. info is as described in strip_jpeg, read from the EXIF chunk.
    """
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise PhotoError(NOT_SUPPORTED)
    end = 8 + int.from_bytes(data[4:8], "little")
    if end > len(data):
        raise PhotoError(DAMAGED)
    body = bytearray()
    info = {"orientation": 1, "date": None}
    seen_image = False
    i = 12
    while i < end:
        if i + 8 > end:
            raise PhotoError(DAMAGED)
        kind = data[i:i + 4]
        length = int.from_bytes(data[i + 4:i + 8], "little")
        if i + 8 + length > end or (kind == b"VP8X" and length != 10):
            raise PhotoError(DAMAGED)
        stop = min(i + 8 + length + length % 2, end)  # chunks are padded to an even length
        if kind == b"VP8X":
            flags = data[i + 8] & ~(_VP8X_EXIF | _VP8X_XMP)
            body += data[i:i + 8] + bytes((flags,)) + data[i + 9:stop]
        elif kind in _WEBP_KEEP:
            body += data[i:stop]
        elif kind == b"EXIF":
            info.update(read_exif(_tiff_block(data[i + 8:i + 8 + length])))
        seen_image = seen_image or kind in _WEBP_IMAGE
        i = stop
    if not seen_image:
        raise PhotoError(DAMAGED)
    return b"RIFF" + (len(body) + 4).to_bytes(4, "little") + b"WEBP" + bytes(body), info


def _tiff_block(exif: bytes) -> bytes:
    """Exif chunks hold a bare TIFF block, but some apps keep JPEG's prefix."""
    return exif[6:] if exif.startswith(b"Exif\x00\x00") else exif


def read_exif(tiff: bytes) -> dict:
    """Read orientation and date taken from an Exif TIFF block.

    Broken or unusual Exif never blocks ingest: whatever can't be read is
    simply left out, since the block is removed either way.
    """
    found: dict = {}
    try:
        if tiff[:2] == b"II":
            order = "little"
        elif tiff[:2] == b"MM":
            order = "big"
        else:
            return found

        def number(offset: int, width: int) -> int:
            if offset < 0 or offset + width > len(tiff):
                raise ValueError("offset outside the Exif block")
            return int.from_bytes(tiff[offset:offset + width], order)

        def entries(offset: int) -> dict:
            count = number(offset, 2)
            table = {}
            for k in range(count):
                entry = offset + 2 + 12 * k
                table[number(entry, 2)] = (number(entry + 2, 2), number(entry + 4, 4), entry + 8)
            return table

        def text(entry: tuple) -> str:
            kind, count, value_at = entry
            if kind != 2 or count < 1:
                raise ValueError("not ASCII")
            start = value_at if count <= 4 else number(value_at, 4)
            if start + count > len(tiff):
                raise ValueError("text outside the Exif block")
            return tiff[start:start + count].split(b"\x00", 1)[0].decode("ascii")

        if number(2, 2) != 42:
            return found
        ifd0 = entries(number(4, 4))
        if 0x0112 in ifd0 and ifd0[0x0112][0] == 3:
            orientation = number(ifd0[0x0112][2], 2)
            if 1 <= orientation <= 8:
                found["orientation"] = orientation
        stamp = None
        if 0x8769 in ifd0:
            exif_ifd = entries(number(ifd0[0x8769][2], 4))
            if 0x9003 in exif_ifd:
                stamp = text(exif_ifd[0x9003])
        if stamp is None and 0x0132 in ifd0:
            stamp = text(ifd0[0x0132])
        if stamp:
            found["date"] = _dt.datetime.strptime(stamp.strip(), "%Y:%m:%d %H:%M:%S").date().isoformat()
    except (ValueError, UnicodeDecodeError):
        pass
    return found


# ------------------------------------------------------------------ ingest


def default_root() -> Path:
    return Path(os.environ.get("STUDY_PAGES_DIR", "~/study-pages")).expanduser()


def _checked_root(root: Path) -> Path:
    root = root.expanduser().resolve()
    if (_REPO / ".git").exists() and root.is_relative_to(_REPO):
        raise StudyError(f"study pages must live outside this repo (got {root}); they hold your private notes")
    return root


def ingest(photo: Path, root: Path) -> Path:
    """Clean the photo into a new folder under root/_incoming/; return the folder."""
    root = _checked_root(root)
    try:
        data = photo.read_bytes()
    except OSError as exc:
        raise PhotoError(f"can't read {photo}: {exc.strerror}") from None
    clean, info, extension = clean_photo(data)

    incoming = root / "_incoming"
    incoming.mkdir(parents=True, exist_ok=True)
    stamp = _dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    for attempt in range(100):
        folder = incoming / (stamp if attempt == 0 else f"{stamp}-{attempt + 1}")
        try:
            folder.mkdir()
            break
        except FileExistsError:
            continue
    else:
        raise PhotoError(f"too many ingests in one second under {incoming}")

    photo_file = f"photo.{extension}"
    (folder / photo_file).write_bytes(clean)
    lesson.write_ingest_record(
        folder,
        photo_file,
        orientation=info["orientation"],
        date=info["date"] or _dt.date.today().isoformat(),
    )
    return folder


# ------------------------------------------------------------------- build


def build(folder: Path, root: Path) -> Path:
    """Check a lesson folder, write its page.html and file it under root.

    A folder still in root/_incoming/ moves to root/<topic>/p<page>/ first.
    The build refuses instead of overwriting an existing page, and rebuilds
    an already-filed folder in place. Returns the path of page.html.
    """
    root = _checked_root(root)
    folder = folder.expanduser().resolve()
    data = lesson.check_lesson(folder)
    record = lesson.load_ingest(folder)
    meta = data["meta"]
    manifest = lesson.load_manifest(lesson.WIDGETS_DIR, meta["widget"]) if meta["widget"] else None
    page = render_page(data, record, manifest, folder / record["photo"]["file"])

    target = root / meta["topic"] / f"p{meta['page']}"
    if folder != target:
        if folder.parent != root / "_incoming":
            raise BuildError(
                f"{folder} doesn't match this lesson's topic and page ({target}); "
                "build lessons from _incoming/ or from their own topic folder"
            )
        if target.exists():
            raise BuildError(
                f"there's already a page for {meta['topic']} page {meta['page']} at {target}; "
                "change meta.page, or move that folder away first"
            )
        target.parent.mkdir(parents=True, exist_ok=True)
        folder.rename(target)
        folder = target
    page_path = folder / "page.html"
    page_path.write_text(page, encoding="utf-8")
    return page_path


def render_page(data: dict, record: dict, manifest: dict | None, photo_path: Path) -> str:
    """The study page as one self-contained HTML document (eng review D3 and D5).

    Your photo, lines, fill-ins and correction questions are written here as
    plain, escaped HTML, so they show even without JavaScript. The scripts
    get the lesson as a JSON block and the code through one import map that
    holds lib/core.js, lib/page.js and the widget file byte for byte.
    """
    meta = data["meta"]
    lines = data["lines"]
    title = " ".join(w.upper() if w in _ACRONYMS else w.capitalize() for w in meta["topic"].split("-"))
    if meta["page"] > 1:
        title += f", page {meta['page']}"
    unclear = sum(1 for line in lines if line.get("unclear"))
    summary = f"from your notes · photo date {record['date']} · {len(lines)} lines read, {unclear} unclear"

    hide_boxes = record["photo"]["orientation"] != 1  # page.js shows them once the photo is turned upright
    photo = base64.b64encode(photo_path.read_bytes()).decode("ascii")
    photo_panel = (
        '<div class="photo-frame">'
        f'<img src="data:{_MEDIA_TYPES[photo_path.suffix]};base64,{photo}" alt="Photo of your notes: {escape(title)}">'
        + "".join(_box_html(line, hide_boxes) for line in lines)
        + "</div>"
    )

    payload = {"orientation": record["photo"]["orientation"], "manifest": manifest, "lesson": data}
    imports = {"core": _module_url(_LIB / "core.js"), "page": _module_url(_LIB / "page.js")}
    if manifest is not None:
        imports["widget"] = _module_url(lesson.WIDGETS_DIR / f"{meta['widget']}.js")

    return Template(_TEMPLATE.read_text(encoding="utf-8")).substitute(
        title=escape(f"{title}: study page"),
        topic_title=escape(title),
        summary=escape(summary),
        photo_panel=photo_panel,
        transcript="\n".join(_transcript_html(data, manifest)),
        data_json=json.dumps(payload, ensure_ascii=False).replace("<", _JSON_LT),
        import_map=json.dumps({"imports": imports}),
        widget_note=escape(
            "Turn on JavaScript to try the hands-on part. Your notes, fill-ins "
            "and correction questions work without it."
        ),
    )


def _box_html(line: dict, hidden: bool) -> str:
    box = line["box"]
    style = "; ".join(
        f"{prop}: {box[key] * 100:.4f}%" for prop, key in (("left", "x"), ("top", "y"), ("width", "w"), ("height", "h"))
    )
    hidden_attr = " hidden" if hidden else ""
    return f'<div class="box" data-line="{line["n"]}" style="{style}" title="Line {line["n"]}"{hidden_attr}></div>'


def _transcript_html(data: dict, manifest: dict | None) -> list:
    rows = []
    corrections = data.get("corrections", [])
    for line in data["lines"]:
        n = line["n"]
        rows.append(
            f'      <li class="line" data-line="{n}" id="line-{n}">'
            f'<span class="n">{n}</span><span class="text">{_line_text_html(line)}</span></li>'
        )
        for item in data.get("added", []):
            if item["after_line"] == n:
                rows.append(f'      <li class="added"><span class="tag">+ added</span>{escape(item["text"])}</li>')
        for index, item in enumerate(corrections):
            if item["line"] == n:
                rows.append(_correction_html(index, item, manifest))
    return rows


def _line_text_html(line: dict) -> str:
    """Your words, escaped, with unreadable parts shown as [unclear: ...]."""
    text = line["text"]
    spans = sorted(line.get("unclear", []))
    merged: list = []
    for start, end in spans:
        if merged and start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    out, at = [], 0
    for start, end in merged:
        out.append(escape(text[at:start]))
        out.append(f'<span class="unclear" title="Couldn\'t read these characters">[unclear: {escape(text[start:end])}]</span>')
        at = end
    out.append(escape(text[at:]))
    return "".join(out)


def _correction_html(index: int, item: dict, manifest: dict | None) -> str:
    reading = escape(item["reading"])
    if manifest is not None and "variant" in item:
        claim = escape(manifest["variants"][item["variant"]]["claim"])
        question = f"I read line {item['line']} as “{reading}”, meaning {claim}. Is that what you meant?"
    else:
        question = f"I read line {item['line']} as “{reading}”. Is that what you meant?"
    return (
        f'      <li class="correction" data-correction="{index}">'
        f'<p class="question"><span class="badge" aria-hidden="true">?</span>{question}</p>'
        '<div class="answers" hidden></div>'
        f'<div class="fix" hidden><p><strong>What\'s wrong:</strong> {escape(item["issue"])}</p>'
        f'<p><strong>Correct:</strong> {escape(item["correct"])}</p></div>'
        '<div class="extra"></div></li>'
    )


def _module_url(path: Path) -> str:
    return "data:text/javascript;base64," + base64.b64encode(path.read_bytes()).decode("ascii")


# --------------------------------------------------------------------- CLI


def main(argv: list | None = None) -> int:
    parser = argparse.ArgumentParser(prog="study.py", description="Turn photos of your notes into study pages.")
    commands = parser.add_subparsers(dest="command", required=True)
    ingest_cmd = commands.add_parser("ingest", help="copy a JPEG, PNG or WebP photo into a new lesson folder, without its metadata")
    ingest_cmd.add_argument("photo", type=Path)
    ingest_cmd.add_argument("--root", type=Path, default=None, help="study pages folder (default: ~/study-pages)")
    build_cmd = commands.add_parser("build", help="check a lesson folder and write its page.html")
    build_cmd.add_argument("folder", type=Path)
    build_cmd.add_argument("--root", type=Path, default=None, help="study pages folder (default: ~/study-pages)")
    args = parser.parse_args(argv)

    root = args.root or default_root()
    try:
        if args.command == "ingest":
            print(ingest(args.photo, root))
        else:
            print(build(args.folder, root))
    except (StudyError, lesson.LessonError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
