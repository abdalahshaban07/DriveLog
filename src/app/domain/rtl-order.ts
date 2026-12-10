/**
 * Put the reader's right-to-left lines back into reading order.
 *
 * The recognition model reads every line from its left edge, so an Arabic line
 * comes back word by word in reverse: `٥٣٠٦٢ ةبيرفلا لبق يلامجالا` instead of
 * `الاجمالي قبل الضريبة ٥٣.٦٢`. PaddleOCR's own Python pipeline reverses RTL
 * output for Arabic and Persian (PaddlePaddle/PaddleOCR#10418) but the browser
 * SDK does not, so the worker does it before the receipt parser sees the text.
 *
 * ponytail: reverse the line, then reverse each Latin/number run back so digits
 * and English words stay readable. Not full UAX#9: nested runs and mirrored
 * brackets stay simple.
 * Ceiling: assumes the model reads left-to-right. A future model that returns
 * logical order would need this switched off.
 */

/** Arabic letters only — Arabic-Indic digits and punctuation do not count. */
const ARABIC_LETTER =
  /[\u0621-\u063A\u0641-\u064A\u066E-\u06D3\u06D5\u06FA-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/**
 * Characters that keep their own left-to-right order inside an RTL line:
 * letters, western and Arabic-Indic digits, the Arabic decimal and thousands
 * separators, and the separators that sit inside a number or an id
 * (`12.5`, `٤٠٫٥`, `2026/03/16`, `MID:254940`, `S304212`).
 */
const LTR = /[A-Za-z0-9\u0660-\u0669\u06F0-\u06F9\u066B\u066C.,:/<>+%#*&()\-]/;

const isLtr = (c: string | undefined): boolean => c != null && LTR.test(c);

/**
 * Read a line the way a person reads it: Arabic right to left, numbers and
 * Latin words left to right. Lines with no Arabic letters are returned as-is.
 */
export function toLogicalOrder(line: string): string {
  if (!ARABIC_LETTER.test(line)) {
    return line;
  }
  const chars = Array.from(line).reverse();
  let out = '';
  let i = 0;
  while (i < chars.length) {
    if (isLtr(chars[i])) {
      let end = i;
      while (isLtr(chars[end])) {
        end++;
      }
      // Keep a space inside the run when it sits between two LTR characters,
      // so `TAX INVOICE` comes back as one phrase instead of two words.
      while (chars[end] === ' ' && isLtr(chars[end - 1]) && isLtr(chars[end + 1])) {
        end += 2;
        while (isLtr(chars[end])) {
          end++;
        }
      }
      out += chars.slice(i, end).reverse().join('');
      i = end;
      continue;
    }
    out += chars[i];
    i++;
  }
  return out;
}
