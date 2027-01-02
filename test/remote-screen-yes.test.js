// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The questions about the screen, as a paired phone hears of them and answers:
// only one that was let in, and a yes only once the program took its signature.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { appPageEvent } = require('../testing/app-page-event');
const srcPaths = require('../testing/paths');

const { createRemoteApi } = require(srcPaths.file('src/main/remote-api'));
const { bindRemoteScreenYes } = require(srcPaths.file('src/main/remote-screen-yes'));
const { serveScreenYes } = require(srcPaths.file('src/main/app/screen-yes-wiring'));
const { Confirmations } = require(srcPaths.file('src/main/manage/confirmations'));

const WISH = { app: 'Safari', hands: false, minutes: 10 };
const SIGNED = { text: 'dGV4dA==', signature: 'c2lnbmVk' };
const QUESTION = {
  sessionId: 's',
  from: '"Work"',
  tool: 'look_at_screen',
  title: 'Look at "Safari"',
  details: [
    { label: 'Then your Mac asks', value: 'the code 417', here: true },
    { label: 'It sees', value: 'The window' },
  ],
  where: 'computer',
  wish: WISH,
};

function world(t, { isHere = true, signed = async () => {} } = {}) {
  const confirmations = new Confirmations({ changed: () => {} });
  t.after(() => {
    confirmations.closeAll();
  });
  const calls = [];
  const signedYes = {
    isHere,
    phoneOf: async (id) => (id === 'pixel' ? { id: 'ab12', name: 'Pixel' } : null),
    meet: async (...args) => (calls.push(['meet', ...args]), { number: 'bnVt' }),
    add: async (...args) => void calls.push(['add', ...args]),
    textFor: async (wish) => (calls.push(['textFor', wish]), SIGNED.text),
    take: async (...args) => {
      calls.push(['take', ...args]);
      await signed(confirmations);
    },
    takeBack: async (wish) => void calls.push(['takeBack', wish]),
    phones: async () => [{ id: 'ab12', name: 'Pixel' }],
    remove: async (id) => (calls.push(['remove', id]), { ok: true }),
    deviceIsGone: async (id) => void calls.push(['gone', id]),
  };
  const handlers = new Map();
  const sinks = [];
  serveScreenYes({ ipcMain: { handle: (name, handler) => handlers.set(name, handler) }, addSink: (sink) => sinks.push(sink), confirmations: () => confirmations, signedYes });
  const api = createRemoteApi({ getHandler: () => null });
  const call = async (device, method, ...params) => {
    const { result, error } = await api.call(method, params, { device: { id: device, name: 'My phone' } });
    if (error !== undefined) throw new Error(error);
    return result;
  };
  return { confirmations, calls, call, handlers, sinks };
}

test('only a phone that was let in hears of a question about the screen, without the code of the Mac', async (t) => {
  const { confirmations, call } = world(t);
  const { id } = confirmations.request(QUESTION);
  assert.deepEqual([confirmations.list()[0].where, confirmations.list()[0].details.length, 'wish' in confirmations.list()[0]], ['signed', 2, false]);
  assert.deepEqual([confirmations.forPhones(), confirmations.answerFromPhone(id, true)], [[], false]);
  const { can, questions } = await call('pixel', 'get-screen-questions');
  assert.deepEqual([can, questions.map((question) => [question.id, question.details])], ['sign', [[id, [{ label: 'It sees', value: 'The window' }]]]]);
  assert.deepEqual(await call('other', 'get-screen-questions'), { can: 'meet', questions: [] });
  for (const method of ['get-screen-yes-text', 'answer-screen-question']) await assert.rejects(call('other', method, id, ...(method === 'answer-screen-question' ? [false] : [])), /may not say yes/);
});

test('a yes counts once the program took the signature, and a no takes none', async (t) => {
  const { confirmations, call, calls } = world(t);
  const yes = confirmations.request(QUESTION);
  assert.deepEqual(await call('pixel', 'get-screen-yes-text', yes.id), { text: SIGNED.text });
  await assert.rejects(call('pixel', 'answer-screen-question', yes.id, true), /may not say yes/);
  assert.deepEqual(await call('pixel', 'answer-screen-question', yes.id, true, SIGNED), { ok: true });
  assert.equal(await yes.answer, 'yes');
  assert.deepEqual(calls, [
    ['textFor', WISH],
    ['take', 'pixel', SIGNED, WISH],
  ]);
  const no = confirmations.request(QUESTION);
  assert.deepEqual(await call('pixel', 'answer-screen-question', no.id, false), { ok: true });
  assert.equal(await no.answer, 'no');
  assert.deepEqual(await call('pixel', 'answer-screen-question', no.id, true, SIGNED), { ok: false });
  await assert.rejects(call('pixel', 'get-screen-yes-text', no.id), /answered or closed already/);
  assert.equal(calls.length, 2);
});

test('a signature that is refused is no answer: the question stays open', async (t) => {
  const { confirmations, call } = world(t, { signed: () => Promise.reject(new Error('The Mac did not take this signature')) });
  const { id } = confirmations.request(QUESTION);
  await assert.rejects(call('pixel', 'answer-screen-question', id, true, SIGNED), /did not take/);
  assert.equal(confirmations.list().length, 1);
});

test('what was signed is taken back when somebody else answered meanwhile', async (t) => {
  const { confirmations, call, calls } = world(t, { signed: async (open) => void open.answer(open.list()[0].id, false) });
  const { id } = confirmations.request(QUESTION);
  assert.deepEqual(await call('pixel', 'answer-screen-question', id, true, SIGNED), { ok: false });
  assert.deepEqual(calls.at(-1), ['takeBack', WISH]);
});

test('a question that takes no signature is out of reach, and so is one for the computer alone', async (t) => {
  const { confirmations, call } = world(t);
  const { id } = confirmations.request({ ...QUESTION, wish: undefined });
  assert.deepEqual((await call('pixel', 'get-screen-questions')).questions, []);
  assert.deepEqual(await call('pixel', 'answer-screen-question', id, true, SIGNED), { ok: false });
  assert.deepEqual([confirmations.answerSigned(id, true), confirmations.wishOf('none')], [false, null]);
});

test('a phone asks to be let in with its own name, as the computer knows it', async (t) => {
  const { call, calls } = world(t);
  assert.deepEqual(await call('other', 'meet-screen-phone', 'cHJvbWlzZQ=='), { number: 'bnVt' });
  assert.deepEqual(await call('other', 'add-screen-phone', 'a2V5', 'bnVt'), { ok: true });
  assert.deepEqual(calls, [
    ['meet', 'My phone', 'cHJvbWlzZQ=='],
    ['add', 'other', 'a2V5', 'bnVt'],
  ]);
  for (const wrong of ['', 'not base64!', 'A'.repeat(200), 7]) await assert.rejects(call('other', 'meet-screen-phone', wrong));
});

test('a computer that takes no such yes says so', async (t) => {
  const { call } = world(t, { isHere: false });
  assert.deepEqual(await call('pixel', 'get-screen-questions'), { can: 'nothing', questions: [] });
  await assert.rejects(call('pixel', 'meet-screen-phone', 'cHJvbWlzZQ=='), /takes no yes/);
  bindRemoteScreenYes(undefined);
  assert.deepEqual(await call('pixel', 'get-screen-questions'), { can: 'nothing', questions: [] });
});

test('the settings list the phones and take one away; a device that is no longer paired loses its key', async (t) => {
  const { handlers, calls, sinks } = world(t);
  assert.deepEqual(await handlers.get('get-screen-phones')(null), { isHere: true, phones: [{ id: 'ab12', name: 'Pixel' }] });
  assert.equal((await handlers.get('remove-screen-phone')(null, 'ab12')).ok, false, 'not from a device');
  assert.deepEqual(await handlers.get('remove-screen-phone')(appPageEvent(), 'ab12'), { ok: true });
  for (const sink of sinks) {
    sink('remote-device-removed', ['pixel']);
    sink('something-else', ['pixel']);
  }
  assert.deepEqual(calls.at(-1), ['gone', 'pixel']);
});
