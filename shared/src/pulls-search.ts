// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search of a list of pull requests, its People filter and its Prompt menu, for the desktop's view, the phone app
// and the terminal. Shared: no DOM, no Node.
//
// The search takes words, and every word must be found in a pull request: in
// its title, its number (#12), its description, its comments, or the path of
// one of its changed files. Never in its code. A word with * or ? is a pattern
// for the files: *.sql finds the pull requests that change a .sql file. A
// pattern without a slash is matched against a file's name, one with a slash
// against the end of its path (a leading / against the whole path), and **
// crosses folders. "Quotes" keep words together. Case is ignored.

import { textOf } from './text-of';

/** What was sent where a text is asked, as a text: nothing for what is empty-handed. */
const textOr = (value: unknown): string => textOf(value || '');

/** The same, where 0 and false are said. */
const textIfAny = (value: unknown): string => textOf(value ?? '');

// How many pull requests' texts one request reads, and how many such requests go at once for a repository.
const PR_TEXTS_BATCH = 20;
const PR_TEXTS_PARALLEL = 2;
/** With the search or People on, a page of closed and merged ones holds this many. */
const PR_NARROWED_PAGE_SIZE = 100;

// --- The search ---

type TextTerm = { kind: 'text'; text: string; lower: string; number: number | null };
type GlobTerm = { kind: 'glob'; text: string; re: RegExp; path: boolean; anchored: boolean };
type SearchTerm = TextTerm | GlobTerm;
type Search = { raw: string; terms: SearchTerm[] };
/** A search that may be absent (a view without one). */
type MaybeSearch = Search | null | undefined;

type SearchWhere = { title: boolean; body: boolean; comments: number; files: string[] };
/** Where a search found its words beyond the title (prSearchMatch). */
type WhereLike = Partial<SearchWhere> & Pick<SearchWhere, 'files'>;
type SearchMatch = { match: boolean | null; where: SearchWhere };

/** What GitHub gave for a pull request's texts (pull-request-search.js in main). */
type PrTexts = { number?: number; updatedAt?: string | null; body?: string | null; comments?: unknown[] | null; files?: string[] | null; truncated?: boolean };
type PrRow = {
  number?: number;
  title?: string | null;
  updatedAt?: string | null;
  author?: string | null;
  authorAvatar?: string | null;
  viewerDidAuthor?: boolean;
};

/** A glob as a RegExp over a name or a path: * and ? stay in one folder, ** crosses them. */
function prGlobRegExp(pattern: unknown): RegExp {
  let out = '';
  const text = textOr(pattern);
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
  // eslint-disable-next-line security/detect-non-literal-regexp -- every character of the pattern is escaped above, * and ? give fixed pieces
  return new RegExp(`^${out}$`, 'i');
}

/** The term a word of the search is: a pattern for the files, or a text (a quoted one is always a text). */
function searchTerm(value: string, quoted: boolean): SearchTerm {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one character tested at a time, with nothing repeated
  if (!quoted && /[*?]/.test(value)) {
    const anchored = value.startsWith('/');
    const pattern = anchored ? value.slice(1) : value;
    return { kind: 'glob', text: value, re: prGlobRegExp(pattern), path: pattern.includes('/'), anchored };
  }
  const number = /^#(\d+)$/.exec(value);
  return { kind: 'text', text: value, lower: value.toLowerCase(), number: number ? Number(number[1]) : null };
}

/** The search box's text as terms. */
function prParseSearch(text: unknown): Search {
  const raw = textOr(text).trim();
  const terms: SearchTerm[] = [];
  const seen = new Set<string>();
  const re = /"([^"]*)"?|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const quoted = m[1] !== undefined;
    const value = textOr(quoted ? m[1] : m[2]).trim();
    const key = `${quoted ? 'q' : 'w'}:${value.toLowerCase()}`;
    if (!value || seen.has(key)) continue;
    seen.add(key);
    terms.push(searchTerm(value, quoted));
  }
  return { raw, terms };
}

/** True when a file's path answers a pattern term. */
function prGlobMatches(term: GlobTerm, filePath: unknown): boolean {
  const p = textOr(filePath);
  if (!term.path) return term.re.test(p.slice(p.lastIndexOf('/') + 1));
  if (term.re.test(p)) return true;
  if (term.anchored) return false;
  for (let i = p.indexOf('/'); i !== -1; i = p.indexOf('/', i + 1)) {
    if (term.re.test(p.slice(i + 1))) return true;
  }
  return false;
}

/** A pull request's words as a search reads them: in lower case, but the paths. */
type Searched = { number: number | undefined; title: string; body: string; comments: string[]; files: string[] };
/** What the words of a search have found so far. */
type Found = { where: SearchWhere; comments: Set<number>; files: Set<string> };

function searched(pr: PrRow, texts: PrTexts | null | undefined): Searched {
  const title = textOr(pr.title).toLowerCase();
  const body = texts ? textOr(texts.body).toLowerCase() : '';
  const comments = texts ? (texts.comments || []).map((c) => String(c).toLowerCase()) : [];
  const files = texts ? texts.files || [] : [];
  return { number: pr.number, title, body, comments, files };
}

/** The paths a pattern answers, noted in `found`; true when there is one. */
function findPattern(term: GlobTerm, pull: Searched, found: Found): boolean {
  let hit = false;
  for (const f of pull.files)
    if (prGlobMatches(term, f)) {
      found.files.add(f);
      hit = true;
    }
  return hit;
}

/** Where a word is (the number, the title, the description, the comments, the paths), noted in `found`; true when it is anywhere. */
function findWord(term: TextTerm, pull: Searched, found: Found): boolean {
  let hit = term.number !== null && term.number === pull.number;
  if (pull.title.includes(term.lower)) {
    found.where.title = true;
    hit = true;
  }
  if (pull.body.includes(term.lower)) {
    found.where.body = true;
    hit = true;
  }
  pull.comments.forEach((c, i) => {
    if (c.includes(term.lower)) {
      found.comments.add(i);
      hit = true;
    }
  });
  for (const f of pull.files)
    if (f.toLowerCase().includes(term.lower)) {
      found.files.add(f);
      hit = true;
    }
  return hit;
}

/**
 * Whether a pull request answers the search, and where: { match, where }.
 * `match` is true, false, or null while its texts have not come and its title
 * alone does not answer every word. `where` is { title, body, comments (how
 * many), files (the paths found) }.
 */
function prSearchMatch(pr: PrRow, texts: PrTexts | null | undefined, search: MaybeSearch): SearchMatch {
  const where: SearchWhere = { title: false, body: false, comments: 0, files: [] };
  if (!search || !search.terms.length) return { match: true, where };
  const pull = searched(pr, texts);
  const found: Found = { where, comments: new Set(), files: new Set() };
  let missing = false;
  for (const term of search.terms) {
    const hit = term.kind === 'glob' ? findPattern(term, pull, found) : findWord(term, pull, found);
    if (!hit) missing = true;
  }
  where.comments = found.comments.size;
  where.files = [...found.files];
  if (!missing) return { match: true, where };
  return { match: texts ? false : null, where };
}

/** The texts read for a pull request are behind it when GitHub has changed it since. */
function prTextsStale(texts: PrTexts | null | undefined, pr: PrRow): boolean {
  if (!texts) return true;
  if (!pr.updatedAt || !texts.updatedAt) return false;
  return textOr(texts.updatedAt) < textOr(pr.updatedAt);
}

/** "description, 2 comments and 3 files": where the words were found beyond the title. */
function prSearchWhereText(where: Partial<SearchWhere> | null | undefined): string {
  if (!where) return '';
  const parts: string[] = [];
  if (where.body) parts.push('description');
  if (where.comments) parts.push(`${where.comments} comment${where.comments === 1 ? '' : 's'}`);
  if (where.files && where.files.length) parts.push(`${where.files.length} file${where.files.length === 1 ? '' : 's'}`);
  if (parts.length < 2) return parts[0] || '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Where the search's words are in `text`, as [start, end] ranges, merged and in order. */
function prSearchRanges(text: unknown, search: MaybeSearch): Array<[number, number]> {
  const words = (search?.terms || [])
    .filter((t): t is TextTerm => t.kind === 'text')
    .map((t) => t.lower)
    .filter(Boolean);
  if (!words.length) return [];
  const lower = textOr(text).toLowerCase();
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
function prMarkPieces(text: unknown, search: MaybeSearch, { whole = false }: { whole?: boolean } = {}): Array<{ text: string; hit: boolean }> {
  const value = textIfAny(text);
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

/** True when a file's path is one the search found: a pattern answers it, or a word is in it. */
function prFileHit(filePath: unknown, search: MaybeSearch): boolean {
  if (!search || !search.terms.length) return false;
  const lower = textOr(filePath).toLowerCase();
  return search.terms.some((t) => (t.kind === 'glob' ? prGlobMatches(t, filePath) : lower.includes(t.lower)));
}

/** The texts that came, by number, and the pull requests GitHub did not give them for. */
type TextsRead = { map: ReadonlyMap<number, PrTexts>; failed: ReadonlySet<number> };

/** Of `candidates`, those the search finds and where, and how many of their texts have come and are still to come. */
function prSearchIn<Row extends PrRow & { number: number }>(candidates: readonly Row[], texts: TextsRead, search: Search): { items: Row[]; where: Map<number, SearchWhere>; read: number; unread: number } {
  const where = new Map<number, SearchWhere>();
  const items: Row[] = [];
  let read = 0;
  let unread = 0;
  for (const pr of candidates) {
    const known = texts.map.get(pr.number) || null;
    if (known) read++;
    else if (!texts.failed.has(pr.number)) unread++;
    const result = prSearchMatch(pr, known, search);
    if (result.match) {
      items.push(pr);
      where.set(pr.number, result.where);
    }
  }
  return { items, where, read, unread };
}

// --- People ---

type PersonChoice = { login: string; count: number; avatar: string | null; you: boolean };

/** One more pull request of its author. */
function countAuthor(byLogin: Map<string, PersonChoice>, pr: PrRow): void {
  const login = pr.author || 'ghost';
  const entry = byLogin.get(login) || { login, count: 0, avatar: null, you: false };
  entry.count++;
  if (pr.viewerDidAuthor) entry.you = true;
  if (!entry.avatar && pr.authorAvatar) entry.avatar = pr.authorAvatar;
  byLogin.set(login, entry);
}

/**
 * The People filter's choices: every author among `items`, with how many of
 * them each wrote, the account's own first, then the busiest; anyone chosen
 * and not among them stays, with 0, so they can be taken off.
 */
function prPeopleChoices(items: PrRow[] | null | undefined, chosen: string[] | null | undefined = []): PersonChoice[] {
  const byLogin = new Map<string, PersonChoice>();
  for (const pr of items || []) countAuthor(byLogin, pr);
  for (const login of chosen || []) if (!byLogin.has(login)) byLogin.set(login, { login, count: 0, avatar: null, you: false });
  return [...byLogin.values()].sort((a, b) => Number(b.you) - Number(a.you) || b.count - a.count || a.login.localeCompare(b.login));
}

/** The People button's words: Everyone, one or two names, or how many people. */
function prPeopleLabel(people: string[] | null | undefined): string {
  const list = people || [];
  if (!list.length) return 'Everyone';
  if (list.length <= 2) return list.join(', ');
  return `${list.length} people`;
}

/** The people chosen with `login` added or taken off; none chosen is everyone. */
function prTogglePerson(people: string[] | null | undefined, login: string): string[] {
  const list = people || [];
  return list.includes(login) ? list.filter((l) => l !== login) : [...list, login];
}

function prByPeople(pr: PrRow, people: string[] | null | undefined): boolean {
  return !people || !people.length || people.includes(pr.author || 'ghost');
}

// --- Prompt ---

type PromptKind = 'numbers' | 'titles';
const PR_PROMPTS: ReadonlyArray<readonly [PromptKind, string]> = [
  ['numbers', 'Numbers'],
  ['titles', 'Numbers and titles'],
];

type PromptRepo = { nameWithOwner?: string | null; url?: string | null };

/** What gh's --repo takes: OWNER/REPO on github.com, HOST/OWNER/REPO elsewhere. */
function prRepoRef(repo: PromptRepo | null | undefined): string {
  const name = repo?.nameWithOwner || '';
  // No address, or one with no host: github.com.
  const host = /^https?:\/\/([^/?#]+)/i.exec(repo?.url || '')?.[1]?.toLowerCase() ?? 'github.com';
  return host === 'github.com' ? name : `${host}/${name}`;
}

/** A prompt's first line: the pull requests by number, or (`titles`) each on a line with its title. */
function promptHead(kind: string, list: Array<PrRow & { number: number }>, subject: string): string {
  if (kind !== 'titles') {
    const numbers = list.map((pr) => `#${pr.number}`);
    return `Get the information about ${subject} on GitHub: ${numbers.join(', ')}.`;
  }
  const lines = list.map((pr) => `- #${pr.number} ${textOr(pr.title).trim()}`.trimEnd());
  return `Get the information about ${subject} on GitHub:\n${lines.join('\n')}`;
}

/**
 * A prompt, in English, for an agent to read the pull requests shown, through
 * the GitHub CLI: their numbers (`numbers`) or their numbers and titles
 * (`titles`). Empty without pull requests.
 */
function prPromptText(kind: string, prs: Array<PrRow | null | undefined> | null | undefined, repo: PromptRepo | null | undefined): string {
  const list = (prs || []).filter((pr): pr is PrRow & { number: number } => !!pr && Number.isInteger(pr.number));
  if (!list.length) return '';
  const ref = prRepoRef(repo);
  const these = list.length === 1 ? 'this pull request' : `these ${list.length} pull requests`;
  const where = ref ? ` in ${ref}` : '';
  const head = promptHead(kind, list, `${these}${where}`);
  const repoArg = ref ? ` --repo ${ref}` : '';
  const each = list.length === 1 ? 'Read with the GitHub CLI' : 'For each one, read with the GitHub CLI';
  return `${head}

${each}:
- its title, state, author, branches, description, reviews and comments: gh pr view <number>${repoArg} --comments
- its changed files: gh pr diff <number>${repoArg} --name-only
- its checks: gh pr checks <number>${repoArg}
`;
}

/** What get-pull-request-texts answers. */
type PrTextsAnswer = { ok?: boolean; error?: string; code?: string; items?: (PrTexts & { number: number })[] };

/** The prompt of several repositories: the one of each, with its own repository named, one after the other. */
function prGroupedPrompt(kind: string, groups: readonly { repo: PromptRepo | undefined; prs: Array<PrRow | null | undefined> }[]): string {
  return groups
    .map((group) => prPromptText(kind, group.prs, group.repo))
    .filter(Boolean)
    .join('\n');
}

/** The line of a search over what has been read: what could not be searched, how far the reading is, or how many match. */
function prSearchStatusText({ failed, error, read, unread, total, matching }: { failed: number; error: string; read: number; unread: number; total: number; matching: number }): string {
  const words = (count: number): string => `${count} pull request${count === 1 ? '' : 's'}`;
  if (failed && error) return `${words(failed)} could not be searched: ${error}`;
  if (unread) return `Searching descriptions, comments and files: ${read} of ${total} read`;
  return `${matching} of ${words(total)} match`;
}

/** What is said where no pull request shows, narrowed by people or a search: "No open pull requests by ann matching “x”". */
function prNarrowedText(nothing: string, people: readonly string[], search: string): string {
  const who = people.length > 1 ? `${people.slice(0, -1).join(', ')} or ${people.slice(-1).join('')}` : people.join('');
  const by = who ? ` by ${who}` : '';
  const matching = search.trim() ? ` matching “${search.trim()}”` : '';
  return `${nothing}${by}${matching}`;
}

export {
  prGlobRegExp,
  prParseSearch,
  prGlobMatches,
  prSearchMatch,
  prTextsStale,
  prSearchWhereText,
  prSearchRanges,
  prMarkPieces,
  prFileHit,
  prSearchIn,
  prPeopleChoices,
  prPeopleLabel,
  prTogglePerson,
  prByPeople,
  PR_PROMPTS,
  prRepoRef,
  prPromptText,
  PR_TEXTS_BATCH,
  PR_TEXTS_PARALLEL,
  PR_NARROWED_PAGE_SIZE,
  prGroupedPrompt,
  prSearchStatusText,
  prNarrowedText,
};
export type { TextTerm, GlobTerm, SearchTerm, Search, MaybeSearch, SearchWhere, WhereLike, SearchMatch, PrTexts, TextsRead, PrRow, PersonChoice, PromptKind, PromptRepo, PrTextsAnswer };
