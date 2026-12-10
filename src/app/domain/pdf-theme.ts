/**
 * Shared print chrome for every DriveLog PDF.
 * Night Receipt on paper: ink masthead, amber rule, metric tiles, rail cards.
 *
 * ponytail: never set doc-level `rtl: true`. pdfmake-rtl then runs Cairo's
 * digit substitution and reverses number groups (2026 → 6202). Arabic letters
 * are Cairo; digits and dates stay Roboto + direction ltr.
 * Upgrade path: a bidi engine that shapes logical Arabic without reversing digits.
 */

import type { PdfJob } from './pdf-job';

export const PDF = {
  ink: '#1c1a17',
  paper: '#f6f1e8',
  card: '#fffdf8',
  well: '#f3ece1',
  amber: '#e8a317',
  text: '#1a1814',
  muted: '#6b6358',
  faint: '#8a8175',
  hair: '#e4d8c8',
  white: '#ffffff',
  onInk: '#d9cfc2',
} as const;

const PAGE_W = 595.28;
const MARGIN_X = 32;
/** Space on each side of a month-table cell. Counted in the column budget. */
const CELL_PAD = 5;

export function contentWidth(): number {
  return PAGE_W - MARGIN_X * 2;
}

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
 * Cairo from pdfmake's own VFS keeps the lam-alef ligature, and fontkit draws that
 * ligature in the wrong slot: السجلات prints as السجالت. These two files are the
 * same font with the lam-alef substitutions removed (scripts/pdf-fonts/README.md
 * has the exact steps), so fontkit emits alef + lam in visual order instead.
 */
const SHAPED_FONTS = {
  normal: 'assets/fonts/cairo-pdf-regular.ttf',
  bold: 'assets/fonts/cairo-pdf-bold.ttf',
} as const;

async function fontBase64(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) {
      return null;
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    let binary = '';
    for (const byte of bytes) {
      binary += String.fromCharCode(byte);
    }
    return btoa(binary);
  } catch {
    return null;
  }
}

/**
 * Load the shaped Cairo into the VFS. Offline on a device that never exported
 * before, the fetch fails and we keep pdfmake's own Cairo: the ligature bug comes
 * back for that one export, but the export itself still works.
 */
async function cairoFonts(vfs: Record<string, string>): Promise<{ normal: string; bold: string }> {
  const [normal, bold] = await Promise.all([
    fontBase64(SHAPED_FONTS.normal),
    fontBase64(SHAPED_FONTS.bold),
  ]);
  if (normal && bold) {
    vfs['Cairo-Shaped-Regular.ttf'] = normal;
    vfs['Cairo-Shaped-Bold.ttf'] = bold;
    return { normal: 'Cairo-Shaped-Regular.ttf', bold: 'Cairo-Shaped-Bold.ttf' };
  }
  return { normal: 'Cairo-Regular.ttf', bold: 'Cairo-Bold.ttf' };
}

/** pdfmake + font VFS stay off every page chunk until a PDF is actually built. */
function loadPdfMake(): Promise<PdfMakeApi> {
  if (!pdfApiPromise) {
    pdfApiPromise = (async () => {
      const { pdfMake, pdfVfs } = await import('./pdf-engine');
      const pdf = pdfMake as unknown as PdfMakeApi;
      const vfs = pdfVfs as unknown as Record<string, string>;
      const cairo = await cairoFonts(vfs);
      if (typeof pdf.addVirtualFileSystem === 'function') {
        pdf.addVirtualFileSystem(vfs);
      } else {
        pdf.vfs = vfs;
      }
      pdf.fonts = {
        Roboto: {
          normal: 'Roboto-Regular.ttf',
          bold: 'Roboto-Medium.ttf',
          italics: 'Roboto-Italic.ttf',
          bolditalics: 'Roboto-MediumItalic.ttf',
        },
        Cairo: {
          normal: cairo.normal,
          bold: cairo.bold,
          italics: cairo.normal,
          bolditalics: cairo.bold,
        },
      };
      return pdf;
    })().catch((err: unknown) => {
      pdfApiPromise = null;
      throw err;
    });
  }
  return pdfApiPromise;
}

/** Bytes for one report. The worker runs this too, so it must not touch the DOM. */
export async function pdfBytes(docDefinition: Record<string, unknown>): Promise<Uint8Array> {
  const pdf = await loadPdfMake();
  const doc = pdf.createPdf(docDefinition);
  if (typeof doc.getBlob === 'function') {
    return new Uint8Array(await (await doc.getBlob()).arrayBuffer());
  }
  const buffer = await doc.getBuffer!();
  return buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
}

let jobId = 0;

/**
 * Building a report blocked the main thread for ~2.8 s at 4x CPU throttling, so
 * the page froze while the file was prepared. The work runs in a module worker
 * now; the main thread only wraps the finished bytes in a Blob.
 */
function workerBytes(job: PdfJob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./pdf-worker', import.meta.url), { type: 'module' });
    const id = ++jobId;
    const finish = (): void => {
      worker.terminate();
    };
    worker.onmessage = (event: MessageEvent<{ id: number; bytes?: Uint8Array; error?: string }>) => {
      if (event.data.id !== id) {
        return;
      }
      finish();
      if (event.data.bytes) {
        resolve(event.data.bytes);
      } else {
        reject(new Error(event.data.error ?? 'pdf worker failed'));
      }
    };
    worker.onerror = (event: ErrorEvent) => {
      finish();
      reject(new Error(event.message || 'pdf worker failed'));
    };
    worker.postMessage({ id, job });
  });
}

/**
 * Render a report off the main thread. Falls back to building it here when the
 * worker cannot start (old browser, blocked script); the file is the same.
 */
export async function pdfJobBlob(job: PdfJob): Promise<Blob> {
  let bytes: Uint8Array;
  try {
    bytes = await workerBytes(job);
  } catch {
    const { pdfJobBytes } = await import('./pdf-job');
    bytes = await pdfJobBytes(job);
  }
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

export async function pdfBlob(docDefinition: Record<string, unknown>): Promise<Blob> {
  return new Blob([(await pdfBytes(docDefinition)) as BlobPart], { type: 'application/pdf' });
}

export type PdfSpan = {
  text: string;
  font: 'Roboto' | 'Cairo';
  direction: 'ltr' | 'rtl';
  bold?: boolean;
  color?: string;
  fontSize?: number;
  characterSpacing?: number;
};

type SpanStyle = {
  bold?: boolean;
  color?: string;
  fontSize?: number;
  characterSpacing?: number;
};

const PDF_TOKEN =
  /([+-]?\d{4}-\d{2}-\d{2}|[+-]?\d{1,2}\/\d{1,2}\/\d{4}|[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?%?|[+-]?\d+(?:\.\d+)?%?)/g;

const BIDI_MARKS = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/g;

/** ar-EG dates arrive as ٥‏/١٠‏/٢٠٢٦. Cairo + pdfmake then reverse the groups. */
function westernDigits(text: string): string {
  return text
    .replace(BIDI_MARKS, '')
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/\u066B/g, '.')
    .replace(/\u066C/g, ',')
    .replace(/\u066A/g, '%');
}

function shownToken(raw: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return pdfDate(raw);
  }
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  if (!dmy) {
    return raw;
  }
  const day = dmy[1] ?? '';
  const month = dmy[2] ?? '';
  const year = dmy[3] ?? '';
  return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
}

export function pdfNum(n: number, fractionDigits = 0): string {
  return n.toLocaleString('en-GB', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
    useGrouping: true,
  });
}

export function pdfDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return iso;
  }
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function hasArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

function styledSpan(
  text: string,
  font: 'Roboto' | 'Cairo',
  direction: 'ltr' | 'rtl',
  extra?: SpanStyle,
): PdfSpan {
  const span: PdfSpan = { text, font, direction };
  if (extra?.bold === true) {
    span.bold = true;
  }
  if (extra?.color) {
    span.color = extra.color;
  }
  if (extra?.fontSize != null) {
    span.fontSize = extra.fontSize;
  }
  if (extra?.characterSpacing != null) {
    span.characterSpacing = extra.characterSpacing;
  }
  return span;
}

/** Latin letters must leave the Arabic run or pdfmake reorders them (حساس O2 → Oحساس). */
function pushPlain(text: string, extra: SpanStyle | undefined, out: PdfSpan[]): void {
  for (const bit of text.split(/([A-Za-z]+)/)) {
    if (bit) {
      out.push(textSpan(bit, extra));
    }
  }
}

/**
 * Arabic needs Cairo in both reports: Roboto has no Arabic glyphs and prints
 * empty boxes (tofu) for a car name or note inside the English export.
 */
function textSpan(text: string, extra?: SpanStyle): PdfSpan {
  const arabic = hasArabic(text);
  return styledSpan(text, arabic ? 'Cairo' : 'Roboto', arabic ? 'rtl' : 'ltr', extra);
}

function sameRun(a: PdfSpan, b: PdfSpan): boolean {
  return (
    a.font === b.font &&
    a.direction === b.direction &&
    a.bold === b.bold &&
    a.color === b.color &&
    a.fontSize === b.fontSize &&
    a.characterSpacing === b.characterSpacing
  );
}

/**
 * Adjacent LTR pieces (a date, a dash, another date) must stay one run.
 * Separate runs inside an RTL line get reordered (01/01 then 05/10 swaps).
 */
function mergeRuns(spans: PdfSpan[]): PdfSpan[] {
  const out: PdfSpan[] = [];
  for (const span of spans) {
    const prev = out[out.length - 1];
    if (prev && sameRun(prev, span)) {
      prev.text += span.text;
      continue;
    }
    out.push({ ...span });
  }
  return out;
}

/** Split a mixed line so digits never share a Cairo run with Arabic letters. */
export function lineSpans(text: string, rtl: boolean, extra?: SpanStyle): PdfSpan[] {
  const source = westernDigits(text);
  const out: PdfSpan[] = [];
  const token = new RegExp(PDF_TOKEN.source, 'g');
  let last = 0;
  for (const match of source.matchAll(token)) {
    const index = match.index ?? 0;
    if (index > last) {
      pushPlain(source.slice(last, index), extra, out);
    }
    const raw = match[1] ?? '';
    out.push(styledSpan(shownToken(raw), 'Roboto', 'ltr', extra));
    last = index + raw.length;
  }
  if (last < source.length) {
    pushPlain(source.slice(last), extra, out);
  }
  if (!out.length) {
    out.push(textSpan(source, extra));
  }
  return mergeRuns(out);
}

/**
 * One inline array per line: pdfmake-rtl runs its bidi pass over the inlines and
 * fontkit shapes each run whole, so Arabic stays joined and wraps. Splitting the
 * line into columns (the previous approach) cut shaping at every number and lost
 * the line wrap; a single plain string glued numbers to the next word (50قرش).
 */
function flowText(
  text: string,
  rtl: boolean,
  extra?: SpanStyle & { margin?: number[] },
): Record<string, unknown> {
  return { text: lineSpans(text, rtl, extra), alignment: alignOf(rtl), margin: extra?.margin };
}

function alignOf(rtl: boolean): 'right' | 'left' {
  return rtl ? 'right' : 'left';
}

export function richLine(
  text: string,
  rtl: boolean,
  extra?: SpanStyle & { margin?: number[] },
): Record<string, unknown> {
  return flowText(text, rtl, extra);
}

export type PdfMetric = { label: string; value: string };

export function reportShell(
  content: Record<string, unknown>[],
  rtl: boolean,
): Record<string, unknown> {
  const align = alignOf(rtl);
  return {
    pageSize: 'A4',
    pageOrientation: 'portrait',
    pageMargins: [MARGIN_X, 28, MARGIN_X, 44],
    background: (_page: number, pageSize: { width: number; height: number }) => ({
      canvas: [
        {
          type: 'rect',
          x: 0,
          y: 0,
          w: pageSize.width,
          h: pageSize.height,
          color: PDF.paper,
        },
      ],
    }),
    defaultStyle: {
      font: 'Roboto',
      fontSize: 10,
      color: PDF.text,
      alignment: align,
    },
    content,
    footer: (currentPage: number, pageCount: number) => ({
      margin: [MARGIN_X, 8, MARGIN_X, 0],
      columns: [
        {
          width: '*',
          text: 'DriveLog',
          font: 'Roboto',
          fontSize: 8,
          color: PDF.faint,
          alignment: 'left',
        },
        {
          width: 'auto',
          text: `${currentPage}  /  ${pageCount}`,
          font: 'Roboto',
          fontSize: 8,
          color: PDF.faint,
          alignment: 'right',
        },
      ],
    }),
  };
}

export function masthead(
  title: string,
  meta: string[],
  rtl: boolean,
  kicker?: string,
): Record<string, unknown>[] {
  const align = alignOf(rtl);
  const lines: Record<string, unknown>[] = [
    {
      text: 'DRIVELOG',
      font: 'Roboto',
      fontSize: 8,
      bold: true,
      characterSpacing: 2.6,
      color: PDF.amber,
      alignment: align,
    },
  ];
  if (kicker) {
    lines.push(flowText(kicker, rtl, { fontSize: 9, color: PDF.onInk, margin: [0, 8, 0, 0] }));
  }
  lines.push(
    flowText(title, rtl, {
      fontSize: 22,
      bold: true,
      color: PDF.white,
      margin: [0, kicker ? 2 : 8, 0, 0],
    }),
  );
  for (const line of meta) {
    if (!line) {
      continue;
    }
    lines.push(flowText(line, rtl, { fontSize: 9, color: PDF.onInk, margin: [0, 3, 0, 0] }));
  }
  return [
    {
      table: {
        widths: ['*'],
        body: [
          [
            {
              stack: lines,
              fillColor: PDF.ink,
              margin: [16, 16, 16, 14],
            },
          ],
        ],
      },
      layout: 'noBorders',
    },
    {
      canvas: [{ type: 'rect', x: 0, y: 0, w: contentWidth(), h: 3, color: PDF.amber }],
      margin: [0, 0, 0, 14],
    },
  ];
}

function metricStrip(items: PdfMetric[], rtl: boolean): Record<string, unknown> {
  const cells = items.map((item) => ({
    stack: [
      flowText(item.label, rtl, { fontSize: 8, color: PDF.muted }),
      flowText(item.value, rtl, {
        fontSize: 14,
        bold: true,
        color: PDF.text,
        margin: [0, 3, 0, 0],
      }),
    ],
    fillColor: PDF.card,
    margin: [8, 8, 8, 8],
  }));
  const ordered = rtl ? [...cells].reverse() : cells;
  return {
    table: {
      widths: ordered.map(() => '*'),
      body: [ordered],
    },
    layout: {
      hLineWidth: (i: number, node: { table: { body: unknown[] } }) =>
        i === node.table.body.length ? 2 : 0,
      hLineColor: () => PDF.amber,
      vLineWidth: (i: number) => (i === 0 || i === ordered.length ? 0 : 6),
      vLineColor: () => PDF.paper,
      paddingLeft: () => 0,
      paddingRight: () => 0,
      paddingTop: () => 0,
      paddingBottom: () => 0,
    },
    margin: [0, 0, 0, 6],
  };
}

/** Metric tiles, wrapped so a row never holds more than `perRow` figures. */
export function metricBand(
  items: PdfMetric[],
  rtl: boolean,
  perRow = 3,
): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (let i = 0; i < items.length; i += perRow) {
    out.push(metricStrip(items.slice(i, i + perRow), rtl));
  }
  return out;
}

export function sectionLabel(text: string, rtl: boolean): Record<string, unknown> {
  const mark = {
    width: 8,
    canvas: [{ type: 'rect', x: 0, y: 3, w: 3, h: 12, color: PDF.amber }],
  };
  const label = {
    width: '*',
    ...flowText(text, rtl, { fontSize: 12, bold: true, color: PDF.text }),
  };
  return {
    columns: rtl ? [label, mark] : [mark, label],
    columnGap: 4,
    margin: [0, 12, 0, 8],
  };
}

export type PdfFact = { label: string; value: string };

function factCell(fact: PdfFact, rtl: boolean): Record<string, unknown> {
  return {
    stack: [
      flowText(fact.label, rtl, { fontSize: 8, color: PDF.muted }),
      flowText(fact.value, rtl, {
        fontSize: 10,
        bold: true,
        color: PDF.text,
        margin: [0, 2, 0, 0],
      }),
    ],
    fillColor: PDF.well,
    margin: [8, 6, 8, 6],
  };
}

export function factGrid(facts: PdfFact[], rtl: boolean): Record<string, unknown> | null {
  if (!facts.length) {
    return null;
  }
  const blank = { text: '', fillColor: PDF.card };
  const body: Record<string, unknown>[][] = [];
  const wide = (fact: PdfFact): Record<string, unknown>[] => {
    const cell = factCell(fact, rtl);
    cell['colSpan'] = 2;
    return [cell, { text: '' }];
  };
  let i = 0;
  while (i < facts.length) {
    const fact = facts[i]!;
    if (fact.value.length > 24) {
      body.push(wide(fact));
      i += 1;
      continue;
    }
    const next = facts[i + 1];
    if (next && next.value.length > 24) {
      body.push(rtl ? [blank, factCell(fact, rtl)] : [factCell(fact, rtl), blank]);
      i += 1;
      continue;
    }
    const left = factCell(fact, rtl);
    const right = next ? factCell(next, rtl) : blank;
    body.push(rtl ? [right, left] : [left, right]);
    i += next ? 2 : 1;
  }
  return {
    table: { widths: ['*', '*'], body },
    layout: {
      hLineWidth: (i: number, node: { table: { body: unknown[] } }) =>
        i === 0 || i === node.table.body.length ? 0 : 4,
      vLineWidth: (i: number) => (i === 1 ? 4 : 0),
      hLineColor: () => PDF.card,
      vLineColor: () => PDF.card,
      paddingLeft: () => 0,
      paddingRight: () => 0,
      paddingTop: () => 0,
      paddingBottom: () => 0,
    },
    margin: [0, 8, 0, 0],
  };
}

export function ledgerCard(opts: {
  rtl: boolean;
  kicker: string;
  title: string;
  amount: string;
  amountColor?: string;
  subtitle?: string;
  facts?: PdfFact[];
  note?: { label?: string; text: string };
}): Record<string, unknown> {
  const kicker = {
    width: '*',
    ...flowText(opts.kicker, opts.rtl, { fontSize: 9, color: PDF.muted }),
  };
  const amount = {
    width: 'auto',
    ...flowText(opts.amount, opts.rtl, {
      fontSize: 13,
      bold: true,
      color: opts.amountColor ?? PDF.text,
    }),
  };
  const stack: Record<string, unknown>[] = [
    { columns: opts.rtl ? [amount, kicker] : [kicker, amount], columnGap: 8 },
    flowText(opts.title, opts.rtl, {
      fontSize: 13,
      bold: true,
      color: PDF.text,
      margin: [0, 3, 0, 0],
    }),
  ];
  if (opts.subtitle) {
    stack.push(
      flowText(opts.subtitle, opts.rtl, { fontSize: 9, color: PDF.muted, margin: [0, 2, 0, 0] }),
    );
  }
  const grid = opts.facts?.length ? factGrid(opts.facts, opts.rtl) : null;
  if (grid) {
    stack.push(grid);
  }
  if (opts.note?.text) {
    if (opts.note.label) {
      stack.push(
        flowText(opts.note.label, opts.rtl, {
          fontSize: 8,
          color: PDF.muted,
          margin: [0, 8, 0, 2],
        }),
      );
    }
    stack.push(
      flowText(opts.note.text, opts.rtl, {
        fontSize: 10,
        color: PDF.text,
        margin: [0, opts.note.label ? 0 : 6, 0, 0],
      }),
    );
  }

  const rail = { text: '', fillColor: PDF.amber };
  const body = { stack, fillColor: PDF.card, margin: [12, 10, 12, 10] };
  return {
    unbreakable: true,
    table: {
      widths: opts.rtl ? ['*', 4] : [4, '*'],
      body: [opts.rtl ? [body, rail] : [rail, body]],
    },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingLeft: () => 0,
      paddingRight: () => 0,
      paddingTop: () => 0,
      paddingBottom: () => 0,
    },
    margin: [0, 0, 0, 8],
  };
}

export type MonthFooter = {
  itemsLabel: string;
  count: string;
  costLabel: string;
  cost: string;
  /** Cost column in reading order, before an RTL table is flipped. */
  costIndex: number;
};

function fitWidths(ratios: number[], costIndex: number, columns: number): number[] {
  // pdfmake adds cell padding outside these widths. Leave that room, or the
  // RTL table slides onto the page edge and Arabic sits on the trim.
  const total = contentWidth() - columns * CELL_PAD * 2;
  const widths = ratios.map((ratio) => Math.floor(total * ratio));
  const used = widths.reduce((sum, width) => sum + width, 0);
  const cost = widths[costIndex] ?? 0;
  widths[costIndex] = cost + (total - used);
  return widths;
}

function paintCell(
  text: string,
  rtl: boolean,
  fill: string,
  header: boolean,
): Record<string, unknown> {
  const size = header ? 6.5 : 7;
  const arabic = hasArabic(text);
  const digits = /\d/.test(text);
  const color = text === '—' ? PDF.muted : header ? PDF.ink : PDF.text;
  return {
    text: lineSpans(text, rtl, { fontSize: size, bold: header, color }),
    fillColor: fill,
    alignment: alignOf(rtl),
    noWrap: !header && !arabic && (digits || text === '—'),
    margin: [0, 1, 0, 1],
  };
}

function footerStat(
  label: string,
  value: string,
  rtl: boolean,
  fill: string,
): Record<string, unknown> {
  const align = alignOf(rtl);
  const arabic = hasArabic(label);
  return {
    stack: [
      {
        text: label,
        font: arabic ? 'Cairo' : 'Roboto',
        fontSize: 6.5,
        color: PDF.muted,
        alignment: align,
      },
      {
        text: value,
        font: 'Roboto',
        fontSize: 10,
        bold: true,
        color: PDF.text,
        alignment: align,
        noWrap: true,
        margin: [0, 1, 0, 0],
      },
    ],
    fillColor: fill,
  };
}

function spanCells(cell: Record<string, unknown>, count: number): Record<string, unknown>[] {
  if (count <= 0) {
    return [];
  }
  if (count === 1) {
    return [cell];
  }
  const fill = cell['fillColor'];
  const blanks = Array.from({ length: count - 1 }, () => ({ text: '', fillColor: fill }));
  return [{ ...cell, colSpan: count }, ...blanks];
}

function monthFooterRow(
  columnCount: number,
  footer: MonthFooter,
  rtl: boolean,
): Record<string, unknown>[] {
  const items = footerStat(footer.itemsLabel, footer.count, rtl, PDF.card);
  const cost = footerStat(footer.costLabel, footer.cost, rtl, PDF.well);
  const empty = { text: '', fillColor: PDF.card };
  const before = footer.costIndex;
  const after = columnCount - footer.costIndex - 1;
  // Logical order. pdfmake-rtl flips an `rtl` table once, colSpan groups included.
  return [...spanCells(items, before), cost, ...spanCells(empty, after)];
}

/**
 * The month band is the table's first header row, not a separate bar: a month
 * that runs onto a second page then keeps its title, the way the column header
 * does. As a standalone node it vanished on every continuation page.
 */
function monthBandRow(
  month: string,
  year: string,
  rtl: boolean,
  columnCount: number,
): Record<string, unknown>[] {
  const name = {
    width: 'auto',
    text: [
      {
        text: month,
        font: hasArabic(month) ? 'Cairo' : 'Roboto',
        fontSize: 10,
        bold: true,
        color: PDF.white,
      },
    ],
    noWrap: true,
  };
  const y = {
    width: 'auto',
    text: [{ text: year, font: 'Roboto', fontSize: 10, bold: true, color: PDF.amber }],
    noWrap: true,
  };
  const cols = rtl
    ? [{ width: '*', text: '' }, y, { width: 6, text: '' }, name]
    : [name, { width: 6, text: '' }, y];
  const band = {
    columns: cols,
    columnGap: 0,
    fillColor: PDF.ink,
    margin: [0, 2, 0, 1],
  };
  return spanCells(band, columnCount);
}

/** One month: ink title, then a table whose last row closes the cost column. */
export function monthSection(opts: {
  rtl: boolean;
  month: string;
  year: string;
  headers: string[];
  ratios: number[];
  rows: string[][];
  footer: MonthFooter;
}): Record<string, unknown>[] {
  const count = opts.headers.length;
  const headerFill = PDF.well;
  const header = opts.headers.map((label) => paintCell(label, opts.rtl, headerFill, true));
  const body = opts.rows.map((row, index) => {
    const fill = index % 2 === 0 ? PDF.card : '#fbf7f1';
    return row.map((value) => paintCell(value || '—', opts.rtl, fill, false));
  });
  const footer = monthFooterRow(count, opts.footer, opts.rtl);
  const band = monthBandRow(opts.month, opts.year, opts.rtl, count);
  const table: Record<string, unknown> = {
    headerRows: 2,
    widths: fitWidths(opts.ratios, opts.footer.costIndex, count),
    dontBreakRows: true,
    body: [band, header, ...body, footer],
  };
  // One flip inside pdfmake, including colSpan. A hand-flipped body gets
  // flipped again when enough cells are Arabic, and months disagree.
  if (opts.rtl) {
    table['rtl'] = true;
  }
  return [
    {
      table,
      layout: {
        // Row 0 is the month band, row 1 the column header: no rule above them,
        // an amber rule under the header and above the totals row.
        hLineWidth: (i: number, node: { table: { body: unknown[] } }) => {
          if (i === 0 || i === 1 || i === node.table.body.length) {
            return 0;
          }
          if (i === 2 || i === node.table.body.length - 1) {
            return 1.25;
          }
          return 0.4;
        },
        hLineColor: (i: number, node: { table: { body: unknown[] } }) =>
          i === 2 || i === node.table.body.length - 1 ? PDF.amber : PDF.hair,
        vLineWidth: () => 0,
        paddingLeft: () => CELL_PAD,
        paddingRight: () => CELL_PAD,
        paddingTop: () => 2,
        paddingBottom: () => 2,
      },
      margin: [0, 8, 0, 2],
    },
  ];
}
