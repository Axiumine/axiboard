// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { CommandCatalog, CommandDoc } from '@axiboard/shared/command-catalog-model';
import type { Folder } from '@axiboard/shared/remote/dto';
import type { ViewTarget } from '../../../src/ui/contract';
import { chatDraft } from '../../../src/ui/drafts';
import { VIEWS } from '../../../src/views/agent-setup/index';
import { createFakeLink, type Answers, type FakeLink } from '../../support/fake-link';
import { renderView, type Rendered } from '../../support/render-view';
import { SESSION_ANSWERS } from '../installers/fixtures';

const CATALOG_VIEW = VIEWS[1];
const doc = (command: string, over: Partial<CommandDoc> = {}): CommandDoc => ({ id: command, cli: 'claude', kind: 'slash', name: command, command, description: `Does ${command}.`, source: 'official-docs', ...over });
const catalog: CommandCatalog = {
  cli: 'claude',
  target: 'agent',
  version: { installed: '1.2.3' },
  docs: { origin: 'bundled' },
  entries: [doc('/compact', { docUrl: 'https://example.org/compact' }), doc('/clear', { flags: ['replacesConversation'] }), doc('/deploy', { kind: 'skill', source: 'user', argsRequired: true }), doc('/lint', { kind: 'skill', source: 'user' }), doc('--model', { kind: 'flag' }), doc('Ctrl+C', { kind: 'shortcut' })],
};
const usage = { '/deploy': { used: { count: 2 } }, '/lint': { used: { count: 0 } } };
const ANSWERS: Answers = { ...SESSION_ANSWERS, 'get-command-catalog-clis': ['claude', 'codex'], 'get-command-catalog': catalog, 'get-skill-usage': usage, 'terminal-input': null };

async function open(t: TestContext, link: FakeLink, target: ViewTarget = { projectId: 'p1' }): Promise<Rendered> {
  assert.ok(CATALOG_VIEW);
  const view = await renderView(CATALOG_VIEW, target, link, { width: 120 });
  t.after(view.destroy);
  return view;
}

const typed = (link: FakeLink): unknown[] => link.callsOf('terminal-input').map((params) => params[1]);

test('the commands of the running session, and what is typed there', async (t) => {
  const link = createFakeLink(ANSWERS);
  const view = await open(t, link);
  const frame = await view.frame();
  for (const text of ['Claude Code commands · Session: live', 'Skills & custom', '/compact', 'Does /compact.', 'Claude Code 1.2.3']) assert.ok(frame.includes(text), text);
  await view.press('return');
  assert.deepEqual(typed(link), ['/compact ']);
  assert.equal(view.place().viewId, 'terminal.live');
  await view.press('r');
  await view.run(() => delay(150));
  assert.deepEqual(typed(link).slice(1), ['/compact', '\r']);
  await view.press('y');
  assert.match(await view.frame(), /Sent to the clipboard|cannot copy/);
  await view.press('d', 'tab', 'tab');
  assert.equal(typed(link).length, 3);
});

test('a command that replaces the conversation asks before it runs', async (t) => {
  const link = createFakeLink(ANSWERS);
  const view = await open(t, link);
  await view.press('down', 'r');
  assert.ok((await view.frame()).includes('Run /clear?'));
  await view.press('n');
  assert.deepEqual(typed(link), []);
});

test('the other tabs: skills with their use, flags copied, keys only read', async (t) => {
  const link = createFakeLink(ANSWERS);
  const view = await open(t, link);
  await view.press('right');
  assert.ok((await view.frame()).includes('Used 2 times'));
  await view.press('r');
  assert.ok((await view.frame()).includes('insert it and add the rest'));
  await view.press('u');
  const unused = await view.frame();
  assert.ok(unused.includes('/lint') && !unused.includes('/deploy'));
  await view.press('u', 'right', 'return');
  assert.match(await view.frame(), /Sent to the clipboard|cannot copy/);
  await view.press('right', 'return');
  assert.ok((await view.frame()).includes('A key to press in the terminal.'));
  assert.deepEqual(typed(link), []);
});

test('the search looks in every tab; Enter keeps it, Escape drops it', async (t) => {
  const view = await open(t, createFakeLink(ANSWERS));
  await view.press('/');
  await view.type('lint');
  await view.press('return');
  const found = await view.frame();
  assert.ok(found.includes('/lint') && !found.includes('/compact') && !found.includes('Skills & custom'));
  await view.press('escape');
  assert.ok((await view.frame()).includes('/compact'));
  await view.press('/');
  await view.type('zzz');
  assert.ok((await view.frame()).includes('Nothing matches.'));
  await view.press('escape');
  assert.ok((await view.frame()).includes('Skills & custom'));
});

test('a session that does not run takes nothing', async (t) => {
  const link = createFakeLink(ANSWERS);
  const view = await open(t, link, { projectId: 'p1', sessionId: 'idle' });
  await view.press('return');
  assert.ok((await view.frame()).includes('The session is not running.'));
  assert.deepEqual(typed(link), []);
});

test('a plain terminal shows the catalog of the CLI picked', async (t) => {
  const link = createFakeLink(ANSWERS);
  const view = await open(t, link, { projectId: 'p1', sessionId: 'shell' });
  assert.deepEqual(link.callsOf('get-command-catalog').at(-1), ['shell', { cli: 'claude', runtime: 'terminal' }]);
  await view.press('c', 'escape', 'c', 'down', 'return');
  assert.deepEqual(link.callsOf('get-command-catalog').at(-1), ['shell', { cli: 'codex', runtime: 'terminal' }]);
});

test('another session is picked, and the installers open for it', async (t) => {
  const link = createFakeLink(ANSWERS);
  const view = await open(t, link);
  await view.press('o', 'escape', 'o');
  await view.type('idle');
  await view.press('return');
  assert.ok((await view.frame()).includes('Session: idle'));
  await view.press('p');
  assert.deepEqual(view.place(), { viewId: 'installers.list', target: { sessionId: 'idle' } });
});

test('with no catalog the keys of the session still work', async (t) => {
  const link = createFakeLink({ ...ANSWERS, 'get-command-catalog': null, 'get-command-catalog-clis': [] });
  const view = await open(t, link, { projectId: 'p1', sessionId: 'shell' });
  assert.ok((await view.frame()).includes('No commands for this session.'));
  await view.press('p');
  assert.equal(view.place().viewId, 'installers.list');
});

test('a project without a running session shows its first, and one without sessions says so', async (t) => {
  const view = await open(t, createFakeLink({ ...ANSWERS, 'get-session-states': [] }));
  assert.ok((await view.frame()).includes('Session: idle'));
  const empty = await open(t, createFakeLink(ANSWERS), { projectId: 'p9' });
  assert.ok((await empty.frame()).includes('No sessions in this project.'));
});

test('the session that came up stays when the list is read again in another order', async (t) => {
  const running = (sessionId: string) => ({ sessionId, busy: false, attention: false, exited: false, starting: false });
  const listed = (...ids: string[]): Folder[] => [{ folder: 'app', projectPath: '/srv/demo/app', sessions: ids.map((sessionId) => ({ sessionId, projectPath: '/srv/demo/app', projectId: 'p1', name: sessionId })) }];
  const link = createFakeLink({ ...ANSWERS, 'get-projects': listed('live', 'idle'), 'get-session-states': [running('live'), running('idle')] });
  const view = await open(t, link);
  const readAgain = async (folders: Folder[]): Promise<string> => {
    link.answer('get-projects', folders);
    await view.run(async () => {
      link.emit('projects-changed', 'sessions');
      await delay(50);
    });
    return view.frame();
  };
  assert.ok((await view.frame()).includes('Session: live'));
  assert.ok((await readAgain(listed('idle', 'live'))).includes('Session: live'));
  // Gone, another takes its place.
  assert.ok((await readAgain(listed('idle'))).includes('Session: idle'));
});

test('a session that only its folder puts in the project is shown, and listed with it', async (t) => {
  const one = (sessionId: string, projectId?: string) => ({ sessionId, projectPath: '/srv/demo/app', name: sessionId, ...(projectId ? { projectId } : {}) });
  const answers = (...sessions: Folder['sessions']): Answers => ({ ...ANSWERS, 'get-projects': [{ folder: 'app', projectPath: '/srv/demo/app', sessions }], 'get-session-states': [], 'get-project-tree': { projects: [{ id: 'p1', name: 'Demo', root: '/srv/demo' }] } });
  // Asked for by name: never another of the project in its place.
  const asked = await open(t, createFakeLink(answers(one('filed', 'p1'), one('byFolder'))), { projectId: 'p1', sessionId: 'byFolder' });
  assert.ok((await asked.frame()).includes('Session: byFolder'));
  const alone = await open(t, createFakeLink(answers(one('byFolder'))));
  assert.ok((await alone.frame()).includes('Session: byFolder'));
});

test("a skill of the user's own opens its file", async (t) => {
  const link = createFakeLink({ ...ANSWERS, 'get-skill-usage': { '/deploy': { file: '/home/x/.claude/skills/deploy/SKILL.md' } } });
  const view = await open(t, link);
  await view.press('right', 'e');
  const focusOn = { filePath: '/home/x/.claude/skills/deploy/SKILL.md', panel: '1' };
  assert.deepEqual(view.place(), { viewId: 'files.session-file', target: { sessionId: 'live', projectId: 'p1', focusOn } });
  // A session of no project.
  const loose = await open(t, link, { sessionId: 'far' });
  await loose.press('right', 'e');
  assert.deepEqual(loose.place(), { viewId: 'files.session-file', target: { sessionId: 'far', focusOn } });
});

test('from the Chat, Insert writes in the message box, and the installers are told', async (t) => {
  const link = createFakeLink(ANSWERS);
  const view = await open(t, link, { sessionId: 'live', projectId: 'p1', focusOn: { from: 'chat' } });
  await view.run(() => view.hosts.stores.drafts.keep(chatDraft('live'), '/old now'));
  await view.press('return');
  assert.equal(view.hosts.stores.drafts.read(chatDraft('live')), '/compact now');
  assert.deepEqual(view.place(), { viewId: 'sessions.chat', target: { sessionId: 'live', projectId: 'p1' } });
  assert.deepEqual(typed(link), []);
  await view.press('p');
  assert.deepEqual(view.place(), { viewId: 'installers.list', target: { sessionId: 'live', focusOn: { from: 'chat' } } });
});
