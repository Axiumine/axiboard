// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// While Axiboard uses the screen: what is said goes to whoever can be stopped by it, with no need of the name, and is no command.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { Listener } = require(srcPaths.file('src/main/listening/listener'));

function setUp(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const streams = [];
  const commands = [];
  const states = [];
  const hardware = { isOpen: false };
  const listener = new Listener({
    microphone: {
      open: () => {
        hardware.isOpen = true;
      },
      close: () => {
        hardware.isOpen = false;
      },
    },
    open: ({ mode, onEvent }) => {
      const stream = { mode, tell: onEvent, isCancelled: false };
      const text = new Promise((resolve) => {
        stream.write = resolve;
      });
      streams.push(stream);
      return {
        push: () => {},
        close: () => text,
        cancel: () => {
          stream.isCancelled = true;
        },
      };
    },
    onCommand: (command) => {
      commands.push(command);
    },
    onState: (state) => {
      states.push(state);
    },
    onLevel: () => {},
  });
  /** What `during` gives, in order. */
  const heard = [];
  return {
    listener,
    streams,
    commands,
    states,
    hardware,
    heard,
    engine: () => streams.at(-1),
    state: () => listener.state,
    during: () =>
      listener.during((said) => {
        heard.push(said);
      }),
    wait: (ms) => {
      t.mock.timers.tick(ms);
    },
  };
}

test('every sentence goes to who asked for it and to nobody else, with the name before it or not', (t) => {
  const { listener, streams, commands, states, heard, engine, state, during } = setUp(t);
  listener.setAlways(true);
  assert.deepEqual([engine().mode, state().isForStop], ['calls', false]);
  const end = during();
  assert.deepEqual([streams[0].isCancelled, engine().mode, state().mode, state().isForStop], [true, 'all', 'always', true]);
  engine().tell({ type: 'opened' });
  engine().tell({ type: 'text', text: 'Pausa.', startedAt: 10 });
  engine().tell({ type: 'called', text: 'riprendi', startedAt: 20 });
  assert.deepEqual(heard, [
    { text: 'Pausa.', startedAt: 10 },
    { text: 'riprendi', startedAt: 20 },
  ]);
  streams[0].tell({ type: 'called', text: 'apri il terminale', startedAt: 5 });
  end();
  assert.deepEqual([streams[1].isCancelled, engine().mode, state().isForStop], [true, 'calls', false]);
  streams[1].tell({ type: 'text', text: 'Stop.', startedAt: 30 });
  assert.equal(heard.length, 2, 'what was said to the one before is thrown away with it');
  engine().tell({ type: 'called', text: 'apri il terminale', startedAt: 40 });
  assert.deepEqual(commands, [{ text: 'apri il terminale', startedAt: 40, by: 'name' }]);
  assert.doesNotMatch(JSON.stringify(states), /Pausa|riprendi|terminale/);
});

test('the name alone is no invitation to say a command, and what is said after it is heard as the rest', (t) => {
  const { listener, heard, engine, state, during, wait } = setUp(t);
  listener.setAlways(true);
  during();
  engine().tell({ type: 'called', text: '', startedAt: 10 });
  assert.equal(state().isCalled, false);
  engine().tell({ type: 'text', text: 'Pausa.', startedAt: 20 });
  engine().tell({ type: 'called', text: '', startedAt: 40 });
  wait(8000);
  engine().tell({ type: 'text', text: 'Stop.', startedAt: 9000 });
  assert.deepEqual(
    heard.map(({ text }) => text),
    ['Pausa.', 'Stop.'],
  );
});

test('it never opens the microphone: only always listening does, before or after it begins', (t) => {
  const { listener, streams, hardware, state, during, engine } = setUp(t);
  const end = during();
  assert.deepEqual([streams.length, hardware.isOpen, state().mode, state().isForStop], [0, false, 'off', false]);
  listener.setAlways(true);
  assert.deepEqual([engine().mode, state().isForStop], ['all', true]);
  listener.setAway('unseen', true);
  assert.deepEqual([hardware.isOpen, engine().isCancelled], [false, true]);
  listener.setAway('unseen', false);
  assert.deepEqual([hardware.isOpen, engine().mode], [true, 'all']);
  listener.setAlways(false);
  end();
  assert.deepEqual([streams.length, hardware.isOpen], [2, false]);
});

test('the shortcut still opens a command, and after it all is heard again', async (t) => {
  const { listener, commands, heard, engine, state, during } = setUp(t);
  listener.setAlways(true);
  during();
  listener.openCommand();
  assert.deepEqual([engine().mode, state().mode, state().isForStop], ['dictation', 'command', false]);
  const command = engine();
  command.tell({ type: 'text', text: 'Stop.', startedAt: 7 });
  listener.openCommand();
  assert.deepEqual([engine().mode, state().isForStop], ['all', true]);
  command.write('Stop.');
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
  assert.deepEqual([commands, heard], [[{ text: 'Stop.', startedAt: 7, by: 'hand' }], []]);
});

test('the end of one is not the end of the next', (t) => {
  const { listener, streams, heard, engine, state, during } = setUp(t);
  listener.setAlways(true);
  const first = during();
  const later = [];
  const second = listener.during((said) => {
    later.push(said.text);
  });
  first();
  first();
  assert.deepEqual([state().isForStop, streams.length], [true, 3]);
  engine().tell({ type: 'text', text: 'Stop.', startedAt: 1 });
  assert.deepEqual([heard, later], [[], ['Stop.']]);
  second();
  assert.equal(engine().mode, 'calls');
});

test('whoever hears the word may end it there and then', (t) => {
  const { listener, streams, engine, state } = setUp(t);
  listener.setAlways(true);
  const end = listener.during(() => {
    end();
  });
  engine().tell({ type: 'text', text: 'Stop.', startedAt: 1 });
  assert.deepEqual([streams.length, engine().mode, state().isForStop, engine().isCancelled], [3, 'calls', false, false]);
});

test('a sentence that was lost may have been a stop: the sign says so, until the next one', (t) => {
  const { listener, engine, state, during } = setUp(t);
  listener.setAlways(true);
  engine().tell({ type: 'skipped' });
  assert.equal(state().problem, null);
  const end = during();
  engine().tell({ type: 'skipped' });
  assert.match(state().problem, /a sentence was lost/);
  engine().tell({ type: 'text', text: 'Stop.', startedAt: 1 });
  assert.equal(state().problem, null);
  engine().tell({ type: 'skipped' });
  end();
  assert.equal(state().problem, null);
});
