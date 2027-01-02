// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panel beside a terminal, with what an agent proposes and opens, and what the computer asks of its window.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useState, type ReactNode } from 'react';
import type { LiveSessions } from '../../src/ui/live-sessions';
import { SHORTCUTS } from '../../src/ui/commands';
import { isRecord } from '../../src/ui/record';
import { unsavedOf } from '../../src/ui/unsaved';
import { TerminalFront } from '../../src/views/terminal/agent-events';
import { SessionTerminal } from '../../src/views/terminal/session-terminal';
import { PANEL_SHARE } from '../../src/views/terminal/use-side-panel';
import { createFakeLink, type Answers, type FakeLink } from '../support/fake-link';
import type { Screen } from '../support/harness';
import { createHosts, renderInShell, type Hosts, type Rendered } from '../support/render-view';
import { PROJECT } from './fixtures';

const DIFF = { sessionId: 's', diffId: 'd1', oldFilePath: '/w/a.ts', oldContent: 'one\n', newContent: 'two\n', tabName: 'a.ts' };
const OTHER = { ...DIFF, diffId: 'd2', oldFilePath: '/w/b.ts', tabName: 'b.ts' };
/** Longer than a change takes no answer after it came. */
const settle = (screen: Rendered): Promise<void> => screen.run(() => new Promise((resolve) => setTimeout(resolve, 1100)));
const DATA: LiveSessions = {
  projects: [{ ...PROJECT, id: 'p', name: 'Harbor', root: '/w' }],
  folders: [],
  live: {},
  notices: { ready: new Set(), attention: new Set() },
  confirmations: [],
  loading: false,
  error: null,
  reload: () => {},
};

const shown = new Set<Screen>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

interface Panel extends Rendered {
  readonly link: FakeLink;
  readonly has: (id: string) => boolean;
  readonly command: (id: string) => Promise<void>;
  readonly typed: () => unknown[];
  readonly emit: (...event: Parameters<FakeLink['emit']>) => Promise<void>;
  /** A change proposed: it waits until it is answered. */
  readonly propose: () => Promise<void>;
}

function fake(waiting: unknown[], extra: Answers = {}, output = 'prompt> '): FakeLink {
  /** The change is answered: it waits no more, and everyone hears of it. */
  const answered = (_session: unknown, diffId: unknown) => {
    const at = waiting.findIndex((diff) => isRecord(diff) && diff['diffId'] === diffId);
    if (at >= 0) waiting.splice(at, 1);
    link.emit('mcp-diff-resolved', 's', diffId, 'reject');
    return { ok: true };
  };
  const link: FakeLink = createFakeLink(
    {
      'fit-terminal': { cols: 80, rows: 24 },
      'attach-terminal': (id: unknown) => {
        link.emit('terminal-reset', id, output, 0, null);
        return { seq: 0 };
      },
      'terminal-input': true,
      // None of them waits for an answer.
      'get-session-states': [],
      'detach-terminal': true,
      'unfit-terminal': null,
      'set-viewing': true,
      'list-pending-diffs': () => [...waiting],
      'mcp-diff-response': answered,
      'mcp-diff-accept-edited': answered,
      ...extra,
    },
    {
      computer: {
        'read-file-for-panel': (path: string) => ({ ok: true, previewType: 'text', content: `first\ntext of ${path}\n`, version: 'v1' }),
        'answer-place-folder': undefined,
      },
    },
  );
  return link;
}

async function panel({ width = 160, waiting = [] as unknown[], link = fake(waiting), hosts = undefined as Hosts | undefined } = {}): Promise<Panel> {
  const own = hosts ?? createHosts(link, 'terminal.live', { sessionId: 's', folder: '/w' });
  const screen = await renderInShell(
    <>
      <TerminalFront target={{ sessionId: 's', folder: '/w' }} data={DATA} />
      <SessionTerminal sessionId="s" front focused onPress={() => {}} onResumed={() => {}} />
    </>,
    own,
    { width, height: 24 },
  );
  shown.add(screen);
  const offered = () => own.stores.commands.offered.get().flat();
  const emit: Panel['emit'] = (event, ...args) => screen.run(() => link.emit(event, ...args));
  return {
    ...screen,
    link,
    emit,
    has: (id) => offered().some((one) => one.id === id),
    command: (id) =>
      screen.run(() => {
        const found = offered().find((one) => one.id === id);
        assert.ok(found, id);
        found.run();
      }),
    typed: () =>
      link
        .callsOf('terminal-input')
        .map(([, data]) => data)
        .filter((data) => typeof data === 'string' && !data.startsWith('\u001b')),
    propose: () => {
      waiting.push(DIFF);
      return emit('mcp-open-diff', 's', 'd1', DIFF);
    },
  };
}

test('a proposed change stands beside the terminal, which keeps the keyboard until it is given', async () => {
  const screen = await panel();
  assert.equal(screen.has('terminal-panel-close'), false);
  await screen.command('terminal-panel');
  assert.match(await screen.frame(), /Nothing to show beside the terminal\./);
  await screen.propose();
  assert.match(await screen.frame(), /prompt>[\s\S]*\/w\/a\.ts/);
  await screen.type('r');
  assert.deepEqual(screen.typed(), ['r']);
  assert.deepEqual(screen.link.callsOf('mcp-diff-response'), []);
  await screen.command('terminal-panel');
  await screen.press('escape');
  await screen.type('a');
  assert.deepEqual(screen.typed(), ['r', 'a']);
  await screen.click('/w/a.ts');
  await settle(screen);
  await screen.press('r');
  assert.deepEqual(screen.link.callsOf('mcp-diff-response'), [['s', 'd1', 'reject']]);
  assert.doesNotMatch(await screen.frame(), /\/w\/a\.ts/);
  // Answered, the keyboard is the terminal's again, also when another change comes.
  await screen.propose();
  await screen.type('b');
  assert.deepEqual(screen.typed(), ['r', 'a', 'b']);
});

test('escape in the find of the diff is the find’s own', async () => {
  const screen = await panel();
  await screen.propose();
  await screen.command('terminal-panel');
  await settle(screen);
  await screen.press('/');
  await screen.press('escape');
  await screen.type('z');
  assert.deepEqual(screen.typed(), []);
  await screen.click('prompt>');
  await screen.type('y');
  assert.deepEqual(screen.typed(), ['y']);
});

test('on a narrow screen a line says a change waits, and the command shows it over the terminal', async () => {
  const screen = await panel({ width: 80 });
  await screen.propose();
  assert.match(await screen.frame(), /± 1 proposed change · ctrl\+\] i/);
  assert.doesNotMatch(await screen.frame(), /\/w\/a\.ts/);
  await screen.command('terminal-panel');
  assert.match(await screen.frame(), /\/w\/a\.ts/);
  // Over the whole box it has no width to change.
  assert.equal(screen.has('terminal-panel-wider'), false);
  await screen.command('terminal-panel');
  assert.match(await screen.frame(), /± 1 proposed change/);
});

test('with no key for it, the line names the key of the palette', async () => {
  const hosts = createHosts(fake([]), 'terminal.live', { sessionId: 's' });
  hosts.stores.preferences.set(SHORTCUTS, { 'terminal-panel': null });
  const screen = await panel({ width: 80, link: hosts.link, hosts });
  await screen.emit('mcp-open-file', 's', { filePath: '/w/a.ts' });
  assert.match(await screen.frame(), /▤ 1 opened file · ctrl\+\] space/);
});

test('a closed panel stays closed until something new comes', async () => {
  const screen = await panel();
  await screen.emit('mcp-open-file', 's', { filePath: '/w/a.ts', line: 2, column: 3 });
  assert.match(await screen.frame(), /text of \/w\/a\.ts/);
  await screen.command('terminal-panel-close');
  assert.match(await screen.frame(), /▤ 1 opened file/);
  await screen.emit('mcp-open-file', 's', { filePath: '/w/b.ts' });
  assert.match(await screen.frame(), /text of \/w\/b\.ts/);
});

test('each opened file has a tab, and closing the last gives the terminal the whole box', async () => {
  const screen = await panel();
  for (const filePath of ['/w/a.ts', '/w/b.ts']) await screen.emit('mcp-open-file', 's', { filePath });
  for (const wrong of [
    [7, { filePath: '/w/c.ts' }],
    ['s', null],
    ['s', { filePath: 7 }],
  ])
    await screen.emit('mcp-open-file', ...wrong);
  await screen.command('terminal-panel');
  assert.match(await screen.frame(), /a\.ts.*b\.ts/);
  await screen.press('ctrl+pagedown');
  assert.match(await screen.frame(), /text of \/w\/a\.ts/);
  await screen.press('ctrl+pageup');
  assert.match(await screen.frame(), /text of \/w\/b\.ts/);
  await screen.click('a.ts');
  assert.match(await screen.frame(), /text of \/w\/a\.ts/);
  await screen.press('escape');
  assert.match(await screen.frame(), /text of \/w\/b\.ts/);
  // The keyboard is the terminal's again: what is typed goes to the session, never into the other file.
  await screen.type('j');
  assert.deepEqual(screen.typed(), ['j']);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  await screen.command('terminal-panel');
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /text of/);
  assert.equal(screen.place().viewId, 'terminal.live');
  await screen.type('k');
  assert.deepEqual(screen.typed(), ['j', 'k']);
});

test('open_in_axiboard goes there, and waits to be asked while the terminal is in use', async () => {
  const screen = await panel();
  await screen.emit('open-in-app', { kind: 'nothing' });
  assert.equal(screen.place().viewId, 'terminal.live');
  await screen.type('x');
  await screen.emit('open-in-app', { kind: 'project_tab', projectId: 'p', tab: 'git' });
  assert.equal(screen.place().viewId, 'terminal.live');
  assert.match(await screen.frame(), /↗ Asks to show Git of Harbor · ctrl\+\] i/);
  await screen.command('terminal-panel');
  assert.deepEqual(screen.place(), { viewId: 'git.changes', target: { projectId: 'p' } });
  assert.doesNotMatch(await screen.frame(), /Asks to show/);
  // With nothing else in the panel, closing it says no to what is asked.
  await screen.type('x');
  await screen.emit('open-in-app', { kind: 'project_tab', projectId: 'p', tab: 'plan' });
  await screen.command('terminal-panel-close');
  assert.doesNotMatch(await screen.frame(), /Asks to show/);
  assert.equal(screen.has('terminal-panel-close'), false);
});

test('with the terminal not in use it goes at once', async () => {
  const screen = await panel();
  await screen.emit('open-in-app', { kind: 'session', sessionId: 'other' });
  assert.deepEqual(screen.place(), { viewId: 'sessions.chat', target: { sessionId: 'other' } });
});

test('the computer is told what is in front when it asks', async () => {
  const screen = await panel();
  await screen.emit('place-folder-asked', 'no');
  await screen.emit('place-folder-asked', 4);
  assert.deepEqual(screen.link.callsOf('answer-place-folder'), [[4, '/w', { view: 'session', sessionId: 's' }]]);
  screen.link.answer('answer-place-folder', () => {
    throw new Error('gone');
  });
  await screen.emit('place-folder-asked', 5);
  assert.equal(screen.link.callsOf('answer-place-folder').length, 2);
});

test('the changes that waited before are known, and a computer that cannot say is no error', async () => {
  const waiting: unknown[] = [DIFF];
  const screen = await panel({ waiting });
  assert.match(await screen.frame(), /\/w\/a\.ts/);
  const failing = await panel({
    link: fake([], {
      'list-pending-diffs': () => {
        throw new Error('not now');
      },
    }),
  });
  assert.doesNotMatch(await failing.frame(), /not now/);
  const without = createFakeLink({}, { missing: ['list-pending-diffs'] });
  const bare = await renderInShell(<TerminalFront target={{}} data={DATA} />, createHosts(without, 'terminal.live', {}));
  shown.add(bare);
  await bare.run(() => without.emit('place-folder-asked', 1));
  await bare.run(() => without.emit('open-in-app', { kind: 'session', sessionId: 'far' }));
  assert.deepEqual(without.callsOf('list-pending-diffs'), []);
  assert.deepEqual(without.callsOf('answer-place-folder'), [[1, null, { view: '' }]]);
  assert.equal(bare.place().target.sessionId, 'far');
});

test('a change that comes while a file is typed in waits behind it: no key answers it, and what is typed stays', async () => {
  const waiting: unknown[] = [];
  const screen = await panel({ waiting });
  await screen.emit('mcp-open-file', 's', { filePath: '/w/a.ts' });
  await screen.command('terminal-panel');
  await screen.type('x');
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['your edits of a.ts']);
  waiting.push(DIFF);
  await screen.emit('mcp-open-diff', 's', 'd1', DIFF);
  await settle(screen);
  await screen.type('a');
  assert.deepEqual(screen.link.callsOf('mcp-diff-response'), []);
  assert.match(await screen.frame(), /± 1 proposed change/);
  assert.match(await screen.frame(), /xafirst/);
  // The command goes from the file to the change.
  await screen.command('terminal-panel');
  await settle(screen);
  await screen.press('r');
  assert.deepEqual(screen.link.callsOf('mcp-diff-response'), [['s', 'd1', 'reject']]);
  // Answered, the keyboard is the terminal's, and the file is there with its text.
  await screen.type('b');
  assert.deepEqual(screen.typed(), ['b']);
  assert.match(await screen.frame(), /xafirst/);
});

test('a change that slides under the keys as another is answered takes no answer at once', async () => {
  const screen = await panel({ waiting: [DIFF, OTHER] });
  await screen.command('terminal-panel');
  await settle(screen);
  await screen.press('a', 'return');
  await screen.press('a', 'return');
  assert.equal(screen.link.callsOf('mcp-diff-response').length, 1);
  await settle(screen);
  await screen.press('a', 'return');
  assert.equal(screen.link.callsOf('mcp-diff-response').length, 2);
});

test('a press in the terminal of a program that takes the mouse takes the keyboard back from the panel', async () => {
  const waiting: unknown[] = [DIFF];
  const screen = await panel({ waiting, link: fake(waiting, {}, 'prompt> \u001b[?1000h\u001b[?1006h') });
  await screen.command('terminal-panel');
  await settle(screen);
  await screen.click('prompt>');
  await screen.type('a');
  assert.deepEqual(screen.link.callsOf('mcp-diff-response'), []);
  assert.deepEqual(screen.typed(), ['a']);
  // A tool of the terminal takes it back too.
  await screen.command('terminal-panel');
  await screen.command('terminal-find');
  await screen.type('r');
  assert.deepEqual(screen.link.callsOf('mcp-diff-response'), []);
  assert.match(await screen.frame(), /Find in terminal|Find r/);
});

test('single changes are chosen only once the change has waited a moment, of the file on screen', async () => {
  const waiting: unknown[] = [DIFF];
  const screen = await panel({ waiting });
  await screen.command('terminal-panel');
  await settle(screen);
  waiting.push(OTHER);
  await screen.emit('mcp-open-diff', 's', 'd2', OTHER);
  await screen.press('c');
  assert.doesNotMatch(await screen.frame(), /to accept/);
  await settle(screen);
  await screen.press('c');
  assert.match(await screen.frame(), /Changes of a\.ts to accept/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /to accept/);
  // The other file, chosen in the list.
  await screen.press('tab', 'down', 'tab', 'c');
  assert.match(await screen.frame(), /Changes of b\.ts to accept/);
  await screen.press('escape');
  assert.deepEqual(screen.link.callsOf('mcp-diff-response'), []);
});

test('with one change waiting its single changes are chosen at once', async () => {
  const screen = await panel({ waiting: [DIFF] });
  await screen.command('terminal-panel');
  await settle(screen);
  await screen.press('c');
  assert.match(await screen.frame(), /Changes of a\.ts to accept[\s\S]*Line 1: −1 \+1/);
  await screen.press('return');
  assert.deepEqual(screen.link.callsOf('mcp-diff-response'), [['s', 'd1', 'accept']]);
});

test('closing a tab asks about what is typed in that one alone', async () => {
  const screen = await panel();
  for (const filePath of ['/w/a.ts', '/w/b.ts']) await screen.emit('mcp-open-file', 's', { filePath });
  // Nothing typed yet: leaving would lose nothing.
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  await screen.command('terminal-panel');
  await screen.type('z');
  await screen.click('a.ts');
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /Leave without saving\?/);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['your edits of b.ts']);
  await screen.command('terminal-panel');
  await screen.press('escape');
  assert.match(await screen.frame(), /Leave without saving\?/);
  await screen.press('n');
  assert.match(await screen.frame(), /zfirst/);
});

test('a file shown again is read anew, unless something typed in it would be lost', async () => {
  const screen = await panel();
  const holds = (content: string): void => {
    screen.link.answer('read-file-for-panel', { ok: true, previewType: 'text', content, version: content });
  };
  holds('one\n');
  await screen.emit('mcp-open-file', 's', { filePath: '/w/a.ts' });
  holds('two\n');
  await screen.emit('mcp-open-file', 's', { filePath: '/w/a.ts' });
  assert.match(await screen.frame(), /two/);
  await screen.command('terminal-panel');
  await screen.type('q');
  holds('three\n');
  await screen.emit('mcp-open-file', 's', { filePath: '/w/a.ts' });
  assert.match(await screen.frame(), /qtwo/);
  assert.doesNotMatch(await screen.frame(), /three/);
});

test('the panel is made wider by command and by its line, and the width is kept', async () => {
  const screen = await panel();
  await screen.emit('mcp-open-file', 's', { filePath: '/w/a.ts' });
  const share = (): number => screen.hosts.stores.preferences.get(PANEL_SHARE);
  await screen.command('terminal-panel-wider');
  assert.equal(share(), 80 / 160);
  await screen.command('terminal-panel-narrower');
  assert.equal(share(), 72 / 160);
  const line = 160 - 72 - 1;
  await screen.run(() => screen.setup.mockMouse.drag(line, 8, line - 20, 8));
  assert.equal(share(), 92 / 160);
  // Dragging the line moves no keyboard.
  await screen.type('k');
  assert.deepEqual(screen.typed(), ['k']);
});

test('a width that was never one is not read', () => {
  assert.deepEqual([PANEL_SHARE.read('wide'), PANEL_SHARE.read(0), PANEL_SHARE.read(2), PANEL_SHARE.read(0.3)], [undefined, undefined, undefined, 0.3]);
});

test('a box that another pane takes the front from gives up the keys of the panel for good', async () => {
  const link = fake([]);
  let toFront: (front: boolean) => void = () => {};
  function Pane(): ReactNode {
    const [front, setFront] = useState(true);
    toFront = setFront;
    return <SessionTerminal sessionId="s" front={front} focused={front} onPress={() => {}} onResumed={() => {}} />;
  }
  const hosts = createHosts(link, 'terminal.live', { sessionId: 's' });
  const screen = await renderInShell(
    <>
      <TerminalFront target={{ sessionId: 's' }} data={DATA} />
      <Pane />
    </>,
    hosts,
    { width: 160, height: 24 },
  );
  shown.add(screen);
  await screen.run(() => link.emit('mcp-open-file', 's', { filePath: '/w/a.ts' }));
  await screen.run(() =>
    hosts.stores.commands.offered
      .get()
      .flat()
      .find((one) => one.id === 'terminal-panel')
      ?.run(),
  );
  await screen.run(() => toFront(false));
  await screen.run(() => toFront(true));
  await screen.type('k');
  assert.deepEqual(unsavedOf(hosts.unsaved), []);
  assert.deepEqual(
    link
      .callsOf('terminal-input')
      .map(([, data]) => data)
      .filter((data) => data === 'k'),
    ['k'],
  );
});

test('the line about a change clears its whole row of what the program wrote there', async () => {
  const output = `prompt>${' '.repeat(45)}session 5cb2`;
  const waiting: unknown[] = [];
  const screen = await panel({ width: 80, waiting, link: fake(waiting, {}, output) });
  assert.match(await screen.frame(), /session 5cb2/);
  await screen.propose();
  assert.match(await screen.frame(), /± 1 proposed change/);
  assert.doesNotMatch(await screen.frame(), /session 5cb2/);
});
