#!/usr/bin/env python3
"""Build the Cairo fonts used by the PDF export.

Why: pdfmake's Cairo ships the lam-alef ligature, and fontkit (pdfkit's shaper)
draws that ligature one slot to the left of where it belongs, so "السجلات"
prints as "السجالت". Dropping the lam-alef substitutions makes fontkit emit
alef-final + lam-final, which is the same shape drawn in the right order.

Run from the repo root (needs fonttools: pip install fonttools brotli):
    python3 scripts/pdf-fonts/patch-cairo.py

It reads Cairo out of pdfmake-rtl's VFS, removes the lam-alef ligatures from the
`rlig` lookup, and subsets to the scripts a report can contain.
"""
import base64
import json
import pathlib
import re
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
VFS = ROOT / "node_modules/pdfmake-rtl/build/vfs_fonts.js"
OUT = ROOT / "src/assets/fonts"

LIGATURES = {
    "uniFEFB", "uniFEF5", "uniFEF7", "uniFEF9",
    "uniFEFC", "uniFEF6", "uniFEF8", "uniFEFA",
}
UNICODES = (
    "U+0020-007E,U+00A0,U+00AB,U+00BB,U+060C,U+061B,U+061F,U+0621-063A,"
    "U+0640-0655,U+0660-0669,U+066A-066D,U+0670-06FF,U+200C-200F,"
    "U+2010-2015,U+2018-201D,U+2026,U+2030,U+20AC,U+FB50-FDFF,U+FE70-FEFF"
)


def vfs_font(name):
    text = VFS.read_text()
    match = re.search(r'"%s"\s*:\s*"([A-Za-z0-9+/=]+)"' % re.escape(name), text)
    if not match:
        raise SystemExit(f"{name} not found in {VFS}")
    return base64.b64decode(match.group(1))


def main():
    from fontTools.ttLib import TTFont  # noqa: PLC0415

    OUT.mkdir(parents=True, exist_ok=True)
    for src, dst in (("Cairo-Regular.ttf", "cairo-pdf-regular.ttf"),
                     ("Cairo-Bold.ttf", "cairo-pdf-bold.ttf")):
        with tempfile.TemporaryDirectory() as tmp:
            raw = pathlib.Path(tmp) / src
            raw.write_bytes(vfs_font(src))
            font = TTFont(raw)
            gsub = font["GSUB"].table
            removed = 0
            for lookup in gsub.LookupList.Lookup:
                if lookup.LookupType != 4:
                    continue
                for sub in lookup.SubTable:
                    for first in list(sub.ligatures):
                        keep = [l for l in sub.ligatures[first] if l.LigGlyph not in LIGATURES]
                        removed += len(sub.ligatures[first]) - len(keep)
                        if keep:
                            sub.ligatures[first] = keep
                        else:
                            del sub.ligatures[first]
            if removed != 8:
                raise SystemExit(f"{src}: expected 8 lam-alef ligatures, removed {removed}")
            patched = pathlib.Path(tmp) / ("patched-" + src)
            font.save(patched)
            subprocess.run(
                ["pyftsubset", str(patched), "--unicodes=" + UNICODES,
                 "--layout-features=*", "--glyph-names", "--no-hinting",
                 "--desubroutinize", f"--output-file={OUT / dst}"],
                check=True,
            )
        print(f"{dst}: {(OUT / dst).stat().st_size} bytes")


if __name__ == "__main__":
    main()
