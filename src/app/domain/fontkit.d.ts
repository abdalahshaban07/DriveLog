/**
 * fontkit (pdfkit's shaper) ships no types for its browser entry. Only
 * pdf-font.spec.ts uses it, to prove the shipped Cairo still has no lam-alef
 * ligature.
 */
declare module 'fontkit' {
  export function create(buffer: Uint8Array): {
    layout(text: string): { glyphs: { id: number }[] };
  };
}
