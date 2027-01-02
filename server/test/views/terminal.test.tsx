// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The live terminal of a session: what it asks the engine, what it shows, and how it takes its size back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAttachment, fitted, NOT_RUNNING, RELEASED, type AttachState, pieces } from '../../src/views/terminal/attachment';
import { createSeen } from '../../src/views/terminal/seen';
import { VIEWS } from '../../src/views/terminal/index';
import { createFakeLink, type Answers, type FakeLink } from '../support/fake-link';
import { renderView, type Rendered } from '../support/render-view';

const later = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

const answers: Answers = { 'fit-terminal': { cols: 80, rows: 24 }, 'attach-terminal': { seq: 0 }, 'terminal-input': true, 'get-session-states': [], 'detach-terminal': true, 'unfit-terminal': null, 'set-viewing': true };

function attached(extra: Answers = {}) {
  const link = createFakeLink({ ...answers, ...extra });
  const written: string[] = [];
  const states: AttachState[] = [];
  const attachment = createAttachment({ link, sessionId: 's', screen: { write: (data) => written.push(data), replay: (data) => written.push(`replay:${data}`) }, onState: (state) => states.push(state) });
  return { link, written, states, attachment, last: () => states.at(-1) };
}

test('the program is sized within what fit-terminal takes', () => {
  assert.deepEqual(fitted(5.9, 1), { cols: 20, rows: 5 });
  assert.deepEqual(fitted(900, 900), { cols: 500, rows: 300 });
});

test('it fits, then attaches at the first size, and fits again only when the size changes', async () => {
  const { link, attachment, last } = attached();
  attachment.resize(100, 30);
  attachment.resize(100, 30);
  attachment.resize(90, 30);
  await later();
  assert.deepEqual(
    link.calls.map((call) => call.method),
    ['fit-terminal', 'attach-terminal', 'fit-terminal'],
  );
  assert.equal(last()?.phase, 'live');
  attachment.detach();
  assert.deepEqual([link.callsOf('unfit-terminal'), link.callsOf('detach-terminal')], [[['s']], [['s']]]);
  assert.equal(link.listeners(), 0);
});

test('what comes for its session is written, and a flood attaches again', async () => {
  const { link, written, states, attachment, last } = attached();
  attachment.resize(80, 24);
  await later();
  link.emit('terminal-data', 'other', 'no', 1);
  link.emit('terminal-data', 's', 'out', 3);
  link.emit('terminal-data', 's', 7, 3);
  link.emit('terminal-reset', 's', 'all', 3, null);
  link.emit('terminal-reset', 's', null, 3, null);
  link.emit('projects-changed', 's');
  link.emit('terminal-overflow', 's');
  await later();
  assert.deepEqual(written, ['out', 'replay:all']);
  assert.equal(link.callsOf('attach-terminal').length, 2);
  assert.equal(states.length, 1);
  link.emit('process-exited', 's', 0);
  assert.equal(last()?.phase, 'ended');
  attachment.input('x', true);
  assert.deepEqual(link.callsOf('terminal-input'), []);
});

test('a size another device gives stays until the user types, and the size the computer gives back is taken at once', async () => {
  const { link, attachment, last } = attached();
  link.emit('terminal-size', 's', 40, 20);
  attachment.reclaim();
  attachment.resize(100, 30);
  await later();
  const fits = (): number => link.callsOf('fit-terminal').length;
  link.emit('terminal-size', 's', 100, 30);
  link.emit('terminal-size', 's', 'x', 30);
  link.emit('terminal-size', 's', 40, 20);
  assert.equal(last()?.foreign, true);
  attachment.input('\x1b[O', true);
  attachment.input('\x1b[<35;1;1M', true);
  attachment.input('\x1b[M !!', true);
  attachment.input('answer', false);
  assert.equal(fits(), 1);
  attachment.input('k', true);
  assert.deepEqual([fits(), last()?.foreign], [2, false]);
  link.emit('terminal-size', 's', 40, 20);
  attachment.reclaim();
  assert.equal(fits(), 3);
  link.emit('terminal-size', 's', RELEASED.cols, RELEASED.rows);
  assert.equal(fits(), 4);
});

test('after a screen too small for the program, the output is asked for again, also at the same size', async () => {
  const { link, attachment } = attached();
  attachment.resize(80, 24);
  attachment.shrunk();
  attachment.resize(80, 24);
  attachment.resize(80, 24);
  await later();
  assert.deepEqual(
    link.calls.map((call) => call.method),
    ['fit-terminal', 'attach-terminal', 'fit-terminal', 'attach-terminal'],
  );
  attachment.detach();
});

test('a session with no program has ended; another failure is said', async () => {
  const gone = attached({
    'fit-terminal': () => {
      throw new Error(NOT_RUNNING);
    },
    'attach-terminal': () => {
      throw new Error(NOT_RUNNING);
    },
  });
  gone.attachment.resize(80, 24);
  await later();
  assert.equal(gone.last()?.phase, 'ended');
  gone.attachment.input('x', true);

  const broken = attached({
    'terminal-input': () => {
      throw new Error('pipe closed');
    },
    'detach-terminal': () => {
      throw new Error('gone');
    },
  });
  broken.attachment.resize(80, 24);
  await later();
  broken.attachment.input('x', true);
  await later();
  // A write that is refused is said, and the next one is still sent: the session runs.
  assert.deepEqual([broken.last()?.phase, broken.last()?.error], ['live', 'pipe closed']);
  broken.attachment.input('y', true);
  assert.equal(broken.link.callsOf('terminal-input').length, 2);
  broken.attachment.detach();
});

test('a long paste goes in the pieces the computer takes, none cutting a character', async () => {
  assert.deepEqual(pieces(''), []);
  const long = `${'a'.repeat(65_535)}\u{1F600}b`;
  assert.deepEqual(
    pieces(long).map((piece) => piece.length),
    [65_535, 3],
  );
  assert.equal(pieces(long).join(''), long);
  const { link, attachment, last } = attached({
    'terminal-input': () => {
      throw new Error(NOT_RUNNING);
    },
  });
  attachment.resize(80, 24);
  await later();
  attachment.input('x'.repeat(65_537), true);
  await later();
  assert.deepEqual(
    link.callsOf('terminal-input').map((call) => String(call[1]).length),
    [65_536, 1],
  );
  assert.equal(last()?.phase, 'ended');
});

test('the view says what was not sent', async () => {
  const link = greeting({
    'terminal-input': () => {
      throw new Error('Wrong parameter 2');
    },
  });
  const screen = await show(link);
  await screen.type('a');
  assert.match(await screen.frame(), /Not sent: Wrong parameter 2/);
  await screen.destroy();
});

test('without a key or the focus for some minutes, the session is not seen any more', async () => {
  const link = createFakeLink({ 'set-viewing': true });
  const seen = createSeen(link, 's', 5);
  seen.touch();
  seen.touch();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(link.callsOf('set-viewing'), [['s'], [null]]);
  seen.away();
  assert.equal(link.callsOf('set-viewing').length, 2);
});

test('a terminal that lost the focus is not seen, until a key or the focus', async () => {
  const link = greeting();
  const screen = await show(link);
  await screen.run(() => screen.setup.renderer.emit('blur'));
  assert.deepEqual(link.callsOf('set-viewing'), [['s'], [null]]);
  await screen.type('a');
  assert.deepEqual(link.callsOf('set-viewing').at(-1), ['s']);
  await screen.run(() => screen.setup.renderer.emit('blur'));
  await screen.run(() => screen.setup.renderer.emit('focus'));
  assert.deepEqual(link.callsOf('set-viewing').slice(2), [['s'], [null], ['s']]);
  await screen.destroy();
});

const view = VIEWS[0] ?? assert.fail('no terminal view');

async function show(link: FakeLink, sessionId = 's'): Promise<Rendered> {
  return renderView(view, { sessionId }, link, { width: 80, height: 12 });
}

/** A link whose terminal greets when it is attached. */
function greeting(extra: Answers = {}): FakeLink {
  const link: FakeLink = createFakeLink({
    ...answers,
    'attach-terminal': (id: unknown) => {
      link.emit('terminal-reset', id, 'ready> ', 0, null);
      return { seq: 0 };
    },
    ...extra,
  });
  return link;
}

test('the view shows the terminal and sends what is typed to the session', async () => {
  assert.deepEqual([view.id, view.scope, view.needs], ['terminal.live', 'session', 'attach-terminal']);
  const link = greeting();
  const screen = await show(link);
  assert.match(await screen.frame(), /ready>/);
  await screen.type('a');
  assert.deepEqual(
    link
      .callsOf('terminal-input')
      .map(([, data]) => data)
      .filter((data) => data !== '\x1b[I'),
    ['a'],
  );
  assert.deepEqual(link.callsOf('set-viewing'), [['s']]);
  await screen.run(() => link.emit('terminal-size', 's', 33, 11));
  assert.match(await screen.frame(), /Sized for another device/);
  await screen.run(() => screen.setup.renderer.emit('focus'));
  assert.doesNotMatch(await screen.frame(), /Sized for another device/);
  await screen.destroy();
  assert.deepEqual(link.callsOf('detach-terminal'), [['s']]);
  assert.deepEqual(link.callsOf('set-viewing').at(-1), [null]);
});

test('an ended session is resumed with r, on the same id or on the new one', async () => {
  const resumes: unknown[] = [];
  const link = greeting({
    'launch-session': (spec: unknown) => {
      resumes.push(spec);
      return resumes.length === 1 ? { sessionId: 's' } : { sessionId: 'next' };
    },
    'set-viewing': () => {
      throw new Error('not heard');
    },
  });
  const screen = await show(link);
  await screen.run(() => link.emit('process-exited', 's', 0));
  const ended = await screen.frame();
  assert.match(ended, /not running\. Press r/);
  // What the program wrote stays in sight: it may say why it ended.
  const rows = ended.split('\n');
  assert.notEqual(
    rows.findIndex((row) => row.includes('ready>')),
    -1,
  );
  assert.equal(
    rows.some((row) => row.includes('ready>') && row.includes('not running')),
    false,
  );
  assert.deepEqual(screen.hints(), [{ keys: 'r', label: 'resume' }]);
  await screen.press('r');
  assert.equal(link.callsOf('attach-terminal').length, 2);
  assert.match(await screen.frame(), /ready>/);
  assert.doesNotMatch(await screen.frame(), /not running/);
  await screen.run(() => link.emit('process-exited', 's', 0));
  await screen.press('r');
  assert.deepEqual(resumes, [
    { mode: 'resume', sessionId: 's' },
    { mode: 'resume', sessionId: 's' },
  ]);
  assert.equal(screen.place().target.sessionId, 'next');
  await screen.destroy();
});

test('a failure is said, and so is a resume that does not work', async () => {
  const link = createFakeLink({
    ...answers,
    'attach-terminal': () => {
      throw new Error('no such pipe');
    },
    'launch-session': { error: 'Session not found' },
  });
  const screen = await show(link);
  assert.match(await screen.frame(), /Error: no such pipe · press r/);
  await screen.press('r');
  assert.match(await screen.frame(), /Session not found/);
  await screen.destroy();
});
