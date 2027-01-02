// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A frame that cannot be drawn: the pictures go off, the person is told, and no key acts until the screen draws again.
import { useKeyboard, usePaste } from '@opentui/react';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFrameGuard } from '../../src/ui/frame-guard';
import { createStore, useStore } from '../../src/ui/store';
import { draw } from '../support/harness';
import { pressKey } from '../support/keys';
import { pngOfRows } from '../support/png';

/** As OpenTUI writes it (0.9.19). */
const FAILED = '[CliRenderer] Native frame render failed; waiting for the next render request to force repaint';

test('a frame that fails on a picture takes the pictures off and the screen draws again', async (context) => {
  const guard = createFrameGuard();
  const lines: string[] = [];
  const log = guard.watch((text) => lines.push(text));
  // The console goes to the log, as the guard of stderr has it (output-guard.ts).
  context.mock.method(console, 'error', (...said: unknown[]) => log(said.join(' ')));
  // Past the check of ui/picture.tsx, as a picture that it did not foresee: one row of data under a header of four.
  const broken = new Uint8Array(Buffer.from(pngOfRows(4, 1), 'base64'));
  const shown = createStore(false);
  function Page() {
    const off = useStore(guard.picturesOff);
    const pictured = useStore(shown) && !off;
    return (
      <box flexDirection="column" width="100%" height="100%">
        <text>{off ? 'pictures off' : 'pictures on'}</text>
        {pictured ? <image source={broken} width={8} height={4} /> : null}
      </box>
    );
  }
  const screen = await draw(<Page />, { width: 40, height: 10 });
  const told: string[] = [];
  guard.follow(screen.setup.renderer, (text) => told.push(text));
  await screen.run(() => shown.set(() => true));
  assert.match(await screen.frame(), /pictures off/);
  assert.deepEqual(told, ['The screen could not be drawn: pictures are off until Axiboard Server starts again.']);
  assert.ok(
    lines.some((line) => line.includes('Native frame render failed')),
    lines.join('\n'),
  );
  await screen.destroy();
});

test('until a frame is drawn no key and no paste acts, and a second failure says nothing more', async () => {
  const guard = createFrameGuard();
  const lines: string[] = [];
  const log = guard.watch((text) => lines.push(text));
  const heard: string[] = [];
  function Page() {
    useKeyboard((key) => heard.push(key.name));
    usePaste(() => heard.push('paste'));
    return <text>page</text>;
  }
  // Before there is a screen there is nothing to take off it.
  log(FAILED);
  const screen = await draw(<Page />, { width: 40, height: 10 });
  const told: string[] = [];
  guard.follow(screen.setup.renderer, (text) => told.push(text));
  log('another line');
  log(FAILED);
  log(FAILED);
  // Nothing is drawn yet.
  pressKey(screen.setup.mockInput, 'x');
  await screen.setup.mockInput.pasteBracketedText('yes');
  assert.deepEqual(heard, []);
  await screen.settle();
  assert.equal(told.length, 1);
  assert.equal(guard.picturesOff.get(), true);
  await screen.press('y');
  await screen.paste('no');
  assert.deepEqual(heard, ['y', 'paste']);
  assert.deepEqual(lines, [FAILED, 'another line', FAILED, FAILED]);
  await screen.destroy();
});
