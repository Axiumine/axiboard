// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { indexGaps } from '@axiboard/shared/knowledge-model';
import { coverageSections } from '../../../src/views/knowledge/sections-status';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gateOf, shownFolder } from '../../../src/views/knowledge/gate';
import { pickedPatch, projectSettingRows } from '../../../src/views/knowledge/project-settings';
import { agentSection, coverageSections, folderNotes, folderSection } from '../../../src/views/knowledge/sections-status';
import { indexGaps, modulesModel } from '@axiboard/shared/knowledge-model';
import type { KnowledgeFolder, KnowledgeStatus } from '@axiboard/shared/remote/dto-review';

const folder = (over: Partial<KnowledgeFolder> = {}): KnowledgeFolder => ({ path: '/work/demo', mode: 'in-place', name: 'demo', shared: false, indexed: true, index: null, job: null, error: null, ...over });

const status = (over: Partial<KnowledgeStatus> = {}): KnowledgeStatus => ({
  ok: true,
  binary: { found: { path: '/p', version: '1.0.0', source: 'agents', ok: true }, minimum: '0.6.0', pinned: '1.0.0', latest: null, updateAvailable: false, canDownload: true, download: null, installDir: '/i' },
  client: { running: true, error: null, halted: false },
  agents: { claude: 'global', codex: null },
  settings: { enabled: true, mode: 'full', toolProfile: 'all', crossRepo: false, autoRefresh: true, names: {}, share: {}, savedQueries: [] },
  folders: [folder()],
  error: null,
  ...over,
});

test('what a view needs before it shows', () => {
  const found = status().binary;
  assert.equal(gateOf(status({ binary: { ...found, found: null } }), undefined).kind, 'program');
  const halted = gateOf(status({ client: { running: false, error: null, halted: true } }), undefined);
  assert.deepEqual(halted, { kind: 'halted', text: 'codebase-memory-mcp keeps stopping.' });
  assert.equal(gateOf(status({ client: { running: false, error: 'boom', halted: true } }), undefined).kind, 'halted');
  assert.equal(gateOf(status({ folders: [] }), undefined).kind, 'no-folder');
  assert.equal(gateOf(status(), undefined).kind, 'ready');
  assert.equal(shownFolder(status(), '/work/demo')?.path, '/work/demo');
});

test('a folder without a graph: indexing, failed, or waiting to be indexed', () => {
  const bare = (job: KnowledgeFolder['job']) => status({ folders: [folder({ indexed: false, job })] });
  const indexing = gateOf(bare({ state: 'running' }), undefined);
  assert.equal(indexing.kind === 'indexing' && indexing.text, 'Indexing… demo');
  const failed = gateOf(bare({ state: 'failed', error: 'disk' }), undefined);
  assert.equal(failed.kind === 'not-indexed' && failed.failed, 'Indexing failed: disk');
  const waiting = gateOf(bare(null), undefined);
  assert.equal(waiting.kind === 'not-indexed' && waiting.failed, null);
  assert.equal(gateOf(bare(null), undefined, true).kind, 'ready');
});

test('the folders and their graphs', () => {
  const index = { status: 'ready', nodes: 1200, indexed_at: '2026-01-01T00:00:00Z', cross_repo: { status: 'ran', targets: ['web'], total_cross_edges: 4 }, parse_partial: { count: 2 }, not_indexed: { files_count: 3 } };
  const rows = folderSection(status({ folders: [folder({ index, inner: [{ name: 'x', path: '/work/demo/x', rel: 'x' }] }), folder({ path: '/work/new', indexed: false, job: { state: 'queued' } })] }), Date.parse('2026-01-01T00:00:10Z'));
  assert.equal(rows.title, 'Folders');
  assert.match(rows.rows[0]?.detail ?? '', /1,200 nodes/);
  assert.match(rows.rows[0]?.detail ?? '', /1 other graph of folders inside it/);
  assert.equal(rows.rows[1]?.detail, 'Waiting to index');
  const plain = folderSection(status({ folders: [folder({ index: {} })] }));
  assert.equal(plain.title, 'Folder');
});

test('a folder linked with nothing says so', () => {
  const index = { nodes: 1, cross_repo: { status: 'ran' } };
  assert.match(folderSection(status({ folders: [folder({ index })] })).rows[0]?.detail ?? '', /Linked with nothing/);
});

test('what each folder is, and how the agents get the graph', () => {
  assert.deepEqual(folderNotes(folder()), ['CBM name: demo']);
  assert.equal(folderNotes(folder({ name: null, mode: 'project' })).length, 2);
  assert.equal(folderNotes(folder({ mode: 'worktree' })).length, 2);
  assert.equal(agentSection(status({ agents: null })), null);
  assert.equal(agentSection(status())?.rows.length, 2);
  assert.equal(agentSection(status({ agents: { claude: null, codex: null, opencode: 'session' } }))?.rows.length, 3);
});

test('coverage: nothing missing says so', () => {
  const sections = coverageSections(indexGaps({}), null, folder());
  assert.deepEqual(
    sections.map((s) => s.id),
    ['summary', 'left-out'],
  );
  assert.match(sections[0]?.note ?? '', /read whole/);
  assert.deepEqual(coverageSections(indexGaps({}), { modules: [], limited: false }, folder()).length, 2);
});

test('coverage: inner graphs, repositories inside and the files the graph does not hold', () => {
  const gaps = indexGaps({
    parse_partial: { files: [{ path: 'db/a.sql', error_ranges: '1-2' }, { path: 'web/b.ts' }, { path: 'top.c' }], count: 410 },
    parse_unusable: { files: [{ path: 'c.bin', reason: 'binary' }], count: 1 },
    skipped: { files: [{ path: 'd.big', reason: 'too large' }], count: 1 },
    not_indexed: { dirs: ['.claude'], dirs_count: 1, files: [{ path: 'e', reason: 'gitignore' }], files_count: 1 },
  });
  const modules = modulesModel({
    modules: [
      { path: '/work/demo/out', rel: 'out', kind: 'clone', state: 'out' },
      { path: '/work/demo/in', rel: 'in', kind: 'submodule', state: 'in', gaps: 2 },
    ],
    limited: true,
  });
  const sections = coverageSections(gaps, modules, folder({ inner: [{ name: 'x', path: '/work/demo/x', rel: 'x' }] }));
  const ids = sections.map((s) => s.id);
  assert.ok(ids.includes('inner') && ids.includes('modules') && ids.includes('partial') && ids.includes('left-out'));
  const inside = sections.find((s) => s.id === 'modules');
  assert.equal(inside?.meta, '2+');
  assert.equal(inside.rows[0]?.path, '/work/demo/out');
  assert.match(inside.rows[1]?.detail ?? '', /2 gaps flagged/);
  assert.equal(coverageSections(indexGaps({}), { modules: [], limited: true }, folder())[1]?.meta, '0+');
});

test('the code graph settings as rows', () => {
  const rows = projectSettingRows(status({ folders: [folder({ mode: 'project' }), folder({ path: '/work/api' })] }));
  assert.deepEqual(
    rows.map((r) => r.id),
    ['enabled', 'autoRefresh', 'crossRepo', 'mode', 'toolProfile', 'share:/work/api'],
  );
  assert.deepEqual(rows[0]?.patch, { enabled: false });
  assert.equal(rows[3]?.options.length, 3);
  assert.deepEqual(rows[5]?.patch, { share: { '/work/api': true } });
  const settings = Object.assign({ ...status().settings, share: { '/work/demo': true } }, { mode: 'other', toolProfile: 'other' });
  const odd = projectSettingRows(status({ settings }));
  assert.equal(odd[3]?.title, 'How much to read: Full');
  assert.equal(odd[4]?.title, 'Tools in the sessions: All tools');
  assert.deepEqual(odd[5]?.patch, { share: { '/work/demo': false } });
  assert.deepEqual(pickedPatch('mode', 'fast'), { mode: 'fast' });
});

test('coverage with gaps and whole counts has no summary of its own', () => {
  const sections = coverageSections(indexGaps({ parse_partial: { files: ['a.ts'] } }), null, folder());
  assert.ok(!sections.some((section) => section.id === 'summary'));
});
