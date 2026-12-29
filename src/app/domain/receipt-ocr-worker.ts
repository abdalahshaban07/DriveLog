/**
 * On-device receipt OCR via PaddleOCR.js (PP-OCRv6 tiny detector + PP-OCRv5
 * Arabic recognizer, which also reads English). No API keys.
 * Chunk split: the SDK stays off the fill-up route until a scan runs.
 *
 * ponytail: WASM is loaded from the jsDelivr build of onnxruntime-web, and the
 * Arabic rec model from Paddle's official tar. First scan needs network.
 * Upgrade path: vendor `ort-wasm-simd-threaded.wasm` + the rec tar if those
 * hosts are blocked. The phone app has all of them inside (scripts/ocr-models.mjs),
 * so it reads receipts offline from the first scan. `numThreads: 1` because GitHub Pages cannot send COOP/COEP.
 * The detector is 1,792,000 bytes against 4,843,520 for PP-OCRv5_mobile_det and
 * scores higher on Paddle's own detection benchmark (80.6 vs 75.2 Hmean).
 */

import { isNative } from '../core/platform';
import { toLogicalOrder } from './rtl-order';

const ORT_VERSION = '1.30.0';
const ORT_CDN = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
/** The plain engine. The default one also carries WebGPU, unused here, and is twice the size. */
const ORT_FILE = 'ort-wasm-simd-threaded';
const ARABIC_REC_URL =
  'https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/arabic_PP-OCRv5_mobile_rec_onnx_infer.tar';

/** Where each part of the reader comes from. */
export function ocrFiles(native = isNative()) {
  if (!native) {
    return {
      wasmPaths: { mjs: `${ORT_CDN}${ORT_FILE}.mjs`, wasm: `${ORT_CDN}${ORT_FILE}.wasm` },
      detection: undefined,
      recognition: { url: ARABIC_REC_URL },
    };
  }
  const file = (name: string) => new URL(`ocr/${name}`, document.baseURI).href;
  return {
    wasmPaths: { mjs: file(`${ORT_FILE}.mjs`), wasm: file(`${ORT_FILE}.wasm`) },
    detection: { url: file('PP-OCRv6_tiny_det_onnx_infer.tar') },
    recognition: { url: file('arabic_PP-OCRv5_mobile_rec_onnx_infer.tar') },
  };
}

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
      const { PaddleOCR } = await import('@paddleocr/paddleocr-js');
      const files = ocrFiles();
      const engine = await PaddleOCR.create({
        textDetectionModelName: 'PP-OCRv6_tiny_det',
        textRecognitionModelName: 'arabic_PP-OCRv5_mobile_rec',
        textRecognitionModelAsset: files.recognition,
        ...(files.detection ? { textDetectionModelAsset: files.detection } : {}),
        ortOptions: {
          backend: 'wasm',
          // The SDK's type only knows a folder; it hands the value to ONNX Runtime, which takes both.
          wasmPaths: files.wasmPaths as unknown as string,
          numThreads: 1,
          simd: true,
        },
      });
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
