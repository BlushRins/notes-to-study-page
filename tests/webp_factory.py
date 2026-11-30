"""Builds synthetic WebP files for tests.

The files have real WebP structure (a RIFF header, chunks padded to an even
length, the VP8X header with its flags) and planted metadata: GPS in Exif,
in XMP and in an unknown chunk, and bytes after the stated end. The "image
data" is filler, so nothing private or real is ever committed.
"""
from __future__ import annotations

from jpeg_factory import GPS_TEXT, exif

ICC, EXIF, XMP = 0x20, 0x08, 0x04  # VP8X flags


def chunk(kind: bytes, payload: bytes) -> bytes:
    return kind + len(payload).to_bytes(4, "little") + payload + (b"\x00" if len(payload) % 2 else b"")


def riff(body: bytes) -> bytes:
    return b"RIFF" + (len(body) + 4).to_bytes(4, "little") + b"WEBP" + body


def vp8x(flags: int) -> bytes:
    return chunk(b"VP8X", bytes((flags, 0, 0, 0)) + (1).to_bytes(3, "little") * 2)  # a 2x2 canvas


IMAGE = chunk(b"VP8L", b"\x2f\x01\x40\x00\x00\x07\x10\x11\x00")  # odd length, so it carries a pad byte


def build(*, exif_payload: bytes | None = None) -> tuple[bytes, bytes]:
    """Return (original WebP bytes, the bytes a correct strip must produce).

    exif_payload is an Exif block as jpeg_factory.exif() makes it; the WebP
    stores it without the "Exif" prefix, the way the WebP spec says to.
    """
    if exif_payload is None:
        exif_payload = exif()
    iccp = chunk(b"ICCP", b"display-p3-profile-bytes")
    exif_chunk = chunk(b"EXIF", exif_payload.removeprefix(b"Exif\x00\x00"))
    xmp = chunk(b"XMP ", b"<x:xmpmeta>" + GPS_TEXT + b"</x:xmpmeta>")
    unknown = chunk(b"ZZZZ", GPS_TEXT)
    trailer = b"after the end " + GPS_TEXT

    original = riff(vp8x(ICC | EXIF | XMP) + iccp + IMAGE + exif_chunk + xmp + unknown) + trailer
    expected = riff(vp8x(ICC) + iccp + IMAGE)
    return original, expected
