// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Masks the secrets a command or an address may carry, before it is kept. It
// knows the shapes secrets usually have; it cannot know every one, which is why
// nothing a tool answered is kept at all.

const MASK = '***';

/** Tokens known by how they start: AWS, Google, JSON web tokens; OpenAI, Anthropic, Stripe, npm, Hugging Face; GitHub, GitLab, Slack. */
const TOKENS = [
  /\b(?:AKIA|ASIA|AIza|eyJ)[\w.-]{8,}/g,
  /\b(?:sk-|sk_live_|sk_test_|rk_live_|npm_|hf_)[\w-]{8,}/g,
  /\b(?:gh[oprsu]_|github_pat_|glpat-|xox[abeprs]-)[\w-]{8,}/g,
];
/** `Bearer x` and `Basic x`, as a header carries them. */
const HEADERS = /\b(Bearer|Basic) +[\w.~+/=-]{6,}/gi;
/** A name with its value: NAME=x, "name": "x", --name=x. */
const NAMED = /(?<![\w-])([\w-]+)(["']? ?[=:] ?)("[^"]*"|'[^']*'|[^\s"'&;|)]+)/g;
/** An option with its value after a space: --name x. */
const OPTIONS = /(?<![\w-])(--[\w-]+)( +)("[^"]*"|'[^']*'|[^\s"'&;|)]+)/g;
/** The password of an address: scheme://user:password@host. */
const ADDRESS = /(:\/\/[^\s:/@]*:)[^\s@/]+@/g;

/** The names whose value is a secret. */
const SECRET = /(?:token|secret|password|passwd|credentials?|(?:api|access|auth|private|secret|signing|encryption|master)[_-]?key)$/i;
const isSecret = (name: string): boolean => SECRET.test(name) || name.endsWith('_KEY');
/** Not the secret itself: a variable, a substitution, the option that follows. */
const isReference = (value: string): boolean => /^["']?[$`<-]/.test(value);

/** The value of a name that is not a secret may be a quoted text that holds some: a command in a JSON object. */
function maskValue(whole: string, name: string, between: string, value: string): string {
  if (isSecret(name)) return isReference(value) ? whole : `${name}${between}${MASK}`;
  const quote = value.startsWith('"') || value.startsWith("'") ? value.slice(0, 1) : '';
  return quote ? `${name}${between}${quote}${redact(value.slice(1, -1))}${quote}` : whole;
}

export function redact(text: string): string {
  const named = text.replace(HEADERS, `$1 ${MASK}`).replace(ADDRESS, `$1${MASK}@`).replace(NAMED, maskValue).replace(OPTIONS, maskValue);
  return TOKENS.reduce((masked, token) => masked.replace(token, MASK), named);
}
