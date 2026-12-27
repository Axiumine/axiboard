// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A command given to the local model (src/main/voice/thinking.ts), with a model whose answers the test writes: the user
// is told what the app did, never what the model says it did, and all of it stops when they say something else.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { createToolsApp, worldOnDisk } = require('../testing/voice-tools');

const { Thinking } = require(srcPaths.file('src/main/voice/thinking'));
const { ModelProblem } = require(srcPaths.file('src/main/local-model/problem'));

const settled = async () => {
  for (let turn = 0; turn < 60; turn += 1) await new Promise(setImmediate);
};
const says = (text) => ({ text, calls: [], isReadAgain: false, isCut: false });
const calls = (...all) => ({ text: '', calls: all.map(([name, args = {}]) => ({ name, args })), isReadAgain: false, isCut: false });

/** `answers`: what the model gives at each step, in order; an error is thrown, and a function is called first. */
function setUp(t, ...answers) {
  const { world } = worldOnDisk(t);
  const app = createToolsApp({ world });
  // A question that nobody answers would wait for its minute.
  t.after(() => {
    app.host.app.confirmations().closeAll();
  });
  const asked = [];
  const errors = [];
  const clock = { now: 1000 };
  const model = {
    note: () => '',
    isChosen: () => true,
    warmed: [],
    warm: async (beginning) => {
      model.warmed.push(beginning);
    },
    step: async ({ messages, tools }, signal) => {
      asked.push({ messages: structuredClone(messages), tools });
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return typeof answer === 'function' ? answer(signal) : answer;
    },
  };
  const thinking = new Thinking({ model, control: app.control, now: () => clock.now, log: { error: (...args) => errors.push(args) } });
  const audience = () => {
    const stop = new AbortController();
    const seen = { turn: {}, chosen: null, offered: null, stop };
    return Object.assign(seen, {
      signal: stop.signal,
      show: (change) => {
        Object.assign(seen.turn, change);
      },
      choose: (shown, choices) => {
        seen.chosen = choices;
      },
      offer: (things) => {
        seen.offered = things;
      },
      look: (looking) => {
        seen.looking = looking;
      },
    });
  };
  /** Says it, and gives what the user sees. */
  const say = async (said) => {
    const seen = audience();
    await thinking.ask({ text: said, by: 'hand' }, seen);
    return seen;
  };
  return { ...app, app: app.answers, thinking, model, asked, errors, clock, answers, say, audience };
}
const told = ({ turn: { state, action, name, outcome } }) => [state, action, name, outcome];

test('it is ready when a model is chosen, and is made ready with the words and the tools of every command', async (t) => {
  const app = setUp(t);
  assert.equal(app.thinking.isReady(), true);
  await app.thinking.warm();
  assert.equal(app.model.warmed[0].tools.length, app.control.tools().length);
  app.answers.push(says('Ciao.'));
  await app.say('ciao');
  assert.deepEqual(
    app.asked[0].messages,
    [
      { role: 'system', content: app.model.warmed[0].system },
      { role: 'user', content: 'ciao' },
    ],
    'the same beginning, to the letter',
  );
});

test('an action ends the command, and the app says how it ended', async (t) => {
  const app = setUp(t, calls(['put_draft', { text: 'Go on' }]));
  assert.deepEqual(told(await app.say('scrivi go on')), ['done', 'Write a draft in', 'Login page', 'The draft is there. Nothing was sent.']);
  assert.deepEqual([app.did, app.asked.length], [[['put', 'login', 'Go on']], 1]);
});

test('what it read, it says in its own words, with where they come from', async (t) => {
  const app = setUp(t, calls(['list_sessions']), says('Menu is at work.'));
  assert.deepEqual(told(await app.say('who works?')), ['done', 'Read the open sessions', '', 'Menu is at work.']);
  const [, , answer, tool] = app.asked[1].messages;
  assert.deepEqual([answer.calls[0].name, tool.role, tool.name], ['list_sessions', 'tool', 'list_sessions']);
  assert.match(tool.content, /"title":"Menu"/);
  app.answers.push(calls(['search_messages', { query: 'oak' }]), says(''));
  assert.equal((await app.say('chi parla di querce?')).turn.outcome, 'Nothing was found.');
});

test('what the model says of what others wrote is shown with all it read, in the next command too', async (t) => {
  const app = setUp(t, calls(['list_sessions'], ['search_messages', { query: 'oak' }]), says('Menu is at work.'), says('I stopped it.'), calls(['list_sessions']), says('Still Menu.'));
  const rows = [{ text: 'Read the open sessions' }, { text: 'Search the sessions', name: 'oak' }];
  const seen = await app.say('who works?');
  assert.deepEqual([told(seen)[3], seen.turn.card], ['Menu is at work.', { title: 'It comes from', isChoice: false, rows }]);
  const next = await app.say('and then?');
  assert.deepEqual([next.turn.state, next.turn.outcome, next.turn.card.rows], ['unknown', 'I stopped it. Nothing was done.', rows], 'with nothing read now');
  assert.deepEqual((await app.say('look again')).turn.card.rows, rows.toReversed(), 'each once, the last at the end');
});

test('a card with what was read says where it comes from', async (t) => {
  const app = setUp(t, calls(['list_sessions']), calls(['show_card', { title: 'At work', lines: ['Menu'] }]), calls(['show_card', { title: 'Mine', lines: ['One'] }]));
  assert.deepEqual((await app.say('put who works on a card')).turn.card.rows, [
    { text: '', name: 'Menu' },
    { text: 'Read the open sessions', detail: 'It comes from' },
  ]);
  assert.deepEqual((await app.say('put one on a card')).turn.card.rows, [{ text: '', name: 'One' }]);
});

test('with no action the user reads that nothing was done, whatever the model says', async (t) => {
  const app = setUp(t, says('I stopped the session.'), says('Which one?'), { ...says('A long'), isCut: true });
  assert.deepEqual(told(await app.say('ferma')), ['unknown', undefined, undefined, 'I stopped the session. Nothing was done.']);
  assert.deepEqual(told(await app.say('quella')), ['asks', undefined, undefined, 'Which one? Nothing was done.']);
  assert.equal((await app.say('dimmi')).turn.outcome, 'A long… Nothing was done.');
});

test('a plan written now takes a click alone in a conversation where a text of others came in, and for two minutes after it', async (t) => {
  const app = setUp(t, says('Ciao.'));
  const how = () => app.thinking.answersForPlan();
  assert.equal(how(), 'voice-or-click');
  await app.say('ciao');
  assert.equal(how(), 'voice-or-click');
  let meanwhile = '';
  app.answers.push(calls(['search_messages', { query: 'oak' }]), () => {
    app.clock.now += 10 * 60_000;
    meanwhile = how();
    return says('');
  });
  await app.say('chi parla di oak?');
  assert.deepEqual([meanwhile, how()], ['click', 'click']);
  app.clock.now += 2 * 60_000 - 1;
  assert.equal(how(), 'click');
  app.clock.now += 1;
  assert.equal(how(), 'voice-or-click');
  // A message that was said word by word is no conversation, and does not end the one there is.
  app.answers.push(calls(['search_messages', { query: 'oak' }]), says(''));
  await app.say('chi parla di oak?');
  await app.thinking.send({ session: 'Menu', text: 'Go on' }, { text: 'di a Menu di andare avanti', by: 'hand' }, app.audience());
  assert.equal(how(), 'click');
});

test('the next command goes on from words of the model, for two minutes, and from nothing else', async (t) => {
  const app = setUp(t, says('Which one?'), calls(['put_draft', { text: 'x', session: 'Menu' }]), says('Yes?'), says('No.'));
  await app.say('write x');
  await app.say('the menu one');
  assert.deepEqual(
    app.asked[1].messages.map(({ role }) => role),
    ['system', 'user', 'assistant', 'user'],
  );
  await app.say('and now?');
  assert.deepEqual(
    app.asked[2].messages.map(({ role }) => role),
    ['system', 'user'],
    'an action ends it',
  );
  app.clock.now += 2 * 60_000;
  await app.say('hey');
  assert.equal(app.asked[3].messages.length, 2, 'too long after');
});

test('things that were found are for the user to choose from', async (t) => {
  const app = setUp(t, calls(['find', { query: 'parser' }]), says('Here they are.'), calls(['find', { query: 'xyzzy' }]), says('There is none.'));
  const seen = await app.say("dov'è il parser");
  assert.deepEqual(
    seen.offered.map(({ name }) => name),
    ['parser.ts', 'parser.test.ts'],
  );
  assert.deepEqual(told(await app.say("dov'è xyzzy")), ['done', 'Find', 'xyzzy', 'There is none.']);
});

test('an action that needs a yes: the command ends there, and says how the question ended', async (t) => {
  const app = setUp(t, calls(['send_to_session', { session: 'Trees', text: 'Go on' }]), calls(['send_to_session', { session: 'Trees', text: 'Go on' }]));
  const seen = await app.say('tell trees to go on');
  assert.deepEqual(told(seen), ['asks', 'Write to the session', 'Trees', 'It waits for your answer: the question is on the screen.']);
  assert.deepEqual(app.did, []);
  app.host.app.confirmations().answer(app.question().id, true);
  await settled();
  assert.deepEqual([told(seen), app.did], [['done', 'Write to the session', 'Trees', 'The message was sent.'], [['send', 'trees', 'Go on']]]);
  const other = await app.say('again');
  app.host.app.confirmations().answer(app.question().id, false);
  await settled();
  assert.equal(other.turn.state, 'done');
  assert.doesNotMatch(other.turn.outcome, /was sent/);
  assert.equal(app.did.length, 1);
});

test('one that fails on the yes says why', async (t) => {
  const app = setUp(t, calls(['send_to_session', { session: 'Trees', text: 'Go on' }]));
  const seen = await app.say('tell trees to go on');
  app.app.sent = 'not-ready';
  app.host.app.confirmations().answer(app.question().id, true);
  await settled();
  assert.deepEqual(told(seen), ['failed', 'Write to the session', 'Trees', 'Not sent: the session is at work, waits for an answer or is not running.']);
});

test('several things with a name: the user chooses, the call is made with that one, and the model goes on', async (t) => {
  const app = setUp(t, calls(['read_session', { session: 'login' }], ['put_draft', { text: 'x' }]), says('It draws a form.'));
  const seen = await app.say('che dice login?');
  assert.deepEqual([seen.chosen.map(({ name }) => name).sort(), app.did, app.asked.length], [['Login page', 'Login tests'], [], 1]);
  const next = app.audience();
  await seen.chosen.find(({ name }) => name === 'Login tests').goesOn(next);
  assert.deepEqual([app.did, app.question().title, next.turn.state], [[], 'Write a draft in a session', 'asks'], 'what was asked with it is next, and a text of others was read');
  const look = setUp(t, calls(['read_session', { session: 'login' }]), says('It draws a form.'));
  const which = await look.say('che dice login?');
  const after = look.audience();
  await which.chosen[0].goesOn(after);
  assert.equal(after.turn.outcome, 'It draws a form.');
  const alone = setUp(t, calls(['put_draft', { text: 'x', session: 'login' }]));
  const choice = await alone.say('scrivi x a login');
  const end = alone.audience();
  await choice.chosen[0].goesOn(end);
  assert.deepEqual([told(end)[3], alone.asked.length], ['The draft is there. Nothing was sent.', 1]);
});

test('several calls in one step: how each ended, and what waits for an answer holds the rest', async (t) => {
  const app = setUp(t, calls(['add_note', { project: 'Vela', text: 'a' }], ['put_draft', { session: 'Login page', text: 'b' }]), calls(['add_note', { project: 'Vela', text: 'a' }], ['start_session', { prompt: 'Test it' }], ['put_draft', { text: 'c' }]));
  assert.equal((await app.say('scrivi una nota in Vela: a. Scrivi una bozza per login page: b')).turn.outcome, 'At the end of its notes: "a" The draft is there. Nothing was sent.');
  const seen = await app.say('nelle note di Vela: a, una sessione e una bozza');
  assert.equal(seen.turn.outcome, 'At the end of its notes: "a" It waits for your answer: the question is on the screen. The rest was not done: ask for it again.');
  assert.deepEqual(app.did, [['put', 'login', 'b']]);
  app.host.app.confirmations().answer(app.question().id, false);
  await settled();
  assert.match(seen.turn.outcome, /^At the end of its notes: "a" /);
});

test('a question that is closed without a yes says so to the user, not of them', async (t) => {
  const ends = [
    [
      'You said no: nothing was done.',
      (app) => {
        app.host.app.confirmations().answer(app.question().id, false);
      },
    ],
    // Time was up, or a "no" that was said took it away.
    [
      'Without your yes, nothing was done.',
      (app) => {
        app.host.app.confirmations().closeAll();
      },
    ],
  ];
  for (const [outcome, end] of ends) {
    const app = setUp(t, calls(['stop_session', { session: 'Menu' }]));
    const { turn } = await app.say('ferma menu');
    end(app);
    await settled();
    assert.deepEqual([turn.state, turn.outcome], ['done', outcome]);
  }
});

test('a call that fails may be tried again; when it is not, the user reads why, and not what the model says', async (t) => {
  const app = setUp(t, calls(['read_session', { session: 'xyzzy' }]), says('Done!'), calls(['teleport']), calls(['put_draft', { text: 'x' }]));
  assert.deepEqual(told(await app.say('leggi xyzzy')), ['failed', '', '', 'Nothing is called "xyzzy".']);
  assert.match(app.asked[1].messages.at(-1).content, /^Error: Nothing is called/);
  assert.equal((await app.say('scrivi x')).turn.state, 'done');
});

test('an answer that is a text already is given as it is', async (t) => {
  const app = setUp(t, calls(['list_projects']), says('Done.'));
  t.mock.method(app.control, 'call', async () => ({ ok: true, text: 'as "it" is' }));
  await app.say('i progetti');
  assert.equal(app.asked[1].messages.at(-1).content, 'as "it" is');
});

test('a name of the examples that nobody said is left out: what is in front is meant', async (t) => {
  const todo = (project) => calls(['update_plan', { project, changes: [{ op: 'add_todo', text: 'Buy the domain' }] }]);
  const app = setUp(t, todo('Bosco'), todo('Bosco'), calls(['list_projects']), todo('Bosco'));
  const asked = async (said) => {
    await app.say(said);
    const { details } = app.question();
    app.host.app.confirmations().closeAll();
    await settled();
    return details[0].value;
  };
  assert.equal(await asked('aggiungi al piano il todo comprare il dominio'), '"Vela"');
  assert.equal(await asked('aggiungi al piano di bosco il todo comprare il dominio'), '"Bosco"');
  assert.equal(await asked('aggiungilo dove manca'), '"Bosco"', 'it was read in what a tool answered');
  for (const heard of ['posco', 'bosc', 'boscho']) {
    app.answers.push(todo('Bosco'));
    assert.equal(await asked(`aggiungi al piano di ${heard} il todo comprare il dominio`), '"Bosco"', `${heard} may be that name, heard wrong`);
  }
  app.answers.push(calls(['read_plan', { project: 7 }]), says('Quale progetto?'));
  await app.say('leggimi il piano');
  assert.match(app.asked.at(-1).messages.at(-1).content, /project/, 'what is no text at all is refused as ever');
});

test('a message said word by word goes to no model, whatever comes of it', async (t) => {
  const app = setUp(t);
  const send = async (session, stops = false) => {
    const seen = app.audience();
    if (stops) seen.stop.abort();
    await app.thinking.send({ session, text: 'Go on' }, { text: `tell ${session} to go on`, by: 'hand' }, seen);
    return seen;
  };
  const asked = await send('Menu');
  assert.deepEqual([asked.turn.state, app.question().details.at(-1).value], ['asks', 'Go on']);
  app.host.app.confirmations().answer(app.question().id, true);
  await settled();
  assert.deepEqual([asked.turn.outcome, app.did], ['The message was sent.', [['send', 'menu', 'Go on']]]);
  app.app.cannot = 'has-draft';
  const failed = await send('Menu');
  assert.deepEqual([failed.turn.state, failed.turn.outcome], ['failed', 'Not sent: there is a draft in its terminal, which it would join.']);
  const { chosen } = await send('login');
  const after = app.audience();
  await chosen[0].goesOn(after);
  assert.equal(after.turn.state, 'failed', 'nor after the user said which');
  assert.deepEqual(told(await send('Menu', true)), ['done', undefined, undefined, 'Stopped: nothing more was done.']);
  const stopped = app.audience();
  t.mock.method(app.control, 'call', async () => {
    stopped.stop.abort();
    return { ok: false, error: 'The user stopped it: nothing was done.' };
  });
  await app.thinking.send({ session: 'Menu', text: 'Go on' }, { text: 'tell Menu to go on', by: 'hand' }, stopped);
  assert.deepEqual([stopped.turn.state, stopped.turn.outcome], ['done', 'Stopped: nothing more was done.'], 'stopped while it was looked at');
  assert.deepEqual([app.asked, app.errors], [[], []]);
});

test('a few steps and no more', async (t) => {
  const app = setUp(t, ...Array.from({ length: 6 }, () => calls(['list_projects'])));
  assert.deepEqual(told(await app.say('go')).toString(), 'failed,Read the projects,,It took too many steps, and was left there.');
  assert.equal(app.asked.length, 4);
});

test('what it gets of long answers is cut, and the oldest leave their place', async (t) => {
  const app = setUp(t, calls(['read_session', { last: 10 }]), calls(['read_session', { last: 10 }]), says('Long.'));
  app.world.messages.login = Array.from({ length: 10 }, () => ({ role: 'assistant', text: 'x'.repeat(3000) }));
  await app.say('leggi');
  const answers = app.asked[2].messages.filter(({ role }) => role === 'tool').map(({ content }) => content);
  assert.deepEqual([answers[0], answers[1].length], ['(left out: it was too long)', 5001]);
});

test('something else is said meanwhile: what is not begun is not done', async (t) => {
  const app = setUp(t);
  const cases = [
    [
      (seen) => () => {
        seen.stop.abort();
        return calls(['put_draft', { text: 'x' }]);
      },
      ['done', 'Stopped: nothing more was done.'],
    ],
    [
      (seen) => () => {
        seen.stop.abort();
        throw new ModelProblem('cancelled', 'x');
      },
      ['done', 'Stopped: nothing more was done.'],
    ],
  ];
  for (const [answer, [state, outcome]] of cases) {
    const seen = app.audience();
    app.answers.push(answer(seen));
    await app.thinking.ask({ text: 'go', by: 'hand' }, seen);
    assert.deepEqual([seen.turn.state, seen.turn.outcome, app.did], [state, outcome, []]);
  }
  // Between one call and the next.
  for (const [first, outcome] of [
    ['add_note', 'At the end of its notes: "a" The rest was not done: ask for it again.'],
    ['list_projects', 'Stopped: nothing more was done.'],
  ]) {
    const seen = app.audience();
    const { show } = seen;
    seen.show = (change) => {
      show(change);
      if (change.state === 'working' && change.action) seen.stop.abort();
    };
    app.answers.push(calls([first, first === 'add_note' ? { text: 'a' } : {}], ['put_draft', { text: 'x' }]));
    await app.thinking.ask({ text: 'a note', by: 'hand' }, seen);
    assert.deepEqual([seen.turn.outcome, app.did], [outcome, []]);
  }
});

test('a model that cannot answer says why in words for the user, and an error of ours goes to the log', async (t) => {
  const app = setUp(t, new ModelProblem('offline', 'ECONNREFUSED'), new Error('boom'));
  const { turn } = await app.say('ciao');
  assert.equal(turn.state, 'failed');
  assert.doesNotMatch(turn.outcome, /ECONNREFUSED/);
  assert.equal((await app.say('ciao')).turn.outcome, 'Something went wrong, and nothing more was done.');
  assert.equal(app.errors.length, 1);
  app.answers.push(calls(['send_to_session', { session: 'Trees', text: 'x' }]));
  app.control.stateOf = async () => {
    throw new Error('gone');
  };
  await app.say('ciao');
  await settled();
  assert.equal(app.errors.length, 2);
});

test('what is short of memory is told while it thinks', async (t) => {
  const app = setUp(t, says('Ciao.'));
  app.model.note = () => 'Little memory.';
  const seen = app.audience();
  const shown = [];
  await app.thinking.ask(
    { text: 'ciao', by: 'hand' },
    {
      ...seen,
      show: (change) => {
        shown.push(change.outcome);
      },
    },
  );
  assert.equal(shown[0], 'Thinking… Little memory.');
});
