// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Masks the secrets a command or an address may carry, before it is kept. It
// knows the shapes secrets usually have; it cannot know every one, which is why
// nothing a tool answered is kept at all. What goes in is never long: whoever
// calls it cuts first (targets.ts, read-action.ts).

const MASK = '***';
/** A value as a shell or a JSON text writes it. */
const VALUE = String.raw`("[^"]*"|'[^']*'|[^\s"'&;|)]+)`;
/** The rest of a command, up to an option of its own. */
const REST = String.raw`[^|;&\n]{0,300}?\s`;

// eslint-disable-next-line security/detect-non-literal-regexp -- its parts are the literals below, never a text from outside
const rule = (before: string, value = VALUE, flags = 'g'): RegExp => new RegExp(`(${before})${value}`, flags);

/** What comes before a secret that has no name of its own: it stays, and what follows is masked. */
const PLACES = [
  // Headers, as curl and JSON write them.
  rule(String.raw`\b(?:proxy-)?authorization: *(?:[\w-]+ +)?`, String.raw`[^\s"']+`, 'gi'),
  rule(String.raw`\b(?:set-)?cookie: *`, String.raw`[^"'\n]+`, 'gi'),
  rule(String.raw`"(?:proxy-authorization|authorization|set-cookie|cookie)" ?: ?`, '"[^"]*"', 'gi'),
  rule(String.raw`\b(?:bearer|basic) +`, String.raw`[\w.~+/=-]{6,}`, 'gi'),
  // The password of an address, scheme://user:password@host, and of curl's -u user:password.
  rule(String.raw`:\/\/[^\s:/@]*:`, String.raw`[^\s@/]+(?=@)`),
  rule(String.raw`\s(?:-u|--user|--proxy-user)[ =]?["']?[^\s:"']+:`, String.raw`[^\s"']+`),
  // The options of the programs that take a password without saying so.
  rule(String.raw`\b(?:mysql|mysqldump|mysqladmin|mariadb)\b${REST}-p`, String.raw`[^\s"'-][^\s"']*`),
  rule(String.raw`\bsshpass +-p *`),
  rule(String.raw`\b(?:docker|podman|helm registry) login\b${REST}-p[ =]?`),
  rule(String.raw`\bopenssl\b${REST}-[kK] +`),
  rule(String.raw`\bpass:`, String.raw`[^\s"']+`),
  rule(String.raw`\bgh secret set\b${REST}(?:-b|--body)[ =]?`),
  rule(String.raw`\baws_(?:secret_access_key|session_token) +`),
];

/** Tokens known by how they start: AWS, Google, JSON web tokens; OpenAI, Anthropic, Stripe, npm, Hugging Face; GitHub, GitLab, Slack. */
const TOKENS = [/\b(?:AKIA|ASIA|AIza|eyJ)[\w.-]{8,}/g, /\b(?:sk-|sk_live_|sk_test_|rk_live_|npm_|hf_)[\w-]{8,}/g, /\b(?:gh[oprsu]_|github_pat_|glpat-|xox[abeprs]-)[\w-]{8,}/g];

/** A name with its value: NAME=x, "name": "x", --name=x. An address is not the value of its scheme. */
// eslint-disable-next-line security/detect-non-literal-regexp -- VALUE is a literal of this file
const NAMED = new RegExp(String.raw`(?<![\w-])([\w-]+)(["']? ?[=:] ?)(?!\/\/)${VALUE}`, 'g');
/** An option with its value after a space: --name x. */
// eslint-disable-next-line security/detect-non-literal-regexp -- VALUE is a literal of this file
const OPTIONS = new RegExp(String.raw`(?<![\w-])(--[\w-]+)( +)(?!-)${VALUE}`, 'g');

/** The names whose value is a secret. */
const SECRETS = [/(?:token|secret|password|passwd|passphrase|credentials?)$/i, /(?:api|access|auth|private|secret|signing|encryption|master|account)[_-]?key$/i, /(?:^|[_-])(?:pass|apikey|signature|session[_-]?id)$/i, /_(?:KEY|PWD)$/];
const isSecret = (name: string): boolean => SECRETS.some((secret) => secret.test(name));
/** Not the secret itself: a variable, a substitution, a place left to fill. */
const isReference = (value: string): boolean => /^["']?[$`<]/.test(value);

/** The value of a name that is not a secret may be a quoted text that holds some: a command in a JSON object. */
function maskValue(whole: string, name: string, between: string, value: string): string {
  if (isSecret(name)) return isReference(value) ? whole : `${name}${between}${MASK}`;
  const quote = value.startsWith('"') || value.startsWith("'") ? value.slice(0, 1) : '';
  return quote ? `${name}${between}${quote}${redact(value.slice(1, -1))}${quote}` : whole;
}

const maskPlace = (whole: string, before: string): string => (isReference(whole.slice(before.length)) ? whole : `${before}${MASK}`);

/** The tokens alone, for a title: the rules on names and values would take words of a sentence for a secret. */
export const maskTokens = (text: string): string => TOKENS.reduce((masked, token) => masked.replace(token, MASK), text);

export function redact(text: string): string {
  const placed = PLACES.reduce((masked, place) => masked.replace(place, maskPlace), text);
  const named = placed.replace(NAMED, maskValue).replace(OPTIONS, maskValue);
  return maskTokens(named);
}

/** A name with its value as prose writes it, the value as code: NAME=`x`. In a command the same marks run one, and redact leaves them. */
const NAMED_CODE = /(?<![\w-])([\w-]+)(["']? ?[=:] ?)`[^`\s]+`/g;

/** The same for what a person or an agent wrote in a conversation, which is markdown and not a command. */
export function redactProse(text: string): string {
  return redact(text.replace(NAMED_CODE, (whole: string, name: string, between: string) => (isSecret(name) ? `${name}${between}\`${MASK}\`` : whole)));
}
