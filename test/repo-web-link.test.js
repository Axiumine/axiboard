// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The button to a repository's page (src/renderer/views/project-env/repo-web-link.ts,
// once public/repo-web-link.js), over stubs, and the places that draw it.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (name) => fs.readFileSync(srcPaths.file(`public/${name}`), 'utf8');

const FOLDER = '/Users/demo/demo-app';
const PAGE = 'https://github.com/acme/demo-app';

function setup(answer = () => ({ ok: true, url: PAGE })) {
  const calls = { asked: [], opened: [] };
  const buttons = [];
  const clock = { now: 1_000_000 };
  // A cache of its own per test, over stubs, as each vm context had.
  const { createRepoWebLinks } = require('../src/renderer/views/project-env/repo-web-link.ts');
  const context = createRepoWebLinks({
    now: () => clock.now,
    escapeAttr: (text) => String(text).replace(/"/g, '&quot;'),
    globe: () => '<svg></svg>',
    buttons: () => buttons,
    getFolderRepoUrl: async (folder) => {
      calls.asked.push(folder);
      return answer(folder);
    },
    openExternal: (url) => calls.opened.push(url),
  });
  const button = (folder = FOLDER) => {
    const made = { dataset: { repoPath: folder }, hidden: true, title: '' };
    buttons.push(made);
    return made;
  };
  return { context, calls, button, clock };
}

const root = (list) => ({ querySelectorAll: () => list });

test('the button shows once the page is known, and opens it without reaching the header', async () => {
  const { context, calls, button } = setup();
  assert.match(context.repoWebLinkHtml(FOLDER), / hidden>/);
  const made = button();
  context.bindRepoWebLinks(root([made]));
  await context.loadRepoWebLink(FOLDER);
  assert.equal(made.hidden, false);
  assert.equal(made.title, `Open ${PAGE} in the browser`);
  let stopped = false;
  made.onclick({
    stopPropagation: () => {
      stopped = true;
    },
  });
  assert.ok(stopped);
  assert.deepEqual(calls.opened, [PAGE]);
  // Drawn again, it is there from the start.
  assert.doesNotMatch(context.repoWebLinkHtml(FOLDER), / hidden>/);
});

test('a folder without a page keeps its button hidden, and a click opens nothing', async () => {
  const { context, calls, button } = setup(() => ({ ok: true, url: null }));
  const made = button();
  context.bindRepoWebLinks(root([made]));
  await context.loadRepoWebLink(FOLDER);
  assert.equal(made.hidden, true);
  made.onclick({ stopPropagation() {} });
  assert.deepEqual(calls.opened, []);
});

test('a folder is asked for once while the answer is fresh', async () => {
  const { context, calls, clock } = setup();
  await Promise.all([context.loadRepoWebLink(FOLDER), context.loadRepoWebLink(FOLDER)]);
  await context.loadRepoWebLink(FOLDER);
  assert.deepEqual(calls.asked, [FOLDER]);
  clock.now += 31 * 1000;
  await context.loadRepoWebLink(FOLDER);
  assert.deepEqual(calls.asked, [FOLDER, FOLDER]);
});

test('a question that fails keeps the page already known', async () => {
  let fail = false;
  const { context, button, clock } = setup(() => {
    if (fail) throw new Error('gone');
    return { ok: true, url: PAGE };
  });
  await context.loadRepoWebLink(FOLDER);
  fail = true;
  clock.now += 31 * 1000;
  const made = button();
  await context.loadRepoWebLink(FOLDER);
  assert.equal(made.hidden, false);
});

test('the folder chips and the folder groups draw it', () => {
  // The project page is TypeScript now (R20b, views/project-page): the chips and their header, in the same words,
  // the guards being the optional page functions of shell-page.ts (`maybe`), which import them since R23e.
  const page = (name) => fs.readFileSync(srcPaths.file(`src/renderer/views/project-page/${name}`), 'utf8');
  assert.ok(page('markup-strings.ts').includes('maybe.repoWebLinkHtml ? maybe.repoWebLinkHtml(folder.path) :'));
  assert.ok(page('folder-git.tsx').includes('maybe.repoWebLinkHtml ? htmlElements(maybe.repoWebLinkHtml(folder.path)) : null'));
  assert.ok(page('overview-page.tsx').includes("maybe.bindRepoWebLinks?.(viewer.querySelector('.ws-chips'));"));
  assert.ok(page('shell-page.ts').includes('repoWebLinkHtml: (folderPath: string): string => repoWebLinks().repoWebLinkHtml(folderPath)'));
  assert.ok(page('shell-page.ts').includes('bindRepoWebLinks: (root: Element | null): void => repoWebLinks().bindRepoWebLinks(root)'));
  // The group headers are TypeScript since R18b (views/overview/groups.ts).
  assert.ok(
    fs.readFileSync(srcPaths.file('src/renderer/views/overview/groups.ts'), 'utf8').includes(
      "repoWebLinks().placeRepoWebLink?.(header.querySelector('.ov-group-name'), group.kind === 'folder' ? String(group.path) : '');", // R23g: through the island's accessor; the TypeScript text of the path is the only other difference
    ),
  );
  // Installed by the islands bundle now, in place of repo-web-link.js; the names it declared are the tests': testing/page-names (R23g).
  const island = fs.readFileSync(path.join(__dirname, '../testing/page-names/views/project-env/island.ts'), 'utf8');
  for (const name of ['repoWebLinkHtml', 'bindRepoWebLinks', 'placeRepoWebLink']) assert.ok(island.includes(`target.${name} =`), name);
  // R24: the page's module entry as the classic tag of its bundle, its vendor tags where they were (testing/classic/pages.js).
  const withVendorTags = require('../testing/classic/pages').withVendorTags;
  assert.ok(withVendorTags(read('index.html'), 'index').includes('<script src="islands-index.js"></script>'));
});
