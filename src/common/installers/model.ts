// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The installers of the Commands palette: links to tools an agent can install
// (a skill, a plugin, a framework), each with a description and a category.
// The ones that come with the app are default-installers.json; what the user
// adds or changes is in the database (src/main/installers/store.ts).
//
// Here: what an entry may hold, how it is named, the categories, the search.
// The prompt and the settings are prompt.ts's, the file of a list list-file.ts's.

/** What the user writes of an entry, and what a file of installers has. */
export interface InstallerFields {
  url: string;
  description: string;
  category: string;
}

/** Where an entry comes from: the app, the app but changed by the user, or the user. */
export type InstallerOrigin = 'default' | 'changed' | 'own';

export interface Installer extends InstallerFields {
  id: string;
  origin: InstallerOrigin;
}

export type CheckedInstaller = { ok: true; fields: InstallerFields } | { ok: false; error: string };

export const MAX_URL = 500;
export const MAX_DESCRIPTION = 2000;
export const MAX_CATEGORY = 40;

/** Sites where the first two parts of a path are an owner and a repository. */
const CODE_HOSTS = new Set(['github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org']);

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const hostOf = (url: URL): string => url.hostname.replace(/^www\./, '');
// eslint-disable-next-line no-control-regex -- control characters are what it takes out
const withoutControls = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '');

/** Why a text cannot be an entry's link, or null when it can. */
function urlError(url: string): string | null {
  if (!url) return 'Write the link of the tool.';
  if (/\s/.test(url)) return 'Write one link only, with no spaces.';
  if (url.length > MAX_URL) return `The link is longer than ${MAX_URL} characters.`;
  if (!URL.canParse(url) || !url.toLowerCase().startsWith('https://')) return 'The link must start with https://';
  const { username, password } = new URL(url);
  return username || password ? 'The link must have no user name or password in it.' : null;
}

/** An entry as it will be kept, or what is wrong with it. */
export function checkInstaller(value: unknown): CheckedInstaller {
  const given = (value ?? {}) as Partial<Record<keyof InstallerFields, unknown>>;
  const url = textOf(given.url).trim();
  const description = withoutControls(textOf(given.description)).trim();
  const category = textOf(given.category).replace(/\s+/g, ' ').trim();
  const wrongUrl = urlError(url);
  if (wrongUrl) return { ok: false, error: wrongUrl };
  if (!description) return { ok: false, error: 'Write a description.' };
  if (description.length > MAX_DESCRIPTION) return { ok: false, error: `The description is longer than ${MAX_DESCRIPTION} characters.` };
  if (!category) return { ok: false, error: 'Choose a category.' };
  if (category.length > MAX_CATEGORY) return { ok: false, error: `The category is longer than ${MAX_CATEGORY} characters.` };
  return { ok: true, fields: { url, description, category } };
}

/** The parts of a link's path, without the `.git` of a repository. */
const partsOf = (url: URL): string[] =>
  url.pathname
    .split('/')
    .filter(Boolean)
    .map((part, at, all) => (at === all.length - 1 ? part.replace(/\.git$/, '') : part));

/** What two links to the same place have in common: GitHub ignores case, and a `.git` or a `/` at the end says nothing. */
export function urlKey(url: string): string {
  const parsed = new URL(url);
  const host = hostOf(parsed);
  const place = partsOf(parsed).join('/') + parsed.search + parsed.hash;
  return `${host}/` + (host === 'github.com' ? place.toLowerCase() : place);
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** The name an entry has in the list, from its link: the repository and its owner, or the page and its site. */
export function nameOf(url: string): { name: string; owner: string } {
  const parsed = new URL(url);
  const host = hostOf(parsed);
  const parts = partsOf(parsed).map(decoded);
  const name = parts.at(-1);
  if (name === undefined) return { name: host, owner: '' };
  if (!CODE_HOSTS.has(host) || parts.length === 1) return { name, owner: host };
  return { name, owner: parts.slice(0, parts.length === 2 ? 1 : 2).join('/') };
}

const sameText = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The categories in use, each once whatever its case, in alphabetical order. */
export function categoriesOf(installers: readonly InstallerFields[]): string[] {
  const found: string[] = [];
  for (const { category } of installers) if (!found.some((known) => sameText(known, category))) found.push(category);
  return found.sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

/** A category typed by hand, spelled as the one already there, if any. */
export function adoptCategory(category: string, installers: readonly InstallerFields[]): string {
  return installers.find((known) => sameText(known.category, category))?.category ?? category;
}

/** How well an entry answers a search: 0 is best, -1 not at all. */
function rank(installer: InstallerFields, query: string): number {
  const { name, owner } = nameOf(installer.url);
  const title = name.toLowerCase();
  if (title.startsWith(query)) return 0;
  if (title.includes(query)) return 1;
  if (`${owner} ${installer.category}`.toLowerCase().includes(query)) return 2;
  const all = `${title} ${owner} ${installer.category} ${installer.description}`.toLowerCase();
  return query.split(/\s+/).every((word) => all.includes(word)) ? 3 : -1;
}

/** The entries of the chosen categories (null: all) that answer `query`, the best first. */
export function searchInstallers<T extends InstallerFields>(installers: readonly T[], query: string, categories: readonly string[] | null): T[] {
  const shown = installers.filter(({ category }) => categories === null || categories.some((chosen) => sameText(chosen, category)));
  const wanted = query.trim().toLowerCase();
  if (!wanted) return shown;
  return shown
    .map((installer) => ({ installer, at: rank(installer, wanted) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at)
    .map(({ installer }) => installer);
}
