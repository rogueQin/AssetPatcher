#!/usr/bin/env python3
"""生成扩展图标：深色背景上的休息圆环。"""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path


def write_png(path: Path, size: int, pixels: list[tuple[int, int, int, int]]) -> None:
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            raw.extend(pixels[y * size + x])

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def color_at(x: int, y: int, size: int) -> tuple[int, int, int, int]:
    cx = cy = (size - 1) / 2
    dx = x - cx
    dy = y - cy
    r = math.hypot(dx, dy) / (size / 2)
    bg = (11, 18, 32, 255)
    if r > 0.96:
        return (0, 0, 0, 0)
    ring_outer = 0.82
    ring_inner = 0.58
    if ring_inner <= r <= ring_outer:
        # 约 45/55 的弧表示工作段，其余为休息段
        angle = (math.atan2(dy, dx) + math.pi) / (2 * math.pi)
        if angle < 45 / 55:
            return (47, 158, 68, 255)
        return (240, 140, 0, 255)
    if r < 0.22:
        return (255, 212, 59, 255)
    return bg


def main() -> None:
    out_dir = Path(__file__).resolve().parents[1] / "icons"
    out_dir.mkdir(parents=True, exist_ok=True)
    for size in (16, 48, 128):
        pixels = [color_at(x, y, size) for y in range(size) for x in range(size)]
        write_png(out_dir / f"icon{size}.png", size, pixels)


if __name__ == "__main__":
    main()
