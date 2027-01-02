// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent (src/main/agents/ask.ts) on a store in memory, with sessions that are made up.
const paths = require('../../testing/paths');
const { profilesWorld } = require('./agent-profiles-world');

const { registerAsk } = require(paths.file('src/main/agents/ask.ts'));
const { paste } = require(paths.file('shared/src/chat/answer-keys.ts'));

const sessions = () => ({
  claude: { cli: 'claude', title: "Fix the cart's total", hasConversation: true },
  codex: { cli: 'codex', title: 'Tidewater API', hasConversation: true },
  opencode: { cli: 'opencode', title: 'lantern-infra', hasConversation: true },
  shell: { cli: 'terminal', title: 'zsh', hasConversation: false },
  fresh: { cli: 'claude', title: '', hasConversation: false },
});

function askWorld() {
  const world = profilesWorld();
  const agent = world.agents.create({ name: 'Database expert' });
  const handlers = new Map();
  const state = { sessions: sessions(), ready: new Set(), atWork: new Set(), answers: new Map(), typed: [], written: [], copies: [], copy: { path: '/tmp/copy.md' } };
  let random = 0;
  registerAsk(
    { handle: (channel, fn) => handlers.set(channel, fn) },
    {
      store: world.agents.store,
      session: (id) => state.sessions[id] ?? null,
      projectExists: (id) => id === 'p1',
      writeCopy: async (id) => {
        state.copies.push(id);
        return state.copy;
      },
      files: {
        write: (id, text) => {
          state.written.push({ id, text });
          return `/tmp/asks/${id}.md`;
        },
      },
      randomId: () => `${String(++random).padStart(8, '0')}-random`,
      lastAnswer: async (id) => state.answers.get(id) ?? '',
      isAtWork: (id) => state.atWork.has(id),
      isReady: (id) => state.ready.has(id),
      draft: async (id, text) => {
        if (!state.ready.has(id)) return 'not-ready';
        state.typed.push({ id, data: paste(text) });
        return 'put';
      },
    },
  );
  const call = (channel, ...args) => handlers.get(channel)(null, ...args);
  /** The request of the Ask dialog, with a question and nothing else. */
  const request = (more = {}) => ({ profileId: agent.id, question: 'Why is it slow?', selection: '', fromSessionId: null, projectId: 'p1', mayRead: false, readOnly: true, ...more });
  return { ...world, agent, state, call, request };
}

module.exports = { askWorld };
