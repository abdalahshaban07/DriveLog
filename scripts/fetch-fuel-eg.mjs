#!/usr/bin/env node
/**
 * Egypt fuel board → fuel-eg.json
 *
 * Reads the official pump-price board from Masrawy's fixed fuel page
 * (https://www.masrawy.com/fuel-prices), which mirrors the pricing
 * committee's decision and carries its effective date.
 *
 * Strict by design: if any of the four grades or the decision date is
 * missing, the script fails and writes nothing. A wrong number in a fuel
 * tracker is worse than a stale one, and the app falls back to OpenVan when
 * this file is absent or older than 7 days.
 *
 * The app ignores this mirror once `fetchedAt` is 7 days old, so a run that
 * finds the same board still rewrites the file now and then: the timestamp is
 * the cron's heartbeat, not a change signal.
 *
 * The page sits behind bot protection that sometimes answers GitHub's runner
 * IPs with 403 while a normal connection still gets the board, so the fetch
 * retries once and then asks a reader proxy for the same page as raw HTML.
 *
 * Usage:
 *   node scripts/fetch-fuel-eg.mjs            # fetch, write on change or heartbeat
 *   node scripts/fetch-fuel-eg.mjs --dry-run  # print the parsed board, write nothing
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const SOURCE_URL =
  process.env.FUEL_SOURCE_URL || 'https://www.masrawy.com/fuel-prices';
/** Reader that hands back the page itself as raw HTML when the runner is blocked. */
const READER_URL = process.env.FUEL_READER_URL || 'https://r.jina.ai/';
const USER_AGENT =
  'DriveLogFuelBot/1.0 (+https://github.com/abdalahshaban07/DriveLog)';
const OUT_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'fuel-eg.json');
const TIMEOUT_MS = 25_000;
const RETRY_DELAY_MS = 4_000;
/** Rewrite an unchanged board this often so the app keeps trusting the mirror. */
const HEARTBEAT_MS = 20 * 60 * 60 * 1000;

/** Grade → the CSS class the page tags each price block with. */
const GRADES = [
  ['gasoline95', 'p-b95'],
  ['gasoline92', 'p-b92'],
  ['gasoline80', 'p-b80'],
  ['diesel', 'p-diesel'],
];

function fail(message) {
  throw new Error(message);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Price from `<div class="fpPrice p-b95"> … <b>26.50</b>`. */
function readPrice(html, cls) {
  const re = new RegExp(
    `<div class="fpPrice[^"]*\\b${escapeRe(cls)}\\b[^"]*">\\s*<small>[^<]*</small>\\s*<b>\\s*([0-9]+(?:\\.[0-9]+)?)\\s*</b>`,
  );
  const m = html.match(re);
  return m ? Number(m[1]) : null;
}

/** Effective date from `<small>آخر قرار رسمي</small> <b><time datetime="2026-12-10">`. */
function readEffectiveDate(html) {
  const m = html.match(
    /آخر قرار رسمي<\/small>\s*<b>\s*<time datetime="(\d{4}-\d{2}-\d{2})"/,
  );
  return m ? m[1] : null;
}

function parseBoard(html) {
  if (typeof html !== 'string' || html.length < 5_000) {
    fail('page looks empty or truncated');
  }
  const board = {};
  for (const [key, cls] of GRADES) {
    const value = readPrice(html, cls);
    if (value == null) {
      fail(`price for ${key} (${cls}) not found — page layout changed?`);
    }
    if (!Number.isFinite(value) || value <= 0 || value > 1_000) {
      fail(`price for ${key} is not a plausible number: ${value}`);
    }
    board[key] = value;
  }
  const effectiveDate = readEffectiveDate(html);
  if (!effectiveDate) {
    fail('effective date not found — page layout changed?');
  }
  const day = new Date(`${effectiveDate}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.getTime() > Date.now() + 86_400_000) {
    fail(`effective date is not plausible: ${effectiveDate}`);
  }
  return { ...board, effectiveDate };
}

/** Every way we will try to read the board, in order. */
const ROUTES = [
  {
    label: 'masrawy',
    url: () => SOURCE_URL,
    headers: () => ({ 'user-agent': USER_AGENT, accept: 'text/html' }),
  },
  {
    label: 'masrawy retry',
    url: () => SOURCE_URL,
    headers: () => ({ 'user-agent': USER_AGENT, accept: 'text/html' }),
    delayMs: RETRY_DELAY_MS,
  },
  {
    label: 'reader proxy',
    url: () => `${READER_URL}${SOURCE_URL}`,
    headers: () => ({
      'user-agent': USER_AGENT,
      accept: 'text/html',
      'x-return-format': 'html',
    }),
  },
];

async function readBoard() {
  const problems = [];
  for (const route of ROUTES) {
    if (route.delayMs) {
      await sleep(route.delayMs);
    }
    const url = route.url();
    try {
      const res = await fetch(url, {
        headers: route.headers(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) {
        problems.push(`${route.label} responded ${res.status}`);
        console.error(`fetch-fuel-eg: ${route.label} responded ${res.status}`);
        continue;
      }
      const board = parseBoard(await res.text());
      console.log(`fetch-fuel-eg: board read via ${route.label}`);
      return board;
    } catch (err) {
      problems.push(`${route.label}: ${err.message}`);
      console.error(`fetch-fuel-eg: ${route.label}: ${err.message}`);
    }
  }
  fail(`no route returned a usable board (${problems.join('; ')})`);
}

function sameBoard(a, b) {
  return (
    a.effectiveDate === b.effectiveDate &&
    GRADES.every(([key]) => a[key] === b[key])
  );
}

async function readExisting() {
  try {
    return JSON.parse(await readFile(OUT_PATH, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') {
      return null;
    }
    fail(`existing fuel-eg.json is unreadable: ${err.message}`);
  }
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');

  const board = await readBoard();
  const next = {
    countryCode: 'EG',
    currency: 'EGP',
    gasoline80: board.gasoline80,
    gasoline92: board.gasoline92,
    gasoline95: board.gasoline95,
    diesel: board.diesel,
    solar: board.diesel,
    effectiveDate: board.effectiveDate,
    fetchedAt: new Date().toISOString(),
    source: SOURCE_URL,
  };

  if (dryRun) {
    console.log(JSON.stringify(next, null, 2));
    return;
  }

  const existing = await readExisting();
  const unchanged = existing != null && sameBoard(existing, next);
  const age = existing
    ? Date.now() - Date.parse(String(existing.fetchedAt))
    : Infinity;
  if (unchanged && age < HEARTBEAT_MS) {
    console.log(
      `unchanged: 95=${next.gasoline95} 92=${next.gasoline92} 80=${next.gasoline80} diesel=${next.diesel} (${next.effectiveDate})`,
    );
    return;
  }

  await writeFile(OUT_PATH, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  console.log(
    `${unchanged ? 'heartbeat' : 'updated'}: 95=${next.gasoline95} 92=${next.gasoline92} 80=${next.gasoline80} diesel=${next.diesel} (${next.effectiveDate})`,
  );
}

try {
  await main();
} catch (err) {
  console.error(`fetch-fuel-eg: ${err.message}`);
  process.exit(1);
}
