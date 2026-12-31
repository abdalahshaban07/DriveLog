/**
 * On-device receipt OCR via PaddleOCR.js (PP-OCRv6 tiny detector + PP-OCRv5
 * Arabic recognizer, which also reads English). No API keys.
 * Chunk split: the SDK stays off the fill-up route until a scan runs.
 *
 * Its models and engines are not in the app: core/reader-files.ts downloads them on the
 * first scan and keeps them. `numThreads: 1` because GitHub Pages cannot send COOP/COEP.
 * The detector is 1,792,000 bytes against 4,843,520 for PP-OCRv5_mobile_det and
 * scores higher on Paddle's own detection benchmark (80.6 vs 75.2 Hmean).
 */

import { readerFiles } from '../core/reader-files';
import { toLogicalOrder } from './rtl-order';

/** The plain engine. The default one also carries WebGPU, unused here, and is twice the size. */
const ORT_FILE = 'ort-wasm-simd-threaded';

type OcrLine = { text?: string };
type OcrEngine = {
  predict: (
    image: Blob,
    params?: {
      textDetLimitSideLen?: number;
      textDetLimitType?: 'min' | 'max';
      textDetMaxSideLimit?: number;
    },
  ) => Promise<Array<{ items?: OcrLine[] }>>;
  dispose: () => Promise<void> | void;
};

let enginePromise: Promise<OcrEngine> | null = null;

async function getEngine(): Promise<OcrEngine> {
  if (!enginePromise) {
    enginePromise = (async () => {
      const files = await readerFiles();
      const urls: string[] = [];
      const url = (name: string): string => {
        urls.push(URL.createObjectURL(files[name]!));
        return urls.at(-1)!;
      };
      // Read by opencv.js the moment it is imported (scripts/opencv-wasm.mjs).
      (globalThis as { opencvWasm?: string }).opencvWasm = url('opencv.wasm');
      const { PaddleOCR } = await import('@paddleocr/paddleocr-js');
      const engine = await PaddleOCR.create({
        textDetectionModelName: 'PP-OCRv6_tiny_det',
        textDetectionModelAsset: { url: url('PP-OCRv6_tiny_det_onnx_infer.tar') },
        textRecognitionModelName: 'arabic_PP-OCRv5_mobile_rec',
        textRecognitionModelAsset: { url: url('arabic_PP-OCRv5_mobile_rec_onnx_infer.tar') },
        ortOptions: {
          backend: 'wasm',
          // The SDK's type only knows a folder; it hands the value to ONNX Runtime, which takes both.
          wasmPaths: {
            mjs: new URL(`ocr/${ORT_FILE}.mjs`, document.baseURI).href,
            wasm: url(`${ORT_FILE}.wasm`),
          } as unknown as string,
          numThreads: 1,
          simd: true,
        },
      });
      urls.forEach((used) => URL.revokeObjectURL(used));
      return engine as OcrEngine;
    })().catch((err: unknown) => {
      enginePromise = null;
      // Named so the form can say "the reader did not load" instead of "bad receipt".
      const wrapped = new Error(err instanceof Error ? err.message : 'ocr engine unavailable');
      wrapped.name = 'OcrEngineUnavailable';
      throw wrapped;
    });
  }
  return enginePromise;
}

async function toBlob(image: Blob | string): Promise<Blob> {
  if (typeof image !== 'string') {
    return image;
  }
  const res = await fetch(image);
  if (!res.ok) {
    throw new Error('receipt image fetch failed');
  }
  return res.blob();
}

/** Read a receipt image. Lines joined with newlines for the existing parser. */
export async function ocrReceiptImage(image: Blob | string): Promise<string> {
  const engine = await getEngine();
  const [result] = await engine.predict(await toBlob(image), {
    textDetLimitSideLen: 960,
    textDetLimitType: 'max',
    textDetMaxSideLimit: 960,
  });
  return (
    (result?.items ?? [])
      // The model reads from the left edge, so Arabic lines arrive reversed.
      .map((item) => toLogicalOrder(item.text ?? '').trim())
      .filter((line) => line.length > 0)
      .join('\n')
  );
}
