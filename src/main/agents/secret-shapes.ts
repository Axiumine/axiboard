// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The secrets that are one by their shape alone, whatever is around them: private keys, and the tokens of known
// services. It is the mask of a skill's texts, which are code as often as not: ask-prompt.ts, made for prose, also
// takes the value of a name such as `token`, and would leave `token = readToken()` a line that does not run. Pure.

const MASK = '***';

/** A private key with both its ends: a scanner that looks for one names an end alone. */
const PRIVATE_KEY = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]{64,20000}?-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/g;

/** AWS, Google, JSON web tokens; OpenAI, Anthropic, Stripe, npm, Hugging Face; GitHub, GitLab, Slack; Axiboard. */
const TOKEN = /\b(?:AKIA|ASIA|AIza|eyJ|sk-|sk_live_|sk_test_|rk_live_|npm_|hf_|gh[oprsu]_|github_pat_|glpat-|xox[abeprs]-|axb_)([\w.-]{16,})/g;

/** What a service makes up has letters and digits; a name of the program that starts the same way has words. */
const isMadeUp = (rest: string): boolean => /\d/.test(rest) && /[A-Za-z]/.test(rest);

/** The text with those replaced, and how many were. One that has none is returned as it is, to the last character. */
export function maskShapes(text: string): { text: string; masked: number } {
  let masked = 0;
  const put = (mask: string): string => {
    masked += 1;
    return mask;
  };
  const without = text.replace(PRIVATE_KEY, () => put(`${MASK} private key ${MASK}`)).replace(TOKEN, (whole: string, rest: string) => (isMadeUp(rest) ? put(MASK) : whole));
  return { text: without, masked };
}
