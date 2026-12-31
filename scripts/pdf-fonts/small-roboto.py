#!/usr/bin/env python3
"""Build the Roboto fonts used by the PDF export.

The files in pdfmake-rtl carry screen hints, which a PDF never uses, and Vietnamese. Without
them each is less than half the size. Latin, Greek and Cyrillic stay, because people type
names and notes in them.

Run from the repo root (needs fonttools: pip install fonttools):
    python3 scripts/pdf-fonts/small-roboto.py
"""
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / "node_modules/pdfmake-rtl/fonts/Roboto"
OUT = ROOT / "src/assets/fonts"
UNICODES = (
    "U+0020-007E,U+00A0-017F,U+018F,U+0192,U+02C6-02DD,U+0300-0304,U+0306-030C,U+0327,"
    "U+0328,U+0370-03FF,U+0400-045F,U+0490-0491,U+1E9E,U+2000-209F,U+20A0-20BF,U+2116,"
    "U+2122,U+2150-215F,U+2190-2195,U+2212,U+2215,U+2248,U+2260,U+2264,U+2265,U+FFFD"
)

for src, dst in (("Roboto-Regular.ttf", "roboto-pdf-regular.ttf"),
                 ("Roboto-Medium.ttf", "roboto-pdf-bold.ttf")):
    subprocess.run(
        [sys.executable, "-m", "fontTools.subset", str(SRC / src), "--unicodes=" + UNICODES,
         "--no-hinting", "--layout-features=kern,liga,mark,mkmk,ccmp,locl",
         f"--output-file={OUT / dst}"],
        check=True,
    )
    print(f"{dst}: {(OUT / dst).stat().st_size} bytes")
