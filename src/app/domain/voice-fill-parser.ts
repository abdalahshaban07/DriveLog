/** Parse a spoken fill-up ("40 liters, 500 km, petrol 95, 500 pounds") into form fields. */

import { normalizeAdvisorText } from './advisor-intent';
import type { FuelGrade } from './models';
import { westernDigits } from './receipt-ocr';

export type VoiceFill = {
  liters?: number;
  distanceKm?: number;
  fuelGrade?: FuelGrade;
  /** What he paid, so the saved cost is the pump's total and not a board price. */
  cost?: number;
  /** Odometer reading ("العداد ٥٢٣٠٠"); the form turns it into this fill's distance. */
  odometerKm?: number;
};

const LITER = String.raw`liters?|litres?|ltrs?|لترات|لتر`;
const DIST = String.raw`kilometers?|kilometres?|km|كيلومتر|كيلو|كم`;

/** Spoken numbers ("أربعين لتر") folded to digits before any regex runs. Keys are normalized. */
const NUMBER_WORDS: Record<string, number> = {
  واحد: 1,
  واحده: 1,
  اتنين: 2,
  تنين: 2,
  تلاته: 3,
  تلات: 3,
  ثلاثه: 3,
  اربعه: 4,
  اربع: 4,
  خمسه: 5,
  خمس: 5,
  سته: 6,
  ست: 6,
  سبعه: 7,
  سبع: 7,
  تمنيه: 8,
  تمن: 8,
  ثمانيه: 8,
  تسعه: 9,
  تسع: 9,
  عشره: 10,
  عشر: 10,
  حداشر: 11,
  اتناشر: 12,
  تلتاشر: 13,
  اربعتاشر: 14,
  خمستاشر: 15,
  ستاشر: 16,
  سبعتاشر: 17,
  تمنتاشر: 18,
  تسعتاشر: 19,
  عشرين: 20,
  تلاتين: 30,
  اربعين: 40,
  خمسين: 50,
  ستين: 60,
  سبعين: 70,
  تمانين: 80,
  ثمانين: 80,
  تسعين: 90,
  ميه: 100,
  مئه: 100,
};

/** «خمسة وأربعين» → 45, then any remaining single number word → its digits. */
function wordsToDigits(text: string): string {
  const compound = text.replace(/(\S+)\s*و\s*(\S+)/g, (whole, a: string, b: string) => {
    const x = NUMBER_WORDS[a];
    const y = NUMBER_WORDS[b];
    return x != null && y != null && x < 10 && y >= 20 && y % 10 === 0 ? String(x + y) : whole;
  });
  return compound.replace(/[\u0621-\u064A]+/g, (word) => {
    const n = NUMBER_WORDS[word];
    return n == null ? word : String(n);
  });
}

/** A correction restarts the sentence: «٤٠ لتر، لأ ٤٥ لتر» keeps the last try. */
function lastAttempt(text: string): string {
  const marker = /(?:^|[\s،,])(?:لأ|لا|بلاش|no|nope)(?=[\s،,]|$)/g;
  let cut = -1;
  let m: RegExpExecArray | null;
  while ((m = marker.exec(text)) !== null) {
    const rest = text.slice(m.index + m[0].length).trim();
    if (rest && /\d/.test(rest)) {
      cut = m.index + m[0].length;
    }
  }
  return cut > 0 ? text.slice(cut).trim() : text;
}

function toNumber(raw: string): number {
  const grouped = raw.replace(/,(?=\d{3}(?!\d))/g, '');
  return Number(grouped.replace(',', '.'));
}

/** A number touching the unit word, on either side ("40 liters" / "لتر 40"). */
function adjacentNumber(unit: string, text: string, badBefore: RegExp): number | null {
  const num = String.raw`(\d+(?:[.,]\d+)?)`;
  const patterns = [
    new RegExp(`${num}\\s*(?:${unit})`, 'gi'),
    new RegExp(`(?:${unit})\\s*${num}`, 'gi'),
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      // "price per liter 13.5" / "odometer 45000 km" name a different field.
      if (badBefore.test(text.slice(Math.max(0, m.index - 16), m.index))) {
        continue;
      }
      const n = toNumber(m[1]!);
      if (Number.isFinite(n)) {
        return n;
      }
    }
  }
  return null;
}

function firstNumber(re: RegExp, text: string): number | null {
  const m = re.exec(text);
  if (!m) {
    return null;
  }
  const n = toNumber(m[1]!);
  return Number.isFinite(n) ? n : null;
}

/** «٥٠٠ جنيه» / «total 500» / «ب ٥٠٠» — what he actually paid. */
function detectCost(text: string): number | null {
  const patterns = [
    new RegExp(String.raw`(\d+(?:[.,]\d+)?)\s*(?:جنيه|جنية|جنيها|pounds?|egp)`),
    new RegExp(
      String.raw`(?:total|cost|paid|دفعت|اجمالي|الحساب)\s*[:=]?\s*(\d+(?:[.,]\d+)?)`,
    ),
    new RegExp(
      String.raw`(?:^|\s)ب\s*(\d+(?:[.,]\d+)?)(?!\s*(?:${LITER}|${DIST}))`,
    ),
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (!m) {
      continue;
    }
    // «سعر اللتر ١٣٫٥» is a unit price, not what he paid.
    const before = text.slice(Math.max(0, m.index - 24), m.index);
    if (/(?:سعر\s*(?:ال)?لتر|per\s*l(?:iter|itre)?|\/\s*l)\s*[:=]?\s*$/.test(before)) {
      continue;
    }
    const n = toNumber(m[1]!);
    if (Number.isFinite(n) && n > 0 && n <= 100_000) {
      return n;
    }
  }
  return null;
}

/** «العداد ٥٢٣٠٠» — a whole-km reading, never a trip distance. */
function detectOdometer(text: string): number | null {
  const n = firstNumber(/(?:العداد|عداد|odometer|odo|mileage)\s*[:=]?\s*(\d{3,7})(?!\d)/, text);
  return n != null && n > 0 && n <= 9_999_999 ? n : null;
}

function detectGrade(text: string): FuelGrade | undefined {
  // Solar is the app's selectable diesel-grade; legacy 'diesel' has no picker chip.
  if (/diesel|سولار|جاز/.test(text)) {
    return 'solar';
  }
  const fuel = String.raw`(?:بنزين|petrol|gasoline|\bgas\b)`;
  if (new RegExp(`${fuel}\\s*(?:رقم\\s*)?95|95\\s*(?:octane|بنزين)`).test(text)) {
    return 'gasoline95';
  }
  if (new RegExp(`${fuel}\\s*(?:رقم\\s*)?92|92\\s*(?:octane|بنزين)`).test(text)) {
    return 'gasoline92';
  }
  return undefined;
}

export function parseVoiceFill(raw: string): VoiceFill {
  const text = lastAttempt(wordsToDigits(normalizeAdvisorText(westernDigits(raw))));
  const out: VoiceFill = {};
  const liters = adjacentNumber(LITER, text, /(?:price|per|cost|سعر|ثمن)\s*(?:ال)?$/i);
  if (liters != null && liters > 0 && liters <= 300) {
    out.liters = liters;
  }
  const odometerKm = detectOdometer(text);
  if (odometerKm != null) {
    out.odometerKm = odometerKm;
  }
  const distance = adjacentNumber(
    DIST,
    text,
    /(?:odometer|odo|mileage|عداد)\s*[:=]?\s*$/i,
  );
  if (distance != null && distance > 0 && distance <= 100_000) {
    out.distanceKm = distance;
  }
  const cost = detectCost(text);
  if (cost != null) {
    out.cost = cost;
  }
  const grade = detectGrade(text);
  if (grade) {
    out.fuelGrade = grade;
  }
  return out;
}

export function hasVoiceFill(v: VoiceFill): boolean {
  return (
    v.liters != null ||
    v.distanceKm != null ||
    v.fuelGrade != null ||
    v.cost != null ||
    v.odometerKm != null
  );
}
