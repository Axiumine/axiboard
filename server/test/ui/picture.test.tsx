// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The picture component: what it draws, what it says of what it cannot, and that it gives the picture back.
import { ImageRenderable, type Renderable } from '@opentui/core';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useState, type ReactNode } from 'react';
import { MOST_PICTURE_BYTES, Picture } from '../../src/ui/picture';
import { createFakeLink } from '../support/fake-link';
import { png } from '../support/png';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

const draw = (node: ReactNode): Promise<Rendered> => renderInShell(node, createHosts(createFakeLink(), 'x.y', {}), { width: 80, height: 20 });

const bytesOf = (text: string): string => Buffer.from(text, 'latin1').toString('base64');

function imageIn(node: Renderable): ImageRenderable | undefined {
  if (node instanceof ImageRenderable) return node;
  return node
    .getChildren()
    .map(imageIn)
    .find((found) => found !== undefined);
}

/** A 1 by 1 GIF. */
const GIF = 'R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';

test('a picture is drawn with its name, type, size and pixels under it, and given back when it goes', async () => {
  const state: { set?: (base64: string | null) => void } = {};
  function Probe(): ReactNode {
    const [base64, setBase64] = useState<string | null>(png(4, 2));
    state.set = setBase64;
    return base64 === null ? (
      <text>gone</text>
    ) : (
      <Picture base64={base64} name="logo.png">
        <text>more</text>
      </Picture>
    );
  }
  const screen = await draw(<Probe />);
  assert.match(await screen.frame(), /logo\.png · PNG picture · \d+ B · 4 × 2[\s\S]*more/);
  const image = imageIn(screen.setup.renderer.root);
  assert.ok(image?.image);
  await screen.run(() => state.set?.(GIF));
  assert.match(await screen.frame(), /GIF picture · \d+ B · 1 × 1/);
  await screen.run(() => state.set?.(null));
  assert.match(await screen.frame(), /gone/);
  assert.equal(image.isDestroyed, true);
  assert.equal(image.image, null);
  await screen.destroy();
});

test('what is not a picture the terminal draws says why, with its name, type and size', async () => {
  for (const [name, said] of [
    ['drawing.svg', 'SVG picture'],
    ['noname', 'Picture'],
  ] as const) {
    const screen = await draw(<Picture base64={bytesOf('<svg/>')} name={name} />);
    const frame = await screen.frame();
    assert.ok(frame.includes(`The terminal cannot show this file. ${name} · ${said} · 6 B`), frame);
    assert.equal(imageIn(screen.setup.renderer.root), undefined);
    await screen.destroy();
  }
});

test('bytes that cannot be decoded fall back to what the caller draws', async () => {
  for (const head of ['\u0089PNG broken', '\u00ff\u00d8\u00ff broken', 'RIFF....WEBP broken']) {
    const screen = await draw(<Picture base64={bytesOf(head)} name="a" fallback={(reason) => <text>{`no: ${reason}`}</text>} />);
    assert.match(await screen.frame(), /no: The terminal cannot show this file\./);
    await screen.destroy();
  }
});

test('a picture of too many bytes or too many pixels says it is too large', async () => {
  const heavy = Buffer.alloc(MOST_PICTURE_BYTES + 1);
  heavy.write('\u0089PNG', 'latin1');
  for (const base64 of [heavy.toString('base64'), png(20_000, 1)]) {
    const screen = await draw(<Picture base64={base64} name="big.png" />);
    assert.match(await screen.frame(), /The picture is too large to draw\./);
    await screen.destroy();
  }
});
