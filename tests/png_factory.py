"""Builds synthetic PNG files for tests.

The files have real PNG structure (signature, chunks, checksums) and planted
metadata: GPS in a text chunk, in XMP and in Exif, a timestamp, an animation
chunk and bytes after the end chunk. The picture is a 2x2 gray square, so
nothing private or real is ever committed.
"""
from __future__ import annotations

import zlib

from jpeg_factory import GPS_TEXT, exif

SIGNATURE = b"\x89PNG\r\n\x1a\n"


def chunk(kind: bytes, payload: bytes) -> bytes:
    return len(payload).to_bytes(4, "big") + kind + payload + zlib.crc32(kind + payload).to_bytes(4, "big")


def build(*, exif_payload: bytes | None = None) -> tuple[bytes, bytes]:
    """Return (original PNG bytes, the bytes a correct strip must produce).

    exif_payload is an Exif block as jpeg_factory.exif() makes it; the PNG
    stores it without the "Exif" prefix, the way the PNG spec says to.
    """
    if exif_payload is None:
        exif_payload = exif()
    ihdr = chunk(b"IHDR", (2).to_bytes(4, "big") * 2 + bytes((8, 0, 0, 0, 0)))  # 2x2, 8-bit gray
    iccp = chunk(b"iCCP", b"Display P3\x00\x00" + zlib.compress(b"display-p3-profile-bytes"))
    phys = chunk(b"pHYs", (2835).to_bytes(4, "big") * 2 + b"\x01")
    text = chunk(b"tEXt", b"Comment\x00" + GPS_TEXT)
    xmp = chunk(b"iTXt", b"XML:com.adobe.xmp\x00\x00\x00\x00\x00<x:xmpmeta>" + GPS_TEXT + b"</x:xmpmeta>")
    exif_chunk = chunk(b"eXIf", exif_payload.removeprefix(b"Exif\x00\x00"))
    time = chunk(b"tIME", bytes((0x07, 0xEA, 11, 28, 14, 5, 9)))
    actl = chunk(b"acTL", (1).to_bytes(4, "big") + (0).to_bytes(4, "big"))
    pixels = zlib.compress(b"\x00\x80\x80" * 2)  # two rows: filter byte, two gray pixels
    idat1 = chunk(b"IDAT", pixels[:5])
    idat2 = chunk(b"IDAT", pixels[5:])
    iend = chunk(b"IEND", b"")
    trailer = chunk(b"tEXt", b"Location\x00" + GPS_TEXT)

    original = SIGNATURE + ihdr + iccp + text + exif_chunk + phys + actl + time + idat1 + idat2 + xmp + iend + trailer
    expected = SIGNATURE + ihdr + iccp + phys + idat1 + idat2 + iend
    return original, expected
