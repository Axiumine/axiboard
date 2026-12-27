// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What voice-spoken-control.test.js and voice-spoken-control-steps.test.js share.

const { createVoiceApp, settled } = require('../../testing/voice-app');

const WORK = { project: 'App', prompt: 'Fix the parser' };
const PLAN = {
  goal: 'A page',
  steps: [
    { text: 'Look', does: ['adds'] },
    { text: 'Code', does: ['adds'], sessions: [{ project: 'App', prompt: 'Write it' }] },
  ],
};

/** The voice, with a clock the test moves. `say` speaks now, or began `ago` milliseconds ago. */
function speaking(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = createVoiceApp();
  /** A page that shows something says so again and again. */
  const show = (tell) => {
    tell();
    setInterval(tell, 250);
  };
  const conversation = app.voice.control.startConversation();
  const say = (said, ago = 0) => app.voice.spoken.hear(said, Date.now() - ago, 'hand');
  const wait = (ms) => t.mock.timers.tick(ms);
  const question = () => app.confirmations.list().find(({ sessionId }) => sessionId === 'user:voice');
  const ask = async ({ isSeen = true } = {}) => {
    const { value } = await app.voice.control.call('start_session', WORK, conversation);
    const { id } = question();
    if (isSeen)
      show(() => {
        app.confirmations.inSight(id, 1, true);
      });
    wait(1000);
    return value.requestId;
  };
  const propose = (args) => {
    const plan = app.voice.control.propose(args, conversation);
    show(() => {
      app.voice.plans.inSight(plan, 1, true);
    });
    wait(1000);
    return plan;
  };
  /** A list on the screen, for as long as it takes to read it. */
  const offer = (count) => {
    const { list } = app.voice.spoken;
    list.offer(count);
    show(() => {
      list.inSight(1, true);
    });
    wait(1000);
  };
  t.after(() => {
    app.confirmations.closeAll();
    app.voice.plans.stop();
  });
  return {
    ...app,
    offer,
    conversation,
    say,
    wait,
    show,
    question,
    ask,
    propose,
    outcome: async (id) => {
      await settled();
      return (await app.voice.control.stateOf(id, conversation, { seconds: 0 })).status;
    },
  };
}

module.exports = { WORK, PLAN, speaking };
