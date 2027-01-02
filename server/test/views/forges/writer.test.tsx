// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Writing in place of a page (writer.tsx): the draft, the preview, and when the draft goes.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import type { Changed } from '../../../src/views/forges/hooks';
import { Under, useWriter, type Writes } from '../../../src/views/forges/writer';
import { harness, type Harnessed, type Said } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

function Probe({ given, seen }: Readonly<{ given: Writes; seen: (context: Writes) => void }>): ReactNode {
  const writer = useWriter(given, 'repo:5', true);
  seen(writer.context);
  return (
    <>
      <Under hidden={writer.writing}>
        <text>the page</text>
      </Under>
      {writer.box}
    </>
  );
}

interface Shown {
  readonly screen: Rendered;
  readonly h: Harnessed;
  readonly now: () => Writes;
}

async function show(t: TestContext, said: readonly Said[] = []): Promise<Shown> {
  const h = harness({}, said);
  const seen: Writes[] = [];
  const screen = await renderInShell(<Probe given={{ dialogs: h.dialogs, change: h.change }} seen={(context) => seen.push(context)} />, createHosts(h.link, 'test', {}), { width: 100, height: 30 });
  t.after(screen.destroy);
  return {
    screen,
    h,
    now: () => {
      const last = seen.at(-1);
      assert.ok(last);
      return last;
    },
  };
}

/** Asks for a text, and keeps what came of it. */
async function ask({ screen, now }: Shown, initial = '', label = ''): Promise<(string | null)[]> {
  const got: (string | null)[] = [];
  await screen.run(() => {
    void now()
      .dialogs.prompt({ title: 'Comment', verb: 'send', multiline: true, ...(initial ? { initial } : {}), ...(label ? { label } : {}) })
      .then((text) => got.push(text));
  });
  return got;
}

const answer = (said: Changed) => (): Promise<Changed> => Promise.resolve(said);

test('a short question goes to the dialog, as before', async (t) => {
  const shown = await show(t, ['title']);
  assert.equal(await shown.now().dialogs.prompt({ title: 'Edit title', verb: 'save' }), 'title');
  assert.equal(shown.h.asked[0]?.title, 'Edit title');
});

test('what is written is kept through escape, previewed, started over and sent', async (t) => {
  // "Start over" is asked twice: no, then yes.
  const shown = await show(t, [false, true]);
  const first = await ask(shown, 'Start', 'To ann');
  const frame = await shown.screen.frame();
  assert.match(frame, /Comment/);
  assert.match(frame, /To ann/);
  assert.doesNotMatch(frame, /the page/);
  await shown.screen.type(' **more**');
  await shown.screen.press('ctrl+p');
  assert.match(await shown.screen.frame(), /Comment · preview/);
  await shown.screen.press('ctrl+p', 'escape');
  assert.deepEqual(first, [null]);
  assert.match(await shown.screen.frame(), /the page/);

  const again = await ask(shown, 'Start', 'To ann');
  assert.match(await shown.screen.frame(), /Start \*\*more\*\*/);
  await shown.screen.press('ctrl+r');
  assert.equal(shown.h.asked.at(-1)?.title, 'Start over?');
  assert.match(await shown.screen.frame(), /Start \*\*more\*\*/);
  await shown.screen.press('ctrl+r');
  assert.doesNotMatch(await shown.screen.frame(), /more/);
  // With nothing written there is nothing to ask.
  await shown.screen.press('ctrl+r');
  assert.equal(shown.h.asked.length, 2);
  await shown.screen.press('ctrl+s');
  assert.deepEqual(again, ['Start']);
});

test('a draft goes once the forge has taken it, and stays when it has not', async (t) => {
  const shown = await show(t);
  await ask(shown);
  await shown.screen.type('Nice');
  await shown.screen.press('ctrl+s');
  assert.equal(await shown.now().change.send(answer({ ok: false, error: 'no' }), 'done', 'failed'), false);
  await ask(shown);
  assert.match(await shown.screen.frame(), /Nice/);
  await shown.screen.press('ctrl+s');
  assert.equal(await shown.now().change.send(answer({ ok: true }), 'done', 'failed'), true);
  await ask(shown);
  assert.doesNotMatch(await shown.screen.frame(), /Nice/);
  await shown.screen.press('ctrl+p');
  assert.match(await shown.screen.frame(), /Nothing to preview\./);
  await shown.screen.press('ctrl+s');
  // Nothing written, nothing to drop.
  assert.equal(await shown.now().change.send(answer({ ok: true }), 'done', 'failed'), true);
});

test('a form that holds the text itself is told so, and no draft of it stays', async (t) => {
  const h = harness({});
  const got: (string | null)[] = [];
  const seen: Writes[] = [];
  function Held(): ReactNode {
    const writer = useWriter({ dialogs: h.dialogs, change: h.change }, 'repo:new', true, true);
    seen.push(writer.context);
    return writer.box;
  }
  const screen = await renderInShell(<Held />, createHosts(h.link, 'test', {}), { width: 100, height: 30 });
  t.after(screen.destroy);
  const write = (): Promise<void> =>
    screen.run(() => {
      void seen
        .at(-1)
        ?.dialogs.prompt({ title: 'Description', verb: 'set', multiline: true })
        .then((text) => got.push(text));
    });
  await write();
  assert.match(await screen.frame(), /ctrl\+s keeps the text/);
  assert.ok(screen.hints().some((hint) => hint.label === 'done'));
  await screen.type('Mine');
  await screen.press('ctrl+s');
  assert.deepEqual(got, ['Mine']);
  await write();
  assert.doesNotMatch(await screen.frame(), /Mine/);
});
