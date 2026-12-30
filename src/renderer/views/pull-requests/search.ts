// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests view's search box, its People filter and its Prompt menu
// (pull-request-search.js: prGlobRegExp, prParseSearch, prGlobMatches,
// prSearchMatch, prTextsStale, prSearchWhereText, prSearchEscape, prSearchRanges,
// prMarkHtml, prFileHit, prMarkIn, prPeopleChoices, prPeopleLabel, prTogglePerson,
// prByPeople, PR_PROMPTS, prRepoRef, prPromptText) as typed functions with the
// same outputs. The component that renders the marked text is in search-marked.tsx.
//
// The search takes words, and every word must be found in a pull request: in
// its title, its number (#12), its description, its comments, or the path of
// one of its changed files. Never in its code. A word with * or ? is a pattern
// for the files: *.sql finds the pull requests that change a .sql file. A
// pattern without a slash is matched against a file's name, one with a slash
// against the end of its path (a leading / against the whole path), and **
// crosses folders. "Quotes" keep words together. Case is ignored.

// --- The search ---

import { present } from '../../../common/present';

export type TextTerm = { kind: 'text'; text: string; lower: string; number: number | null };
export type GlobTerm = { kind: 'glob'; text: string; re: RegExp; path: boolean; anchored: boolean };
export type SearchTerm = TextTerm | GlobTerm;
export type Search = { raw: string; terms: SearchTerm[] };
/** A search that may be absent (a view without one). */
export type MaybeSearch = Search | null | undefined;

export type SearchWhere = { title: boolean; body: boolean; comments: number; files: string[] };
/** Where a search found its words beyond the title (prSearchMatch). */
export type WhereLike = Partial<SearchWhere> & Pick<SearchWhere, 'files'>;
export type SearchMatch = { match: boolean | null; where: SearchWhere };

/** What GitHub gave for a pull request's texts (pull-request-search.js in main). */
export type PrTexts = { number?: number; updatedAt?: string | null; body?: string | null; comments?: unknown[] | null; files?: string[] | null; truncated?: boolean };
export type PrRow = {
  number?: number;
  title?: string | null;
  updatedAt?: string | null;
  author?: string | null;
  authorAvatar?: string | null;
  viewerDidAuthor?: boolean;
};

/** A glob as a RegExp over a name or a path: * and ? stay in one folder, ** crosses them. */
export function prGlobRegExp(pattern: unknown): RegExp {
  let out = '';
  const text = String(pattern || '');
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (c === '*') {
      if (text[i + 1] === '*') {
        if (text[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 2;
        } else {
          out += '.*';
          i += 1;
        }
      } else out += '[^/]*';
    } else if (c === '?') out += '[^/]';
    else out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`, 'i');
}

/** The search box's text as terms. */
export function prParseSearch(text: unknown): Search {
  const raw = String(text || '').trim();
  const terms: SearchTerm[] = [];
  const seen = new Set<string>();
  const re = /"([^"]*)"?|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const quoted = m[1] !== undefined;
    const value = present(quoted ? m[1] : m[2], 'word of the search').trim();
    const key = `${quoted ? 'q' : 'w'}:${value.toLowerCase()}`;
    if (!value || seen.has(key)) continue;
    seen.add(key);
    if (!quoted && /[*?]/.test(value)) {
      const anchored = value.startsWith('/');
      const pattern = anchored ? value.slice(1) : value;
      terms.push({ kind: 'glob', text: value, re: prGlobRegExp(pattern), path: pattern.includes('/'), anchored });
    } else {
      const number = /^#(\d+)$/.exec(value);
      terms.push({ kind: 'text', text: value, lower: value.toLowerCase(), number: number ? Number(number[1]) : null });
    }
  }
  return { raw, terms };
}

/** True when a file's path answers a pattern term. */
export function prGlobMatches(term: GlobTerm, filePath: unknown): boolean {
  const p = String(filePath || '');
  if (!term.path) return term.re.test(p.slice(p.lastIndexOf('/') + 1));
  if (term.re.test(p)) return true;
  if (term.anchored) return false;
  for (let i = p.indexOf('/'); i !== -1; i = p.indexOf('/', i + 1)) {
    if (term.re.test(p.slice(i + 1))) return true;
  }
  return false;
}

/**
 * Whether a pull request answers the search, and where: { match, where }.
 * `match` is true, false, or null while its texts have not come and its title
 * alone does not answer every word. `where` is { title, body, comments (how
 * many), files (the paths found) }.
 */
export function prSearchMatch(pr: PrRow, texts: PrTexts | null | undefined, search: MaybeSearch): SearchMatch {
  const where: SearchWhere = { title: false, body: false, comments: 0, files: [] };
  if (!search || !search.terms.length) return { match: true, where };
  const title = String(pr.title || '').toLowerCase();
  const body = texts ? String(texts.body || '').toLowerCase() : '';
  const comments = texts ? (texts.comments || []).map((c) => String(c).toLowerCase()) : [];
  const files = texts ? texts.files || [] : [];
  const hitComments = new Set<number>();
  const hitFiles = new Set<string>();
  let missing = false;
  for (const term of search.terms) {
    let found = false;
    if (term.kind === 'glob') {
      for (const f of files)
        if (prGlobMatches(term, f)) {
          hitFiles.add(f);
          found = true;
        }
    } else {
      if (term.number !== null && term.number === pr.number) found = true;
      if (title.includes(term.lower)) {
        where.title = true;
        found = true;
      }
      if (body.includes(term.lower)) {
        where.body = true;
        found = true;
      }
      comments.forEach((c, i) => {
        if (c.includes(term.lower)) {
          hitComments.add(i);
          found = true;
        }
      });
      for (const f of files)
        if (f.toLowerCase().includes(term.lower)) {
          hitFiles.add(f);
          found = true;
        }
    }
    if (!found) missing = true;
  }
  where.comments = hitComments.size;
  where.files = [...hitFiles];
  if (!missing) return { match: true, where };
  return { match: texts ? false : null, where };
}

/** The texts read for a pull request are behind it when GitHub has changed it since. */
export function prTextsStale(texts: PrTexts | null | undefined, pr: PrRow): boolean {
  if (!texts) return true;
  if (!pr.updatedAt || !texts.updatedAt) return false;
  return String(texts.updatedAt) < String(pr.updatedAt);
}

/** "description, 2 comments and 3 files": where the words were found beyond the title. */
export function prSearchWhereText(where: Partial<SearchWhere> | null | undefined): string {
  if (!where) return '';
  const parts: string[] = [];
  if (where.body) parts.push('description');
  if (where.comments) parts.push(`${where.comments} comment${where.comments === 1 ? '' : 's'}`);
  if (where.files && where.files.length) parts.push(`${where.files.length} file${where.files.length === 1 ? '' : 's'}`);
  if (parts.length < 2) return parts[0] || '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export function prSearchEscape(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Where the search's words are in `text`, as [start, end] ranges, merged and in order. */
export function prSearchRanges(text: unknown, search: MaybeSearch): Array<[number, number]> {
  const words = (search?.terms || [])
    .filter((t): t is TextTerm => t.kind === 'text')
    .map((t) => t.lower)
    .filter(Boolean);
  if (!words.length) return [];
  const lower = String(text || '').toLowerCase();
  const ranges: Array<[number, number]> = [];
  for (const word of words) {
    for (let i = lower.indexOf(word); i !== -1; i = lower.indexOf(word, i + word.length)) ranges.push([i, i + word.length]);
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

/** `text` split into plain and marked pieces, in order; `whole` marks all of it (a file a pattern found). */
export function prMarkPieces(text: unknown, search: MaybeSearch, { whole = false }: { whole?: boolean } = {}): Array<{ text: string; hit: boolean }> {
  const value = String(text ?? '');
  if (whole && value) return [{ text: value, hit: true }];
  const ranges = prSearchRanges(value, search);
  if (!ranges.length) return value ? [{ text: value, hit: false }] : [];
  const out: Array<{ text: string; hit: boolean }> = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) out.push({ text: value.slice(at, start), hit: false });
    out.push({ text: value.slice(start, end), hit: true });
    at = end;
  }
  if (at < value.length) out.push({ text: value.slice(at), hit: false });
  return out;
}

/** `text` as HTML with the search's words marked; `whole` marks all of it (a file a pattern found). */
export function prMarkHtml(text: unknown, search: MaybeSearch, { whole = false }: { whole?: boolean } = {}): string {
  const value = String(text ?? '');
  if (whole && value) return `<mark class="pr-hit">${prSearchEscape(value)}</mark>`;
  const ranges = prSearchRanges(value, search);
  if (!ranges.length) return prSearchEscape(value);
  let out = '';
  let at = 0;
  for (const [start, end] of ranges) {
    out += prSearchEscape(value.slice(at, start)) + `<mark class="pr-hit">${prSearchEscape(value.slice(start, end))}</mark>`;
    at = end;
  }
  return out + prSearchEscape(value.slice(at));
}

/** True when a file's path is one the search found: a pattern answers it, or a word is in it. */
export function prFileHit(filePath: unknown, search: MaybeSearch): boolean {
  if (!search || !search.terms.length) return false;
  const lower = String(filePath || '').toLowerCase();
  return search.terms.some((t) => (t.kind === 'glob' ? prGlobMatches(t, filePath) : lower.includes(t.lower)));
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  copy: '\u00a9',
  reg: '\u00ae',
  trade: '\u2122',
  hellip: '\u2026',
  mdash: '\u2014',
  ndash: '\u2013',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201c',
  rdquo: '\u201d',
  bull: '\u2022',
  middot: '\u00b7',
  laquo: '\u00ab',
  raquo: '\u00bb',
  times: '\u00d7',
  larr: '\u2190',
  rarr: '\u2192',
};

/** What stands for an entity this does not know: one character no search word can match. */
const OPAQUE = '\ue000';

/** A run of HTML text as units: a character, or an entity (read as its character, or as OPAQUE when it is not known). */
function textUnits(raw: string): Array<{ raw: string; text: string }> {
  const units: Array<{ raw: string; text: string }> = [];
  const unit = /&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);|[\s\S]/g;
  for (let m = unit.exec(raw); m; m = unit.exec(raw)) {
    const name = m[1];
    let text = m[0];
    if (name) {
      if (name[0] === '#') {
        const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        text = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : OPAQUE;
      } else text = NAMED_ENTITIES[name] ?? NAMED_ENTITIES[name.toLowerCase()] ?? OPAQUE;
    }
    units.push({ raw: m[0], text });
  }
  return units;
}

/**
 * A piece of the HTML between two tags, each found piece of its text in a mark:
 * the words are found in the text the entities stand for, and marked in the HTML
 * they are in.
 */
function markPieces(raw: string, search: Search): string {
  const units = textUnits(raw);
  const ranges = prSearchRanges(units.map((u) => u.text).join(''), search);
  if (!ranges.length) return raw;
  const starts: number[] = [];
  let width = 0;
  for (const u of units) {
    starts.push(width);
    width += u.text.length;
  }
  const unitAt = (offset: number): number => {
    let i = starts.length - 1;
    while (i > 0 && present(starts[i], 'unit start') > offset) i--;
    return i;
  };
  let out = '';
  let from = 0;
  for (const [start, end] of ranges) {
    const first = Math.max(unitAt(start), from);
    const last = unitAt(end - 1);
    out +=
      units
        .slice(from, first)
        .map((u) => u.raw)
        .join('') +
      `<mark class="pr-hit">${units
        .slice(first, last + 1)
        .map((u) => u.raw)
        .join('')}</mark>`;
    from = last + 1;
  }
  return (
    out +
    units
      .slice(from)
      .map((u) => u.raw)
      .join('')
  );
}

/**
 * The same marking as prMarkIn, on the HTML before it is put in the page:
 * GitHub's HTML of a message (made safe, as the browser serialises it), each
 * found piece of its text in <mark class="pr-hit">. Fields, scripts, styles,
 * and marks already there are left alone. Returns the HTML as it is when the
 * search has no words.
 */
export function prMarkInHtml(html: string, search: MaybeSearch): string {
  if (!html || !search || !search.terms.some((t) => t.kind === 'text' && t.lower)) return html;
  // The marks open now, and whether each is one of ours (its text is not marked again).
  const marks: boolean[] = [];
  const skipping = (): boolean => marks.some(Boolean);
  let out = '';
  let at = 0;
  const tag = /<(\/?)([a-z][a-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|<!--[\s\S]*?-->/gi;
  const markText = (raw: string): string => (!raw || skipping() ? raw : markPieces(raw, search));
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    out += markText(html.slice(at, m.index)) + m[0];
    at = m.index + m[0].length;
    if (!m[2]) continue;
    const name = m[2].toLowerCase();
    if (name === 'mark') {
      if (m[1]) marks.pop();
      else marks.push(/\bclass\s*=\s*"[^"]*\bpr-hit\b/i.test(m[3] || ''));
    }
    if (!m[1] && (name === 'textarea' || name === 'script' || name === 'style')) {
      // Their content is not markup: copied as it is up to the closing tag.
      const close = new RegExp(`</${name}\\s*>`, 'i').exec(html.slice(at));
      const end = close ? at + close.index : html.length;
      out += html.slice(at, end);
      at = end;
      tag.lastIndex = end;
    }
  }
  return out + markText(html.slice(at));
}

// --- People ---

export type PersonChoice = { login: string; count: number; avatar: string | null; you: boolean };

/**
 * The People filter's choices: every author among `items`, with how many of
 * them each wrote, the account's own first, then the busiest; anyone chosen
 * and not among them stays, with 0, so they can be taken off.
 */
export function prPeopleChoices(items: PrRow[] | null | undefined, chosen: string[] | null | undefined = []): PersonChoice[] {
  const byLogin = new Map<string, PersonChoice>();
  for (const pr of items || []) {
    const login = pr.author || 'ghost';
    const entry = byLogin.get(login) || { login, count: 0, avatar: null, you: false };
    entry.count++;
    if (pr.viewerDidAuthor) entry.you = true;
    if (!entry.avatar && pr.authorAvatar) entry.avatar = pr.authorAvatar;
    byLogin.set(login, entry);
  }
  for (const login of chosen || []) if (!byLogin.has(login)) byLogin.set(login, { login, count: 0, avatar: null, you: false });
  return [...byLogin.values()].sort((a, b) => Number(b.you) - Number(a.you) || b.count - a.count || a.login.localeCompare(b.login));
}

/** The People button's words: Everyone, one or two names, or how many people. */
export function prPeopleLabel(people: string[] | null | undefined): string {
  const list = people || [];
  if (!list.length) return 'Everyone';
  if (list.length <= 2) return list.join(', ');
  return `${list.length} people`;
}

/** The people chosen with `login` added or taken off; none chosen is everyone. */
export function prTogglePerson(people: string[] | null | undefined, login: string): string[] {
  const list = people || [];
  return list.includes(login) ? list.filter((l) => l !== login) : [...list, login];
}

export function prByPeople(pr: PrRow, people: string[] | null | undefined): boolean {
  return !people || !people.length || people.includes(pr.author || 'ghost');
}

// --- Prompt ---

export type PromptKind = 'numbers' | 'titles';
export const PR_PROMPTS: ReadonlyArray<readonly [PromptKind, string]> = [
  ['numbers', 'Numbers'],
  ['titles', 'Numbers and titles'],
];

export type PromptRepo = { nameWithOwner?: string | null; url?: string | null };

/** What gh's --repo takes: OWNER/REPO on github.com, HOST/OWNER/REPO elsewhere. */
export function prRepoRef(repo: PromptRepo | null | undefined): string {
  const name = repo?.nameWithOwner || '';
  let host = 'github.com';
  try {
    host = new URL(repo?.url || '').host || host;
  } catch {
    /* no URL: github.com */
  }
  return host === 'github.com' ? name : `${host}/${name}`;
}

/**
 * A prompt, in English, for an agent to read the pull requests shown, through
 * the GitHub CLI: their numbers (`numbers`) or their numbers and titles
 * (`titles`). Empty without pull requests.
 */
export function prPromptText(kind: string, prs: Array<PrRow | null | undefined> | null | undefined, repo: PromptRepo | null | undefined): string {
  const list = (prs || []).filter((pr): pr is PrRow & { number: number } => !!pr && Number.isInteger(pr.number));
  if (!list.length) return '';
  const ref = prRepoRef(repo);
  const these = list.length === 1 ? 'this pull request' : `these ${list.length} pull requests`;
  const where = ref ? ` in ${ref}` : '';
  const head = kind === 'titles' ? `Get the information about ${these}${where} on GitHub:\n${list.map((pr) => `- #${pr.number} ${String(pr.title || '').trim()}`.trimEnd()).join('\n')}` : `Get the information about ${these}${where} on GitHub: ${list.map((pr) => `#${pr.number}`).join(', ')}.`;
  const repoArg = ref ? ` --repo ${ref}` : '';
  const each = list.length === 1 ? 'Read with the GitHub CLI' : 'For each one, read with the GitHub CLI';
  return `${head}

${each}:
- its title, state, author, branches, description, reviews and comments: gh pr view <number>${repoArg} --comments
- its changed files: gh pr diff <number>${repoArg} --name-only
- its checks: gh pr checks <number>${repoArg}
`;
}
