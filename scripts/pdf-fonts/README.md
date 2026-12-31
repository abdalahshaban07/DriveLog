# PDF fonts

`src/assets/fonts/cairo-pdf-{regular,bold}.ttf` are Cairo with the lam-alef
ligatures removed, subset to Arabic + Latin + digits. The app fetches them the
first time a PDF is built (`pdf-theme.ts`, `cairoFonts`).

Without the patch fontkit (pdfkit's shaper) puts the lam-alef ligature one slot
off, so `السجلات` prints as `السجالت` and `ولا` as `وال`.

Regenerate after a pdfmake-rtl upgrade:

```sh
pip install fonttools brotli
python3 scripts/pdf-fonts/patch-cairo.py
python3 scripts/pdf-fonts/small-roboto.py
```

`roboto-pdf-{regular,bold}.ttf` are Roboto Regular and Medium without screen hints and
Vietnamese, less than half the size.

`pdf-font.spec.ts` renders `لا` through the shipped file and fails if the
ligature comes back.
