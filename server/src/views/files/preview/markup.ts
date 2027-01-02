// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// HTML and XML as a list of tags and texts, for the previews of a page and of a deck. Nothing is run or fetched; a tag
// that is not closed stays text.

export type Token = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'open'; readonly name: string; readonly attributes: ReadonlyMap<string, string>; readonly closed: boolean } | { readonly kind: 'close'; readonly name: string };

const NAMED: ReadonlyMap<string, string> = new Map(
  Object.entries({
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    copy: '©',
    reg: '®',
    trade: '™',
    hellip: '…',
    mdash: '—',
    ndash: '–',
    lsquo: '‘',
    rsquo: '’',
    ldquo: '“',
    rdquo: '”',
    laquo: '«',
    raquo: '»',
    bull: '•',
    middot: '·',
    times: '×',
    divide: '÷',
    euro: '€',
    pound: '£',
    yen: '¥',
    larr: '←',
    rarr: '→',
    uarr: '↑',
    darr: '↓',
    deg: '°',
    plusmn: '±',
    agrave: 'à',
    egrave: 'è',
    eacute: 'é',
    igrave: 'ì',
    ograve: 'ò',
    ugrave: 'ù',
  }),
);

function decoded(name: string): string | undefined {
  if (!name.startsWith('#')) return NAMED.get(name);
  const hex = name.startsWith('#x') || name.startsWith('#X');
  const code = hex ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : undefined;
}

const decodeEntities = (text: string): string => text.replace(/&(#[xX][0-9a-fA-F]{1,8}|#\d{1,8}|[a-zA-Z]{1,10});/g, (all, name: string) => decoded(name) ?? all);

/** Where the tag that starts at `at` ends: a '>' inside a quoted value is not it. -1 when it does not end. */
function tagEnd(source: string, at: number): number {
  let index = at + 1;
  while (index < source.length) {
    const char = source.charAt(index);
    if (char === '>') return index;
    // A tag has no '<' outside its quotes: without this each '<' would read all that follows it.
    if (char === '<') return -1;
    const close = char === '"' || char === "'" ? source.indexOf(char, index + 1) : index;
    if (close < 0) return -1;
    index = close + 1;
  }
  return -1;
}

const ATTRIBUTE_NAME = /[^\s"'=/]+/g;
const EQUALS = /\s{0,8}=\s{0,8}/y;
const BARE = /[^\s"'>]+/y;

/** The value written after a name that ends at `from`; none leaves the scan where it was. */
function valueAt(text: string, from: number): { value: string; end: number } {
  const none = { value: '', end: from };
  EQUALS.lastIndex = from;
  if (!EQUALS.test(text)) return none;
  const start = EQUALS.lastIndex;
  const quote = text.charAt(start);
  if (quote === '"' || quote === "'") {
    const close = text.indexOf(quote, start + 1);
    return close < 0 ? none : { value: text.slice(start + 1, close), end: close + 1 };
  }
  BARE.lastIndex = start;
  const bare = BARE.exec(text)?.[0];
  return bare === undefined ? none : { value: bare, end: start + bare.length };
}

function attributesOf(text: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  ATTRIBUTE_NAME.lastIndex = 0;
  for (let name = ATTRIBUTE_NAME.exec(text); name; name = ATTRIBUTE_NAME.exec(text)) {
    const { value, end } = valueAt(text, ATTRIBUTE_NAME.lastIndex);
    found.set(name[0], decodeEntities(value));
    ATTRIBUTE_NAME.lastIndex = end;
  }
  return found;
}

/** Where a part that ends with `mark` is over: after it, or at the end of the text. */
function past(source: string, mark: string, from: number): number {
  const end = source.indexOf(mark, from);
  return end < 0 ? source.length : end + mark.length;
}

/** What is inside a script or a style is not read as tags: it goes to its closing one. */
const RAW_ENDS: ReadonlyMap<string, RegExp> = new Map([
  ['script', /<\/script/gi],
  ['style', /<\/style/gi],
]);

/** Searched from `from` on: a page with many scripts is not read again for each. */
function pastRaw(source: string, closing: RegExp, from: number): number {
  closing.lastIndex = from;
  return closing.exec(source)?.index ?? source.length;
}

function readTag(source: string, at: number, end: number, tokens: Token[]): number {
  const body = source.slice(at + 1, end);
  if (body.startsWith('/')) {
    tokens.push({ kind: 'close', name: body.slice(1).trim() });
    return end + 1;
  }
  const name = body.split(/[\s/]/, 1).join('');
  const closed = body.endsWith('/');
  const written = body.slice(name.length, closed ? -1 : body.length);
  tokens.push({ kind: 'open', name, attributes: attributesOf(written), closed });
  const closing = RAW_ENDS.get(name.toLowerCase());
  return closing ? pastRaw(source, closing, end + 1) : end + 1;
}

const TAG_START = /^<[/a-zA-Z_]/;

/** Reads what starts at `at` into `tokens`, and answers where the next one starts. */
function next(source: string, at: number, tokens: Token[]): number {
  if (source.startsWith('<!--', at)) return past(source, '-->', at + 4);
  if (source.startsWith('<![CDATA[', at)) {
    const end = past(source, ']]>', at + 9);
    tokens.push({ kind: 'text', text: source.slice(at + 9, end - 3) });
    return end;
  }
  if (source.startsWith('<!', at) || source.startsWith('<?', at)) return past(source, '>', at);
  const end = TAG_START.test(source.slice(at, at + 2)) ? tagEnd(source, at) : -1;
  if (end >= 0) return readTag(source, at, end, tokens);
  const stop = source.indexOf('<', at + 1);
  const until = stop < 0 ? source.length : stop;
  tokens.push({ kind: 'text', text: decodeEntities(source.slice(at, until)) });
  return until;
}

export function tokensOf(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < source.length) at = next(source, at, tokens);
  return tokens;
}
