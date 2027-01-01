// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list with no editor to stand over is not drawn.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CompletionList } from '../../../src/views/files/code-popups';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell } from '../../support/render-view';

test('with no textarea there is no place for the list', async (t) => {
  const item = { label: 'alpha', detail: '', doc: '', filter: 'alpha', sort: 'alpha', insert: 'alpha', from: 0, snippet: false, extra: [] };
  const list = <CompletionList area={{ current: null }} frame={{ current: null }} items={[item]} selected={0} />;
  const screen = await renderInShell(list, createHosts(createFakeLink(), 'files.editor', {}));
  t.after(() => screen.destroy());
  assert.doesNotMatch(await screen.frame(), /alpha/);
});
