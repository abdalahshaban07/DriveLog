import type { SceneCopy } from './copy';

export type Pen = CanvasRenderingContext2D;

export function board(
  width: number,
  height: number,
  fill?: string,
): { canvas: HTMLCanvasElement; pen: Pen } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d')!;
  if (fill) {
    pen.fillStyle = fill;
    pen.fillRect(0, 0, width, height);
  }
  return { canvas, pen };
}

/** Writes text no wider than `room`, shrinking it when a language needs more space. */
export function write(pen: Pen, text: string, x: number, y: number, room: number): void {
  const wide = pen.measureText(text).width;
  if (wide <= room) {
    pen.fillText(text, x, y);
    return;
  }
  pen.save();
  pen.translate(x, y);
  pen.scale(room / wide, room / wide);
  pen.fillText(text, 0, 0);
  pen.restore();
}

/** A receipt row: the label on the reading side, the amount on the other. */
export function spread(
  pen: Pen,
  copy: SceneCopy,
  label: string,
  amount: string,
  x: number,
  y: number,
  width: number,
  font: string,
): void {
  pen.font = font;
  pen.direction = copy.rtl ? 'rtl' : 'ltr';
  const start = copy.rtl ? x + width : x;
  const end = copy.rtl ? x : x + width;
  const amountRoom = Math.min(width * 0.55, pen.measureText(amount).width);
  pen.textAlign = copy.rtl ? 'right' : 'left';
  write(pen, label, start, y, width - amountRoom - 30);
  pen.textAlign = copy.rtl ? 'left' : 'right';
  write(pen, amount, end, y, width * 0.55);
}
