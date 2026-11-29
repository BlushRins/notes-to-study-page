"""Builds synthetic JPEG files for tests.

The files have real JPEG structure (segments, scans, stuffed bytes, restart
markers) and planted metadata: GPS in Exif and XMP, a comment, a Photoshop
block and an extra image after the end marker. The "image data" is filler,
so nothing private or real is ever committed.
"""
from __future__ import annotations

GPS_TEXT = b"GPSLatitude 48.8584 N"
COMMENT = b"taken at home, desk lamp on"


def segment(marker: int, payload: bytes) -> bytes:
    return b"\xff" + bytes((marker,)) + (len(payload) + 2).to_bytes(2, "big") + payload


def exif(orientation: int | None = 6, date: str | None = "2026:11:28 14:05:09", order: str = "II") -> bytes:
    """An APP1 Exif payload with IFD0, an Exif IFD and a GPS IFD."""
    endian = "little" if order == "II" else "big"

    def u16(value: int) -> bytes:
        return value.to_bytes(2, endian)

    def u32(value: int) -> bytes:
        return value.to_bytes(4, endian)

    def entry(tag: int, kind: int, count: int, value: bytes) -> bytes:
        return u16(tag) + u16(kind) + u32(count) + value.ljust(4, b"\x00")

    ifd0_entries = []
    if orientation is not None:
        ifd0_entries.append((0x0112, 3, 1, u16(orientation)))
    ifd0_entries.append((0x8769, 4, 1, None))  # Exif IFD pointer, filled below
    ifd0_entries.append((0x8825, 4, 1, None))  # GPS IFD pointer, filled below

    ifd0_at = 8
    ifd0_size = 2 + 12 * len(ifd0_entries) + 4
    exif_at = ifd0_at + ifd0_size
    date_bytes = (date.encode("ascii") + b"\x00") if date else b""
    exif_entries = [(0x9003, 2, len(date_bytes), None)] if date else []
    exif_size = 2 + 12 * len(exif_entries) + 4
    date_at = exif_at + exif_size
    gps_at = date_at + len(date_bytes)
    gps_text_at = gps_at + 2 + 12 + 4

    def pointer(tag: int) -> bytes:
        return u32({0x8769: exif_at, 0x8825: gps_at}[tag])

    ifd0 = u16(len(ifd0_entries)) + b"".join(
        entry(tag, kind, count, value if value is not None else pointer(tag)) for tag, kind, count, value in ifd0_entries
    ) + u32(0)
    exif_ifd = u16(len(exif_entries)) + b"".join(
        entry(tag, kind, count, u32(date_at)) for tag, kind, count, _ in exif_entries
    ) + u32(0)
    gps_ifd = u16(1) + entry(0x0002, 2, len(GPS_TEXT), u32(gps_text_at)) + u32(0)
    tiff = order.encode() + u16(42) + u32(ifd0_at) + ifd0 + exif_ifd + date_bytes + gps_ifd + GPS_TEXT
    return b"Exif\x00\x00" + tiff


def build(*, exif_payload: bytes | None = None, progressive: bool = False) -> tuple[bytes, bytes]:
    """Return (original JPEG bytes, the bytes a correct strip must produce)."""
    if exif_payload is None:
        exif_payload = exif()
    app0 = segment(0xE0, b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00")
    app1_exif = segment(0xE1, exif_payload)
    app1_xmp = segment(0xE1, b"http://ns.adobe.com/xap/1.0/\x00<x:xmpmeta>" + GPS_TEXT + b"</x:xmpmeta>")
    app2_icc = segment(0xE2, b"ICC_PROFILE\x00\x01\x01" + b"display-p3-profile-bytes")
    app2_mpf = segment(0xE2, b"MPF\x00" + b"multi-picture index")
    app13 = segment(0xED, b"Photoshop 3.0\x00" + GPS_TEXT)
    app14 = segment(0xEE, b"Adobe\x00\x64\x00\x00\x00\x00\x01")
    com = segment(0xFE, COMMENT)
    dqt = segment(0xDB, b"\x00" + bytes(range(64)))
    sof = segment(0xC2 if progressive else 0xC0, b"\x08\x00\x10\x00\x10\x01\x01\x11\x00")
    dht = segment(0xC4, b"\x00" + bytes(16) + b"\xff\xd9")  # table bytes that look like an end marker
    sos = segment(0xDA, b"\x01\x01\x00\x00\x3f\x00")
    scan1 = b"\x12\x34\xff\x00\x56\xff\xd0\x78\x9a"  # stuffed 0xFF and a restart marker
    scan2 = b"\xbc\xff\x00\xde"
    eoi = b"\xff\xd9"
    trailer = b"\xff\xd8" + segment(0xE1, b"Exif\x00\x00" + GPS_TEXT) + b"\xff\xd9"

    body = dqt + sof + dht + sos + scan1
    if progressive:
        body += dht + sos + scan2
    original = b"\xff\xd8" + app0 + app1_exif + app1_xmp + app2_icc + app2_mpf + app13 + app14 + com + body + eoi + trailer
    expected = b"\xff\xd8" + app0 + app2_icc + app14 + body + eoi
    return original, expected
