import { readFileSync } from 'node:fs';
import * as fontkit from 'fontkit';
import { describe, expect, it } from 'vitest';

/**
 * The PDF export shapes Arabic with fontkit, and fontkit draws Cairo's lam-alef
 * ligature in the wrong slot: "السجلات" comes out "السجالت". The shipped font is
 * patched (scripts/pdf-fonts/README.md); this test fails if the plain one returns.
 */
function glyphs(text: string): number {
  const font = fontkit.create(readFileSync('src/assets/fonts/cairo-pdf-regular.ttf'));
  return font.layout(text).glyphs.length;
}

describe('shipped Cairo for the PDF export', () => {
  it('shapes lam-alef as two glyphs, not one ligature', () => {
    expect(glyphs('لا')).toBe(2);
    expect(glyphs('ولا')).toBe(3);
  });

  it('keeps every letter of the words that printed wrong', () => {
    expect(glyphs('السجلات')).toBe(7);
    expect(glyphs('ملاحظات')).toBe(7);
  });
});
