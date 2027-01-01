// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The History's two channels as a terminal takes them: a picture with its bytes, and a question already asked.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Desktop } from '../../src/engine/desktop.cjs';
import { gitGraphDoors } from '../../src/engine/git-graph-doors';
import { agreeing, dialog } from '../../src/electron/dialog';

const doors = (fn: (event: object, ...args: unknown[]) => unknown, previewAsset: Desktop['previewAsset'] = () => Promise.resolve(new Response('png'))) => gitGraphDoors({ getHandler: (channel) => (channel === 'absent' ? null : { kind: 'handle', fn }), previewAsset });

const call = (get: ReturnType<typeof doors>, channel: string, ...args: unknown[]): Promise<unknown> => Promise.resolve(get(channel)?.fn({}, ...args));

test('any other channel is the handler itself, and one that is not there stays so', async () => {
  const get = doors(() => 'same');
  assert.equal(await call(get, 'get-git-graph-remotes'), 'same');
  assert.equal(get('absent'), null);
});

test("an author's picture comes with its bytes, when its address serves them", async () => {
  const asked: string[] = [];
  const serve = (request: Request): Promise<Response> => {
    asked.push(request.url);
    return Promise.resolve(new Response('png'));
  };
  assert.deepEqual(
    await call(
      doors(() => ({ ok: true, url: 'axiboard-preview://abc/x.png' }), serve),
      'get-git-graph-avatar-url',
    ),
    { ok: true, url: 'axiboard-preview://abc/x.png', picture: Buffer.from('png').toString('base64') },
  );
  assert.deepEqual(asked, ['axiboard-preview://abc/x.png']);
  assert.deepEqual(
    await call(
      doors(() => ({ ok: true, url: null })),
      'get-git-graph-avatar-url',
    ),
    { ok: true, url: null },
  );
  assert.equal(
    await call(
      doors(() => 'odd'),
      'get-git-graph-avatar-url',
    ),
    'odd',
  );
  const gone = (): Promise<Response> => Promise.resolve(new Response(null, { status: 404 }));
  assert.deepEqual(
    await call(
      doors(() => ({ url: 'axiboard-preview://abc/y.png' }), gone),
      'get-git-graph-avatar-url',
    ),
    { url: 'axiboard-preview://abc/y.png' },
  );
});

const ASKED = { message: 'Send the addresses to "git.example.com"?', buttons: ['Cancel', 'Confirm'], cancelId: 0 };

test('the question that names the host agreed to is confirmed, and no other', async () => {
  const handler = async (): Promise<number> => (await dialog.showMessageBox({}, ASKED)).response;
  assert.equal(await call(doors(handler), 'confirm-git-graph-avatars-gitlab-host', 'p', '/work/app', 'git.example.com'), 1);
  assert.equal(await call(doors(handler), 'confirm-git-graph-avatars-gitlab-host', 'p', '/work/app', 'other.example.com'), 0);
  assert.equal((await dialog.showMessageBox({}, ASKED)).response, 0);
  assert.equal(
    agreeing('x', () => dialog.showMessageBoxSync({ message: 'Delete "x"?', buttons: ['Cancel', 'Delete'], cancelId: 0 })),
    0,
  );
  const twice = agreeing('git.example.com', () => [dialog.showMessageBoxSync(ASKED), dialog.showMessageBoxSync(ASKED)]);
  assert.deepEqual(twice, [1, 0]);
});
