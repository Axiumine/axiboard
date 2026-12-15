// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The button to a repository's page (repo-web-link.ts) and its installation (island.ts), over real buttons in the DOM:
// hidden until the page is known, one question per folder while the answer is fresh, a failing question keeps what
// was known, and the placing of the button beside a folder's name.
// Run: npx vitest run src/renderer/views/project-env/repo-web-link.coverage.test.tsx
import { queryOf, setHtml } from '../../../../testing/test-dom';
import { must } from '../../../../testing/must';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createRepoWebLinks, pageRepoWebLinks } from './repo-web-link';
import type { RepoWebLinkDeps } from './repo-web-link';
import { installRepoWebLinks, repoWebLinks } from './island';

const FOLDER = '/work/demo-app';
const PAGE = 'https://example.test/acme/demo-app';

type Answer = { ok?: boolean; url?: string | null } | null;

function setup(answer: (folder: string) => Answer | Promise<Answer> = () => ({ ok: true, url: PAGE })) {
  const clock = { now: 1_000_000 };
  const asked: string[] = [];
  const opened: string[] = [];
  const deps: RepoWebLinkDeps = {
    now: () => clock.now,
    getFolderRepoUrl: async folder => { asked.push(folder); return answer(folder); },
    openExternal: url => { opened.push(url); },
    globe: size => `<i class="globe-${size}"></i>`,
    buttons: () => document.querySelectorAll<HTMLElement>('.repo-web-link') as unknown as ReturnType<RepoWebLinkDeps['buttons']>,
    escapeAttr: text => text.replace(/"/g, '&quot;'),
  };
  return { links: createRepoWebLinks(deps), clock, asked, opened };
}

const mountButton = (links: ReturnType<typeof setup>['links'], folder = FOLDER): HTMLButtonElement => {
  setHtml(document.body, `<div id="root">${links.repoWebLinkHtml(folder)}</div>`);
  return queryOf(document, '.repo-web-link', HTMLButtonElement);
};

beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { delete (window as unknown as { api?: unknown }).api; });

describe('the button', () => {
  test('is hidden until the page is known, then opens it without reaching the header', async () => {
    const { links, opened } = setup();
    const button = mountButton(links);
    expect(button.hidden).toBe(true);
    expect(links.repoWebLinkTitle(null)).toBe('');
    links.bindRepoWebLinks(document.getElementById('root'));
    await links.loadRepoWebLink(FOLDER);
    expect(button.hidden).toBe(false);
    expect(button.title).toBe(`Open ${PAGE} in the browser`);
    const reached = vi.fn();
    must(document.getElementById('root')).addEventListener('click', reached);
    button.click();
    expect(opened).toEqual([PAGE]);
    expect(reached).not.toHaveBeenCalled();
    expect(links.repoWebLinkHtml(FOLDER)).not.toMatch(/ hidden>/);
  });

  test('stays hidden for a folder without a page and a click opens nothing', async () => {
    const { links, opened } = setup(() => ({ ok: true, url: null }));
    const button = mountButton(links);
    links.bindRepoWebLinks(document.getElementById('root'));
    await links.loadRepoWebLink(FOLDER);
    expect(button.hidden).toBe(true);
    button.click();
    expect(opened).toEqual([]);
  });

  test('a refusal or a missing answer keeps what was known, a thrown question too', async () => {
    let answer: () => Answer | Promise<Answer> = () => ({ ok: true, url: PAGE });
    const { links, clock } = setup(() => answer());
    const button = mountButton(links);
    await links.loadRepoWebLink(FOLDER);
    for (const next of [() => ({ ok: false }), () => null, () => Promise.reject(new Error('gone'))]) {
      answer = next;
      clock.now += 31_000;
      await links.loadRepoWebLink(FOLDER);
      links.paintRepoWebLink(button as unknown as Parameters<typeof links.paintRepoWebLink>[0]);
      expect(button.hidden).toBe(false);
    }
  });

  test('a folder is asked for once while the answer is fresh and again when it is old', async () => {
    const { links, asked, clock } = setup();
    const first = links.loadRepoWebLink(FOLDER);
    expect(links.loadRepoWebLink(FOLDER)).toBe(first);
    await first;
    await links.loadRepoWebLink(FOLDER);
    expect(asked).toEqual([FOLDER]);
    clock.now += 31_000;
    await links.loadRepoWebLink(FOLDER);
    expect(asked).toEqual([FOLDER, FOLDER]);
  });

  test('binding nothing, or a root with a button of no folder, does nothing wrong', () => {
    const { links, asked } = setup();
    expect(() => links.bindRepoWebLinks(null)).not.toThrow();
    expect(() => links.bindRepoWebLinks(undefined)).not.toThrow();
    setHtml(document.body, '<div id="root"><button class="repo-web-link"></button></div>');
    links.bindRepoWebLinks(document.getElementById('root'));
    expect(asked).toEqual(['']);
  });
});

describe('placing the button', () => {
  const name = (): Element => must(document.querySelector('.name'));
  const header = (): void => { setHtml(document.body, '<div id="head"><span class="name">demo</span></div>'); };

  test('puts it right after the name, once, and swaps it when the folder changes', () => {
    const { links } = setup();
    header();
    links.placeRepoWebLink(name(), FOLDER);
    links.placeRepoWebLink(name(), FOLDER);
    expect(document.querySelectorAll('.repo-web-link')).toHaveLength(1);
    expect(must(name().nextElementSibling).classList.contains('repo-web-link')).toBe(true);
    links.placeRepoWebLink(name(), '/other');
    expect(document.querySelectorAll('.repo-web-link')).toHaveLength(1);
    expect(must(document.querySelector('.repo-web-link')).getAttribute('data-repo-path')).toBe('/other');
    links.placeRepoWebLink(name(), '');
    expect(document.querySelector('.repo-web-link')).toBeNull();
  });

  test('does nothing for a missing name or one without a parent', () => {
    const { links } = setup();
    expect(() => links.placeRepoWebLink(null, FOLDER)).not.toThrow();
    expect(() => links.placeRepoWebLink(document.createElement('span'), FOLDER)).not.toThrow();
  });
});

describe('the page\'s own', () => {
  test('reads its window.api, buttons and clock when called, and island.ts hands it out once installed', async () => {
    expect(() => repoWebLinks()).toThrow(ReferenceError);
    const api = { getFolderRepoUrl: vi.fn(() => Promise.resolve({ ok: true, url: PAGE })), openExternal: vi.fn() };
    (window as unknown as { api: unknown }).api = api;
    installRepoWebLinks();
    const links = repoWebLinks();
    setHtml(document.body, `<div id="root">${links.repoWebLinkHtml(FOLDER)}</div>`);
    expect(must(document.querySelector('.repo-web-link svg, .repo-web-link')).innerHTML).not.toBe('');
    links.bindRepoWebLinks(document.getElementById('root'));
    await links.loadRepoWebLink(FOLDER);
    expect(api.getFolderRepoUrl).toHaveBeenCalledWith(FOLDER);
    queryOf(document, '.repo-web-link', HTMLButtonElement).click();
    expect(api.openExternal).toHaveBeenCalledWith(PAGE);
    expect(pageRepoWebLinks().repoWebLinkTitle(PAGE)).toBe(`Open ${PAGE} in the browser`);
  });
});
