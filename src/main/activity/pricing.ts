// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tokens of an answer cost at the prices of the API, in US dollars for
// a million tokens. It is a measure to compare sessions with, not a bill: a plan
// is paid by the month. A model that is not here has no price, never a guessed
// one. Prices change: read the two pages again before a release, and change
// PRICES_READ with them.
//   https://platform.claude.com/docs/en/about-claude/pricing
//   https://developers.openai.com/api/docs/pricing (Standard)
import type { TokenCounts } from './events';

export const PRICES_READ = '2026-12-29';

interface Rates {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cacheWriteLong: number;
}

interface Price extends Rates {
  /** The rates of a request whose whole prompt is over so many tokens. */
  long?: { over: number; rates: Rates };
  /** How much dearer the faster mode is. */
  fast?: number;
}

/** Anthropic writes the cache at 1.25 times the input for five minutes and at 2 times for an hour. */
const claude = (input: number, output: number, cacheRead: number, more: Omit<Price, keyof Rates> = {}): Price => ({
  input,
  output,
  cacheRead,
  cacheWrite: input * 1.25,
  cacheWriteLong: input * 2,
  ...more,
});

const OPENAI_LONG = 272_000;
const openaiRates = (input: number, output: number, cacheRead: number, isWritePaid: boolean): Rates => ({
  input,
  output,
  cacheRead,
  cacheWrite: isWritePaid ? input * 1.25 : input,
  cacheWriteLong: isWritePaid ? input * 2.5 : input,
});
/** Over 272,000 tokens the input costs twice as much and the output one and a half. */
const openai = (input: number, output: number, cacheRead: number, isWritePaid = true): Price => ({
  ...openaiRates(input, output, cacheRead, isWritePaid),
  long: { over: OPENAI_LONG, rates: openaiRates(input * 2, output * 1.5, cacheRead * 2, isWritePaid) },
});
const openaiFlat = (input: number, output: number, cacheRead: number): Price => openaiRates(input, output, cacheRead, false);

const FABLE_5_1 = claude(10, 50, 0.25);
const FABLE_5_2 = claude(8, 40, 0.2, { fast: 2 });
const OPUS_5_5 = claude(4, 20, 0.2, { fast: 2 });
const SONNET_5_5 = claude(2, 10, 0.1);
const OPUS_4_5 = claude(5, 25, 0.5);
const SONNET_4 = claude(3, 15, 0.3);

const PRICES: Record<string, Price> = {
  'claude-fable-5-2': FABLE_5_2,
  'claude-mythos-5-2': FABLE_5_2,
  'claude-fable-5-1': FABLE_5_1,
  'claude-mythos-5-1': FABLE_5_1,
  'claude-fable-5': claude(10, 50, 1),
  'claude-mythos-5': claude(10, 50, 1),
  'claude-opus-5-6': OPUS_5_5,
  'claude-opus-5-5': OPUS_5_5,
  'claude-opus-5': claude(5, 25, 0.5, { fast: 2 }),
  'claude-opus-4-8': OPUS_4_5,
  'claude-opus-4-7': OPUS_4_5,
  'claude-opus-4-6': OPUS_4_5,
  'claude-opus-4-5': OPUS_4_5,
  'claude-opus-4-1': claude(15, 75, 1.5),
  'claude-opus-4': claude(15, 75, 1.5),
  'claude-sonnet-5-6': SONNET_5_5,
  'claude-sonnet-5-5': SONNET_5_5,
  'claude-sonnet-5': claude(2, 10, 0.2),
  'claude-sonnet-4-6': SONNET_4,
  'claude-sonnet-4-5': SONNET_4,
  'claude-sonnet-4': SONNET_4,
  'claude-haiku-5-5': claude(0.1, 0.5, 0.01, { long: { over: 100_000, rates: claude(0.5, 2.5, 0.05) } }),
  'claude-haiku-4-5': claude(1, 5, 0.1),
  'gpt-6.3-astra': openai(8, 40, 0.4),
  'gpt-6.2-astra': openai(8, 40, 0.4),
  'gpt-6-astra': openai(10, 50, 1),
  'gpt-6.2-sol': openai(2, 10, 0.1),
  'gpt-6.1-sol': openai(2, 10, 0.1),
  'gpt-6-sol': openai(2, 10, 0.2),
  'gpt-6.1-terra': openai(1, 5, 0.05),
  'gpt-6-luna': openai(0.1, 0.5, 0.01),
  'gpt-5.6-sol': openai(5, 30, 0.5),
  'gpt-5.6-terra': openai(2, 12, 0.2),
  'gpt-5.6-luna': openai(0.2, 1.2, 0.02),
  'gpt-5.5': openai(5, 30, 0.5, false),
  'gpt-5.4': openai(2.5, 15, 0.25, false),
  'gpt-5.4-mini': openaiFlat(0.75, 4.5, 0.075),
  'gpt-5.4-nano': openaiFlat(0.2, 1.25, 0.02),
  'gpt-5.3-codex': openaiFlat(1.75, 14, 0.175),
  'gpt-5.2': openaiFlat(1.75, 14, 0.175),
  'gpt-5.1': openaiFlat(1.25, 10, 0.125),
};

/** A model by its name, also with the day it came out (claude-opus-4-5-20251101) or the size of its window ([1m]) after it. */
function priceOf(model: string): Price | null {
  const name = model.replace(/\[\w+]$/, '').replace(/-\d{8}$/, '');
  const price: Price | undefined = Object.hasOwn(PRICES, name) ? PRICES[name] : undefined;
  return price ?? null;
}

const MILLION = 1e6;

const plus = (a: TokenCounts, b: TokenCounts): TokenCounts => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  cacheWriteLong: a.cacheWriteLong + b.cacheWriteLong,
});

/** What an answer cost, or null for a model with no known price. */
export function costOf(model: string, tokens: TokenCounts, isFast = false): number | null {
  const price = priceOf(model);
  if (!price) return null;
  const prompt = tokens.input + tokens.cacheRead + tokens.cacheWrite + tokens.cacheWriteLong;
  const rates = price.long && prompt > price.long.over ? price.long.rates : price;
  const cost = (tokens.input * rates.input + tokens.output * rates.output + tokens.cacheRead * rates.cacheRead + tokens.cacheWrite * rates.cacheWrite + tokens.cacheWriteLong * rates.cacheWriteLong) / MILLION;
  return isFast ? cost * (price.fast ?? 1) : cost;
}

/** What a correction adds to the cost of an answer of which `before` was counted: the prompt of the whole answer says its rates. */
export function costOfMore(model: string, tokens: TokenCounts, { before, isFast }: { before: TokenCounts; isFast?: boolean }): number | null {
  const whole = costOf(model, plus(before, tokens), isFast);
  const counted = costOf(model, before, isFast);
  return whole === null || counted === null ? null : whole - counted;
}
