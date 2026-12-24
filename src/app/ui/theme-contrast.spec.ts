import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The overdue red is body text on paper and inside its own 14% tint, so it has
 * to clear 4.5:1 against both. It shipped at 4.46:1 (#c44747 on #fbf5ea) and the
 * /upcoming rows read as decoration rather than a warning.
 */
const scss = readFileSync('src/app/ui/_themes.scss', 'utf8');
/** The block that opens with `start`, up to its closing brace at column 0. */
function block(start: string): string {
  const from = scss.indexOf(start);
  return scss.slice(from, scss.indexOf('\n}', from));
}

const light = block(':root,');
const daylight = block('@mixin paper-daylight');

function token(name: string, from = light): string {
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6});`).exec(from);
  if (!match) {
    throw new Error(`--${name} not found`);
  }
  return match[1]!;
}

function luminance(hex: string): number {
  const channel = (offset: number): number => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

function tint(hex: string, base: string, share: number): string {
  const mix = (offset: number): string => {
    const fg = parseInt(hex.slice(offset, offset + 2), 16);
    const bg = parseInt(base.slice(offset, offset + 2), 16);
    return Math.round(fg * share + bg * (1 - share))
      .toString(16)
      .padStart(2, '0');
  };
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

describe('theme contrast', () => {
  it('keeps the overdue red readable on the surface', () => {
    expect(contrast(token('stop'), token('surface'))).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps it readable inside its own 14% badge tint', () => {
    const stop = token('stop');
    expect(contrast(stop, tint(stop, token('surface'), 0.14))).toBeGreaterThanOrEqual(4.5);
  });

  // Dark rooms keep a light paper card: the room's pale text used to vanish on it.
  it.each([
    ['dark', '@mixin dark-theme-vars'],
    ['dusk', "html[data-theme='dusk']"],
    ['contrast', "html[data-theme='contrast']"],
  ])('keeps every paper ink readable on the light card in the %s theme', (_name, start) => {
    const theme = block(start);
    const paper = token('paper', theme);
    const inks = [
      token('paper-text', theme),
      token('paper-muted', theme),
      ...['paper-fuel-ink', 'paper-ok', 'paper-warn', 'paper-stop'].map((ink) => token(ink, daylight)),
    ];
    for (const ink of inks) {
      expect(contrast(ink, paper), `${ink} on ${paper}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
