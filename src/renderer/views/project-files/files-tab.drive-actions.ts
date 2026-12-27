// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Scenarios of the Files tab's goldens (files-tab.drive.ts). What a file's menu does: open with, rename, the clipboard, compare, the Timeline and chats.
import { invoke, must } from '../../../../testing/must';
import { NOW, ROOT, SESSIONS, makeProject } from './files-tab.drive-model';
import { sleepTick } from './files-tab.drive-recorder';
import type { Scenario, Step } from './files-tab.drive-recorder';

const NEW_CHAT_MENU = 'Add File to New Chat';

const renameAndCopy: Step = async (d) => {
  await d.draw();
  await d.click(d.row('docs'));
  await d.click(d.row('docs/notes.md'));
  await d.rightClick(d.row('docs/notes.md'));
  await d.menuItem('Rename…');
  d.snap('rename dialog');
  await d.type('#ws-prompt-input', 'notes.md');
  await d.confirmDialog();
  d.snap('same name: nothing happens');
  await d.rightClick(d.row('docs/notes.md'));
  await d.menuItem('Rename…');
  await d.type('#ws-prompt-input', 'ideas.md');
  await d.confirmDialog();
  await sleepTick(d);
  d.snap('renamed: the open file and the tree follow');
  await d.rightClick(d.row('docs/a b.md'));
  await d.menuItem('Rename…');
  await d.type('#ws-prompt-input', 'ideas.md');
  await d.confirmDialog();
  await sleepTick(d);
  d.snap('rename fails');
  await d.rightClick(d.row('docs/a b.md'));
  await d.menuItem('Duplicate');
  await sleepTick(d);
  d.snap('duplicated');
  await d.rightClick(d.row('docs/a b.md'));
  await d.menuItem('Copy Path');
  await d.rightClick(d.row('docs/a b.md'));
  await d.menuItem('Copy Relative Path');
  d.snap('paths copied');
};

const deleteAndFolderActions: Step = async (d) => {
  await d.rightClick(d.row('docs/ideas.md'));
  await d.menuItem('Delete');
  await sleepTick(d);
  d.snap('deleted: its tab closes');
  await d.rightClick(d.row('sock'));
  await d.menuItem('Delete');
  d.snap('delete fails');
  await d.rightClick(d.row('docs'));
  await d.menuItem('New Folder…');
  await d.type('#ws-prompt-input', 'sub');
  await d.confirmDialog();
  await sleepTick(d);
  d.snap('folder from the folder menu');
  await d.rightClick(d.row('docs'));
  await d.menuItem('New File…');
  await d.cancelDialog();
  await d.rightClick(d.row('docs'));
  await d.menuItem('Find in Folder…');
  await d.rightClick('#ws-files-list');
  await d.menuItem('Open in Integrated Terminal');
  await d.rightClick(d.row('docs'));
  await d.menuItem('Open in Integrated Terminal');
  await d.rightClick('#ws-files-list');
  await d.menuItem('Open in File Manager');
  d.snap('folder actions that call the page');
};

const timelineOfAFile: Step = async (d) => {
  await d.draw();
  await d.click(d.row('docs'));
  await d.rightClick(d.row('docs/notes.md'));
  await d.menuItem('Open Timeline');
  await sleepTick(d);
  d.snap('timeline of a file');
  await d.click('.ws-timeline-row:nth-of-type(2)');
  await sleepTick(d);
  d.snap('open a change');
  await d.rightClick('.ws-timeline-row:nth-of-type(2)');
  d.snap('timeline row menu');
  await d.menuItem('Open File at This Version');
  await sleepTick(d);
  d.snap('file at a version');
  await d.rightClick('.ws-timeline-row:nth-of-type(3)');
  await d.menuItem('Open Changes');
  await sleepTick(d);
  d.snap('uncommitted change');
  await d.rightClick('.ws-timeline-row:nth-of-type(3)');
  await d.menuItem('Copy Commit ID');
  await d.rightClick('.ws-timeline-row:nth-of-type(2)');
  await d.menuItem('Copy Commit Message');
  await d.rightClick('.ws-timeline-row:nth-of-type(2)');
  await d.menuItem('Show in Git Graph');
  d.snap('show in git graph: the repository is not attached');
  await d.key('.ws-timeline-row:nth-of-type(2)', 'Enter');
  await sleepTick(d);
  await d.click('[data-act="refresh"].ws-files-action[aria-label="Refresh the Timeline"]');
  await sleepTick(d);
  d.snap('refreshed');
  await d.rightClick(d.row('docs'));
  await d.menuItem('Open Timeline');
  await sleepTick(d);
  d.snap('timeline of a folder in an attached repository');
  await d.rightClick('.ws-timeline-row:nth-of-type(2)');
  await d.menuItem('Show in Git Graph');
  await sleepTick(d);
  d.snap('show in git graph');
  await d.click('.ws-timeline-row:nth-of-type(2)');
  d.snap('a folder timeline opens the commit in the graph');
  await d.click('[aria-label="Close the Timeline"]');
  d.snap('timeline closed');
};

const timelineFailures: Step = async (d) => {
  d.view.fake.setResult('getFileTimeline', () => Promise.resolve({ ok: false, error: 'No <history>' }));
  await d.rightClick(d.row('README.md'));
  await d.menuItem('Open Timeline');
  await sleepTick(d);
  d.snap('history error');
  d.view.fake.setResult('getFileTimeline', () => Promise.resolve({ ok: true, repoRoot: null }));
  await d.rightClick(d.row('README.md'));
  await d.menuItem('Open Timeline');
  await sleepTick(d);
  d.snap('not in a repository');
  d.view.fake.setResult('getFileTimeline', () => Promise.resolve({ ok: true, repoRoot: ROOT, entries: [] }));
  await d.rightClick(d.row('README.md'));
  await d.menuItem('Open Timeline');
  await sleepTick(d);
  d.snap('no commits yet');
  d.view.fake.setResult('getFileTimeline', () => Promise.resolve({ ok: true, repoRoot: ROOT, entries: [{ hash: 'c'.repeat(40), shortHash: 'ccccccc', subject: 'Change', authorName: 'A', authorEmail: 'a@example.com', date: NOW - 100 * 86400_000 * 4 }] }));
  await d.rightClick(d.row('README.md'));
  await d.menuItem('Open Timeline');
  await sleepTick(d);
  d.view.fake.setResult('getFileTimelineDiff', () => Promise.resolve({ ok: false, error: 'No diff' }));
  await d.click('.ws-timeline-row');
  await sleepTick(d);
  d.view.fake.setResult('getFileAtCommit', () => Promise.resolve({ ok: false }));
  await d.rightClick('.ws-timeline-row');
  await d.menuItem('Open File at This Version');
  await sleepTick(d);
  d.snap('diff and version errors');
  await d.click('.ws-files-root[data-root="/code/app"]');
  await d.rightClick(d.row('app.js'));
  await d.menuItem('Open Timeline');
  await sleepTick(d);
  d.snap('timeline of a file in another folder');
};

export const ACTION_SCENARIOS: Record<string, Scenario> = {
  // Context menus: each kind, with the platform's hints.
  'menus-linux': {
    page: { sessions: true },
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      await d.rightClick(d.row('docs/notes.md'));
      d.snap('file menu');
      await d.menuItem('Open With…');
      d.snap('open with submenu');
      await d.closeMenu();
      await d.rightClick(d.row('docs'));
      d.snap('folder menu');
      await d.closeMenu();
      await d.rightClick('#ws-files-list');
      d.snap('root menu');
      await d.closeMenu();
      await d.rightClick(d.row('logo.png'));
      d.snap('file with no preview');
      await d.closeMenu();
      await d.rightClick(d.row('sock'));
      d.snap('entry that is not a file');
      await d.closeMenu();
      await d.click('.ws-files-root[data-root="/code/app"]');
      await d.rightClick(d.row('lib'));
      d.snap('attached folder: folder menu');
      await d.closeMenu();
      await d.rightClick(d.row('app.js'));
      d.snap('attached folder: file menu with Symbols in Node Knowledge');
      await d.menuItem('Add File to Chat');
      d.snap('chats submenu');
      await d.menuItem('Fix <the> cart');
      d.snap('added to a chat');
    },
  },
  'menus-mac': {
    page: { platform: 'darwin' },
    run: async (d) => {
      await d.draw();
      await d.rightClick(d.row('README.md'));
      d.snap('file menu on macOS');
      await d.menuItem('Open With…');
      d.snap('open with submenu on macOS');
      await d.menuItem('Other Application…');
      d.snap('open with another application');
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open With…');
      d.snap('recent applications');
      await d.menuItem('Other');
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open With…');
      await d.menuItem('Default Application');
      d.snap('default application');
      d.view.fake.setResult('openFileExternally', () => Promise.resolve({ ok: false, error: 'No app' }));
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open With…');
      await d.menuItem('Default Application');
      d.snap('default application fails');
      d.view.fake.setResult('openFileWithApp', () => Promise.resolve({ ok: false, error: 'Cannot open with that' }));
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open With…');
      await d.menuItem('Other Application…');
      d.snap('open with fails');
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Open With…');
      await d.menuItem('Axiboard Editor');
      d.snap('open with the editor');
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Reveal in Finder');
      d.snap('reveal');
      d.view.fake.setResult('manageProjectEntry', () => Promise.resolve({ ok: false, error: 'Not found <here>' }));
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Reveal in Finder');
      d.snap('reveal fails');
    },
  },
  // Rename, delete, duplicate, copy path, clipboard, compare.
  'file-actions': {
    run: async (d) => {
      await renameAndCopy(d);
      await deleteAndFolderActions(d);
    },
  },
  clipboard: {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Copy');
      d.snap('copied: nothing marked');
      await d.rightClick(d.row('docs'));
      await d.menuItem('Paste');
      await sleepTick(d);
      d.snap('pasted into a folder: name taken');
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Cut');
      d.snap('cut: the row is marked');
      await d.click('.ws-files-root[data-root="/code/app"]');
      await d.rightClick('#ws-files-list');
      await d.menuItem('Paste');
      await sleepTick(d);
      d.snap('moved into an attached folder');
      await d.click(d.row('lib'));
      await d.rightClick(d.row('app.js'));
      await d.menuItem('Paste');
      d.snap('nothing to paste');
      await d.rightClick(d.row('app.js'));
      await d.menuItem('Copy');
      await d.rightClick(d.row('lib/main.js'));
      await d.menuItem('Paste');
      await sleepTick(d);
      d.snap('pasted next to a file');
    },
  },
  compare: {
    run: async (d) => {
      await d.draw();
      await d.click(d.row('docs'));
      await d.rightClick(d.row('docs/notes.md'));
      await d.menuItem('Select for Compare');
      await d.rightClick(d.row('docs/notes.md'));
      d.snap('the source has no compare item');
      await d.closeMenu();
      await d.rightClick(d.row('docs/a b.md'));
      d.snap('another file offers it');
      await d.menuItem('Compare with Selected');
      await sleepTick(d);
      d.snap('diff view');
      await d.click('.ws-diff-close');
      d.snap('diff closed');
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Compare with Selected');
      await sleepTick(d);
      await d.click(d.row('README.md'));
      d.snap('opening a file closes the diff');
      d.view.fake.setResult('readProjectFile', (_r: string, rel: string) => Promise.resolve(rel === 'docs/a b.md' ? { ok: false, error: 'Gone' } : { ok: true, content: 'x', filePath: `/work/demo/${rel}` }));
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Compare with Selected');
      await sleepTick(d);
      d.snap('compare: a side cannot be read');
      d.view.fake.setResult('readProjectFile', (_r: string, rel: string) => Promise.resolve({ ok: true, content: rel === 'docs/a b.md' ? { binary: true } : 'x', filePath: rel }));
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Compare with Selected');
      await sleepTick(d);
      d.snap('compare: not text');
      d.view.fake.setResult('readProjectFile', () => Promise.resolve({ ok: true, content: 'same', filePath: 'x' }));
      await d.rightClick(d.row('docs/a b.md'));
      await d.menuItem('Compare with Selected');
      await sleepTick(d);
      d.snap('compare: no differences');
    },
  },
  timeline: {
    run: async (d) => {
      await timelineOfAFile(d);
      await timelineFailures(d);
    },
  },
  chats: {
    page: { sessions: true },
    run: async (d) => {
      await d.draw();
      await d.rightClick(d.row('README.md'));
      await d.menuItem('Add File to Chat');
      await d.menuItem('Second chat');
      d.snap('added to the second chat');
      await d.rightClick(d.row('docs'));
      await d.menuItem(NEW_CHAT_MENU.replace('File', 'Folder'));
      d.snap('folder: new chat submenu');
      await d.menuItem('Codex');
      await sleepTick(d);
      d.snap('new chat started');
      await d.emit('onTerminalData', 'other');
      await d.emit('onTerminalData', 'new-1');
      d.snap('output arrives');
      await d.tick(900);
      d.snap('the mention is typed once the CLI is quiet');
      await d.rightClick(d.row('README.md'));
      await d.menuItem(NEW_CHAT_MENU);
      await d.menuItem('Claude');
      await sleepTick(d);
      await d.tick(20000);
      d.snap('the mention is typed at the deadline');
      await d.view.run((win) => {
        invoke(win, 'sendChatPrefill', 'unknown');
      });
      d.snap('nothing waits for an unknown chat');
    },
  },
  'chat-one': {
    page: { sessions: true, project: makeProject(true, [must(SESSIONS[0]), must(SESSIONS[2])]) },
    run: async (d) => {
      await d.draw();
      await d.rightClick(d.row('README.md'));
      d.snap('one running chat');
      await d.menuItem('Add File to Chat');
      d.snap('added');
    },
  },
};
