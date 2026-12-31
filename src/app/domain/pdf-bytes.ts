/** From a report document to a PDF file. Only the worker loads this. */

type PdfMakeApi = {
  addVirtualFileSystem?: (vfs: unknown) => void;
  vfs?: unknown;
  fonts?: Record<string, unknown>;
  createPdf: (doc: unknown) => {
    getBlob: () => Promise<Blob>;
    getBuffer?: () => Promise<Uint8Array | ArrayBuffer>;
  };
};

let pdfApiPromise: Promise<PdfMakeApi> | null = null;

/**
 * The fonts a report prints with, in assets/fonts. Roboto is pdfmake-rtl's without the parts
 * a PDF does not use (scripts/pdf-fonts/small-roboto.py).
 *
 * Cairo from pdfmake's own files keeps the lam-alef ligature, and fontkit draws that
 * ligature in the wrong slot: السجلات prints as السجالت. These two files are the
 * same font with the lam-alef substitutions removed (scripts/pdf-fonts/README.md
 * has the exact steps), so fontkit emits alef + lam in visual order instead.
 */
const FONTS = {
  Roboto: { normal: 'roboto-pdf-regular.ttf', bold: 'roboto-pdf-bold.ttf' },
  Cairo: { normal: 'cairo-pdf-regular.ttf', bold: 'cairo-pdf-bold.ttf' },
} as const;

async function fontBase64(name: string): Promise<string> {
  const res = await fetch(`assets/fonts/${name}`);
  if (!res.ok) {
    throw new Error(`${name}: HTTP ${res.status}`);
  }
  let binary = '';
  for (const byte of new Uint8Array(await res.arrayBuffer())) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/** pdfmake and the fonts stay off every page until a PDF is actually built. */
function loadPdfMake(): Promise<PdfMakeApi> {
  if (!pdfApiPromise) {
    pdfApiPromise = (async () => {
      const names = Object.values(FONTS).flatMap((font) => [font.normal, font.bold]);
      const [{ pdfMake }, ...files] = await Promise.all([
        import('./pdf-engine'),
        ...names.map(fontBase64),
      ]);
      const pdf = pdfMake as PdfMakeApi;
      const vfs = Object.fromEntries(names.map((name, i) => [name, files[i]]));
      if (typeof pdf.addVirtualFileSystem === 'function') {
        pdf.addVirtualFileSystem(vfs);
      } else {
        pdf.vfs = vfs;
      }
      pdf.fonts = FONTS;
      return pdf;
    })().catch((err: unknown) => {
      pdfApiPromise = null;
      throw err;
    });
  }
  return pdfApiPromise;
}

/** Bytes for one report. Runs in the worker, so it must not touch the DOM. */
export async function pdfBytes(docDefinition: Record<string, unknown>): Promise<Uint8Array> {
  const pdf = await loadPdfMake();
  const doc = pdf.createPdf(docDefinition);
  if (typeof doc.getBlob === 'function') {
    return new Uint8Array(await (await doc.getBlob()).arrayBuffer());
  }
  const buffer = await doc.getBuffer!();
  return buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
}
