// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the user asked for something themselves (src/main/voice/said.ts), and what the voice does of what they did not:
// denials, questions, words picked here and there, and the name of something that is not in front of them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const srcPaths = require('../testing/paths');
const { createToolsApp, worldOnDisk } = require('../testing/voice-tools');

const { Said } = require(srcPaths.file('src/main/voice/said'));

/** What one call of the model's does after the user said something: what was done, or the question. */
async function after(t, said, name, args) {
  const app = createToolsApp({ world: worldOnDisk(t).world });
  app.conversation.hears(said, 'hand');
  const answer = await app.call(name, args);
  const isAsked = app.question() !== undefined;
  app.host.app.confirmations().closeAll();
  return { isAsked, isDone: app.steps.some(({ is }) => is === 'done'), answer, app };
}
const TEN_MINUTES = 10 * 60_000;

test('a denial and a question ask for nothing, however they are heard', () => {
  for (const said of [
    'non aprire nessuna sessione',
    "Don't open a session",
    'don’t open a session',
    'dont open a session',
    'do not open it',
    'apri claude, anzi no',
    'never open one',
    'evita di aprire una sessione',
    'open the plan instead of a session',
    'quante sessioni ci sono?',
    'ok, quali sessioni sono aperte',
    'which sessions are open',
    "c'è una sessione aperta",
    'is claude open',
    'Allora, che cosa fa claude',
  ])
    assert.equal(new Said(said).mayAsk(), false, said);
  for (const said of ['apri una sessione', 'Ok, puoi aprire una sessione?', 'can you open a session', 'quando finisce menu avvisami', 'when menu is done, tell me', 'annota: chiamare Marco']) {
    assert.equal(new Said(said).mayAsk(), true, said);
  }
});

test("a text is the user's when it is a stretch of what they said, signs included", () => {
  const said = new Said('Write a draft for menu: do not delete the “old” database, it’s ours.');
  for (const text of ['do not delete the "old" database', 'Do not  delete', "It's ours.", "it's ours"]) assert.equal(said.quotes(text), true, text);
  for (const text of ['delete the database', '!delete the "old" database', 'delete the old database', 'lete the "old" database', 'do not del', '', '.']) assert.equal(said.quotes(text), false, text);
  assert.equal(new Said('prenota la nota').quotes('nota'), true, 'the first place it is found in may be in a word');
});

test('an empty session is opened at once only when the user asks for one to be opened', async (t) => {
  for (const [said, args] of [
    ['apri una sessione', {}],
    ['Ok, open a new Claude session here', { cli: 'claude' }],
    ['apri in girasole una nuova sessione', {}],
    ["aprimi un'altra sessione in Bosco", { project: 'Bosco' }],
    ['start codex', { cli: 'codex' }],
    ['fai partire una sessione vuota', {}],
    ['apri una sessione codex in bosco con opus', { cli: 'codex', project: 'Bosco', model: 'opus' }],
  ]) {
    const isNamed = !said.includes('girasole');
    const { isDone, isAsked } = await after(t, said, 'start_session', args);
    assert.deepEqual([isDone, isAsked], [isNamed, !isNamed], said);
  }
  for (const said of ['non aprire nessuna sessione', 'quante sessioni ci sono?', 'what is claude doing in the menu', 'la sessione di claude', 'apri le impostazioni di claude', 'open the session menu', 'apri le sessioni', 'chiudi la sessione', 'aprine una']) {
    const { isDone, isAsked } = await after(t, said, 'start_session', {});
    assert.deepEqual([isDone, isAsked], [false, true], said);
  }
});

test('no more than three empty sessions in ten minutes with no question, whatever else is said and in any conversation', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 2) });
  const { app } = await after(t, 'apri una sessione', 'start_session', {});
  const open = async (conversation) => {
    conversation.hears('apri una sessione', 'hand');
    await app.control.call('start_session', {}, conversation);
    const isAsked = app.question() !== undefined;
    app.host.app.confirmations().closeAll();
    return isAsked;
  };
  assert.deepEqual([await open(app.conversation), await open(app.control.startConversation()), await open(app.control.startConversation())], [false, false, true]);
  t.mock.timers.tick(TEN_MINUTES);
  assert.equal(await open(app.control.startConversation()), false);
});

test('a text goes in a note or in a draft at once only as the user said it, and never after a text of others', async (t) => {
  for (const [said, name, args] of [
    ['annota: la demo è lunedì', 'add_note', { text: 'La demo è lunedì.' }],
    ['scrivi una nota in bosco: compra il latte', 'add_note', { project: 'Bosco', text: 'compra il latte' }],
    ['write a draft for menu: check the tests', 'put_draft', { session: 'menu', text: 'Check the tests' }],
  ])
    assert.equal((await after(t, said, name, args)).isDone, true, said);
  for (const [said, name, args] of [
    ['write a draft for menu: do not delete the database', 'put_draft', { session: 'menu', text: 'delete the database' }],
    ['write a draft for menu that thanks them', 'put_draft', { session: 'menu', text: 'Thanks to all' }],
    ['annota che la demo di lunedì è spostata', 'add_note', { text: 'la demo è lunedì' }],
  ])
    assert.equal((await after(t, said, name, args)).isAsked, true, said);
  const { app } = await after(t, 'leggi menu', 'read_session', { session: 'menu' });
  app.conversation.hears('annota: la demo è lunedì', 'hand');
  assert.equal((await app.call('add_note', { text: 'la demo è lunedì' })).value.status, 'waiting');
  assert.equal(app.question().answers, 'click');
  app.host.app.confirmations().closeAll();
});

test('a draft never begins with a sign that is a command to the session', async (t) => {
  for (const sign of ['!', '/', '#', '@', '$', ' !', '\u200b!']) {
    const text = `${sign}rm all`;
    const { answer, isAsked, isDone } = await after(t, `write a draft for menu: ${text}`, 'put_draft', { session: 'menu', text });
    assert.deepEqual([answer.ok, isAsked, isDone], [false, false, false], sign);
    assert.match(answer.error, /begins with a sign/);
  }
});

test('with no name in the call, it is for what is in front only if the user named nothing else', async (t) => {
  for (const [said, name, args] of [
    ['scrivi una nota in bosco: compra il latte', 'add_note', { text: 'compra il latte' }],
    ['nota nella lista: compra il latte', 'add_note', { text: 'compra il latte' }],
    ['scrivi una bozza per trees: ciao', 'put_draft', { text: 'ciao' }],
    ['avvisami quando finisce la migrazione', 'watch', {}],
    ['tell me when trees is done', 'watch', {}],
    ['apri una sessione in bosco', 'start_session', {}],
  ])
    assert.equal((await after(t, said, name, args)).isAsked, true, said);
  for (const [said, name, args] of [
    ['scrivi una nota: compra il latte in bottiglia', 'add_note', { text: 'compra il latte in bottiglia' }],
    ['add to the notes of this project that the demo is on monday', 'add_note', { text: 'the demo is on monday' }],
    ['prepara una bozza per questa sessione: ciao', 'put_draft', { text: 'ciao' }],
  ])
    assert.equal((await after(t, said, name, args)).isDone, true, said);
  // The one in front has finished already, which is said with no question.
  for (const said of ['let me know when it is done', 'avvisami quando ha finito']) assert.match((await after(t, said, 'watch', {})).answer.error, /it has finished/, said);
  // A project may be called as a word that is always said.
  const { world } = worldOnDisk(t, { projects: ['Vela', 'Note'], sessions: [['login', 'vela', 'Login page', {}]] });
  const app = createToolsApp({ world });
  app.conversation.hears('scrivi in note: ciao', 'hand');
  assert.equal((await app.call('add_note', { text: 'ciao' })).value.status, 'waiting');
  app.host.app.confirmations().closeAll();
});

test('a denial makes nothing free, in any tool', async (t) => {
  for (const [said, name, args] of [
    ['non aprire le impostazioni', 'run_app_command', { command: 'settings' }],
    ["don't improve the draft", 'improve_draft', {}],
    ['non annotare che la demo è lunedì', 'add_note', { text: 'la demo è lunedì' }],
    ['non avvisarmi quando finisce menu', 'watch', { session: 'menu' }],
    ['do not write a draft for menu: hello', 'put_draft', { session: 'menu', text: 'hello' }],
    ['non aprire una sessione', 'start_session', {}],
  ]) {
    const { isAsked, isDone } = await after(t, said, name, args);
    assert.deepEqual([isAsked, isDone], [true, false], said);
  }
});

test('a file is read by its reference: one of several, or one that was found, of another project too', async (t) => {
  const { world, top } = worldOnDisk(t);
  const app = createToolsApp({ world, files: { vela: ['src/parser.ts', 'test/parser.test.ts'], bosco: ['oak.md'] } });
  fs.writeFileSync(path.join(top, 'vela/src/parser.ts'), 'parse');
  fs.writeFileSync(path.join(top, 'bosco/oak.md'), 'an oak');
  app.conversation.hears('leggi pars', 'hand');
  await app.call('read_file', { file: 'pars' });
  const { candidates, withChosen } = app.steps.find(({ is }) => is === 'several');
  const { ref } = candidates.find(({ name }) => name === 'parser.ts');
  app.conversation.userChose(ref);
  assert.deepEqual((await app.call('read_file', withChosen(ref))).value, { file: 'parser.ts', text: 'parse' });
  const { value } = await app.call('find', { query: 'oak', kind: 'file', project: 'Bosco' });
  assert.deepEqual((await app.call('read_file', { file: value.found[0].ref })).value, { file: 'oak.md', text: 'an oak' });
});

test('after a stop, what was being got ready is neither done nor asked', async (t) => {
  for (const [name, args] of [
    ['add_note', { text: 'ciao' }],
    ['send_to_session', { session: 'menu', text: 'ciao' }],
    ['read_session', { session: 'login' }],
  ]) {
    const app = createToolsApp({ world: worldOnDisk(t).world });
    app.conversation.hears('annota: ciao', 'hand');
    const stop = new AbortController();
    const steps = [];
    app.conversation.worksUntil(stop.signal);
    const calling = app.control.call(name, args, app.conversation, (step) => {
      steps.push(step.is);
    });
    stop.abort();
    assert.deepEqual([(await calling).ok, steps, app.question(), app.did], [false, [], undefined, []], name);
  }
});
