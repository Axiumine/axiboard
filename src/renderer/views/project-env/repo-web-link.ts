// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// repo-web-link.ts — the button beside a repository's name that opens its page
// (on GitHub, GitLab or whichever host its remote is on) in the browser: on the
// folder chips of a project's page (projects-view.js) and beside the name of a
// folder's group in the Session Overview (session-overview-groups.js). It shows
// only for a folder whose repository has such a page (repo-web-url.js, in the
// main process). The legacy views draw it as markup and call the functions the
// islands bundle publishes: repoWebLinkHtml, bindRepoWebLinks, placeRepoWebLink.

import { escapeAttr } from '../../ui/utils';
import { ICONS } from '../../ui/icons';

/**
 * A page is asked for again, at the next draw of its folder, once it is this
 * old: a remote added or changed meanwhile is picked up.
 */
const REPO_WEB_LINK_TTL_MS = 30 * 1000;

type Entry = { at: number; url: string | null; request: Promise<void> | null };

/** What the button needs from its page, read when called (the islands bundle passes the window's own). */
export interface RepoWebLinkDeps {
  now(): number;
  getFolderRepoUrl(folderPath: string): Promise<{ ok?: boolean; url?: string | null } | null>;
  openExternal(url: string): void;
  globe(size: number): string;
  buttons(): Iterable<HTMLElement>;
  escapeAttr(text: string): string;
}

/** One cache of pages (folder path -> { at, url, request }) and what reads and draws from it. */
interface Links {
  readonly deps: RepoWebLinkDeps;
  readonly pages: Map<string, Entry>;
}

function repoWebLinkTitle(url: string | null): string {
  return url ? `Open ${url} in the browser` : '';
}

/** The button's markup for a folder, as far as its page is known: hidden until there is one. */
function repoWebLinkHtml({ deps, pages }: Links, folderPath: string): string {
  const url = pages.get(folderPath)?.url || '';
  return `<button type="button" class="repo-web-link" data-repo-path="${deps.escapeAttr(folderPath)}" title="${deps.escapeAttr(repoWebLinkTitle(url))}" aria-label="Open the repository's page in the browser"${url ? '' : ' hidden'}>${deps.globe(12)}</button>`;
}

function paintRepoWebLink({ pages }: Links, button: HTMLElement): void {
  const url = pages.get(button.dataset.repoPath || '')?.url || '';
  button.hidden = !url;
  button.title = repoWebLinkTitle(url);
}

/** Asks for a folder's page, unless it was asked lately, then updates the folder's buttons. */
function loadRepoWebLink(links: Links, folderPath: string): Promise<void> {
  const { deps, pages } = links;
  const known = pages.get(folderPath);
  if (known?.request) return known.request;
  if (known && deps.now() - known.at < REPO_WEB_LINK_TTL_MS) return Promise.resolve();
  const entry: Entry = { at: 0, url: known?.url || null, request: null };
  pages.set(folderPath, entry);
  const answered = (url: string | null) => {
    Object.assign(entry, { at: deps.now(), url, request: null });
    for (const button of deps.buttons()) {
      if (button.dataset.repoPath === folderPath) paintRepoWebLink(links, button);
    }
  };
  // A question that fails keeps what was known.
  entry.request = deps.getFolderRepoUrl(folderPath).then(
    (result) => answered(result?.ok ? (result.url ?? null) : entry.url),
    () => answered(entry.url),
  );
  return entry.request;
}

type Root = { querySelectorAll<E extends Element>(selector: string): Iterable<E> } | null | undefined;

/** Wires the buttons under `root`, which was just drawn, and fills in their pages. */
function bindRepoWebLinks(links: Links, root: Root): void {
  for (const button of root?.querySelectorAll<HTMLElement>('.repo-web-link') || []) {
    const folderPath = button.dataset.repoPath || '';
    // The button sits in headers that do something of their own on a click.
    button.onclick = (event) => {
      event.stopPropagation();
      const url = links.pages.get(folderPath)?.url;
      if (url) links.deps.openExternal(url);
    };
    paintRepoWebLink(links, button);
    void loadRepoWebLink(links, folderPath);
  }
}

/** The button of `folderPath` right after `name`, in its parent; with no path, none. Safe to call on every draw. */
function placeRepoWebLink(links: Links, name: Element | null | undefined, folderPath: string): void {
  const parent = name?.parentElement;
  if (!name || !parent) return;
  let button = parent.querySelector<HTMLElement>('.repo-web-link');
  if (button && button.dataset.repoPath !== folderPath) {
    button.remove();
    button = null;
  }
  if (!folderPath) return;
  // eslint-disable-next-line no-unsanitized/method -- repoWebLinkHtml escapes the folder and the address; the rest is this module's own markup and icon
  if (!button) name.insertAdjacentHTML('afterend', repoWebLinkHtml(links, folderPath));
  bindRepoWebLinks(links, parent);
}

/** The button's functions over one cache of pages. */
export function createRepoWebLinks(deps: RepoWebLinkDeps) {
  const links: Links = { deps, pages: new Map() };
  return {
    repoWebLinkTitle,
    repoWebLinkHtml: (folderPath: string): string => repoWebLinkHtml(links, folderPath),
    paintRepoWebLink: (button: HTMLElement): void => paintRepoWebLink(links, button),
    loadRepoWebLink: (folderPath: string): Promise<void> => loadRepoWebLink(links, folderPath),
    bindRepoWebLinks: (root: Root): void => bindRepoWebLinks(links, root),
    placeRepoWebLink: (name: Element | null | undefined, folderPath: string): void => placeRepoWebLink(links, name, folderPath),
  };
}

/** The page's own: its window.api, buttons and clock, read when called (the icons are ui/icons.ts's). */
export function pageRepoWebLinks() {
  return createRepoWebLinks({
    now: () => Date.now(),
    getFolderRepoUrl: (folderPath) => window.api.getFolderRepoUrl(folderPath),
    openExternal: (url) => {
      void window.api.openExternal(url);
    },
    globe: (size) => ICONS.globe(size),
    buttons: () => document.querySelectorAll<HTMLElement>('.repo-web-link'),
    escapeAttr,
  });
}
