// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app as the questions that write proposals see it (src/main/agents/learn.ts): real agents, memories and skills on
// Node's own SQLite, and sessions, projects and a CLI that are made up.
const paths = require('../../testing/paths');
const { memoryDatabase } = require('../../testing/memory-sqlite');

const { AgentStore } = require(paths.file('src/main/agents/store.ts'));
const { AgentMemoryBook } = require(paths.file('src/main/agents/agent-memory.ts'));
const { AgentSkillBook } = require(paths.file('src/main/agents/agent-skills.ts'));
const { AgentLearning } = require(paths.file('src/main/agents/learn.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

const PROFILE = {
  role: 'Reviews changes',
  instructions: 'one',
  revision: 1,
  cli: 'claude',
  model: 'opus',
  effort: 'high',
  claudeConfigDir: '',
  permissions: {},
  toolGroups: null,
  callable: true,
  proposes: true,
  icon: 'sparkle',
  color: 'indigo',
  status: 'active',
  sortOrder: 0,
  origin: 'user',
  approved: true,
  catalogId: null,
  firstUsedAt: null,
  createdAt: 'c',
  updatedAt: 'c',
};

/** A text shaped like a token of GitHub; made here so that no file holds one. */
const TOKEN = `ghp_${'a1B2c3D4'.repeat(5).slice(0, 36)}`;

function learnWorld(more = {}) {
  const db = memoryDatabase();
  createScheduleTables(db);
  const store = new AgentStore(db);
  let ids = 0;
  let clock = 0;
  const newId = () => `${String(++ids).padStart(8, '0')}-id`;
  const now = () => new Date(Date.UTC(2026, 0, 1, 0, 0, ++clock)).toISOString();
  const projects = new Set(['p1', 'p2']);
  const memories = new AgentMemoryBook({ db, now, newId, projectExists: (id) => projects.has(id), repositories: { keysOf: () => [], all: () => [{ key: 'repo', projectIds: ['p1'] }] } });
  const skillBook = new AgentSkillBook({ db, now, newId });
  const world = {
    db,
    store,
    memories,
    skillBook,
    projects,
    sessions: { s1: { title: 'Fix the cart', projectId: 'p1' } },
    messages: { s1: [{ role: 'user', text: 'The tests of Fernwood Shop run with npm run test:unit' }] },
    phases: {},
    questions: [],
    changed: [],
    created: [],
    errors: [],
    enabled: new Set(['claude', 'codex', 'opencode']),
    answer: '{}',
    addAgent(id, fields = {}) {
      store.insert({ ...PROFILE, id, slug: id, name: id.toUpperCase(), ...fields }, 'user');
      return store.get(id);
    },
    said: (answer) => (world.answer = JSON.stringify(answer)),
  };
  world.deps = {
    agents: {
      profile: (id) => store.get(id),
      isSame: ({ id, createdAt }) => store.get(id)?.createdAt === createdAt,
      create(draft) {
        world.created.push(draft);
        return world.addAgent(`new${world.created.length}`, { name: draft.name, role: draft.role, instructions: draft.instructions });
      },
      waiting: (id) => store.knowledgeCounts().get(id)?.proposals ?? 0,
    },
    knowledge: () => ({ memories, skillBook, changed: (id) => world.changed.push(id) }),
    session: (id) => world.sessions[id] ?? null,
    messages: async (id) => world.messages[id] ?? [],
    project: (id) => (projects.has(id) ? { name: 'Tidewater API', folders: [] } : null),
    latestSession: () => undefined,
    phase: (projectId, phaseId) => world.phases[`${projectId}/${phaseId}`] ?? null,
    history: async () => '',
    graph: async () => '',
    ask: async (question, signal) => {
      world.questions.push({ question, signal });
      return world.answer;
    },
    account: (cli) => `your ${cli} login`,
    defaultCli: () => 'codex',
    isCliEnabled: (cli) => world.enabled.has(cli),
    randomId: newId,
    log: { error: (...args) => world.errors.push(args) },
    ...more,
  };
  world.learning = new AgentLearning(world.deps);
  /** Prepares and sends one question, answered with `answer`. */
  world.ask = async (request, answer) => {
    world.said(answer);
    const { jobId } = await world.learning.prepare(request);
    return { jobId, result: await world.learning.send(jobId) };
  };
  world.addAgent('a');
  return world;
}

module.exports = { learnWorld, TOKEN };
