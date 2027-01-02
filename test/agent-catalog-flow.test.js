// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A ready agent from the catalog to another computer, over the real stores of the agents: it is in the catalog with no
// memory until it is called, its first session or its first answer puts it with the used ones, what it learns is its own,
// and the whole export brings all of it back.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { createAgentApp } = require('./helpers/agent-tools-rig');
const { setup: otherComputer } = require('./helpers/agent-package-world');

const { catalogSections, listOfAgent, usedAgents } = require(paths.file('shared/src/agents-catalog-list.ts'));
const { registerAgentPackages } = require(paths.file('src/main/app/agent-package-wiring.ts'));

const idsOf = (rows) => rows.map(({ id }) => id);

/** The two lists as a window shows them: the ready agents by name, and the used ones. */
function lists(agents) {
  const rows = agents.rows();
  const entries = catalogSections(agents.catalog.list(), rows, '').flatMap((section) => section.entries);
  return { catalog: entries.map(({ agent, row }) => (agent ?? row).name), used: usedAgents(rows).map(({ name }) => name) };
}

const session = (sessionId, profile, projectId = 'app') => ({ sessionId, profileId: profile.id, profileName: profile.name, revision: 1, how: 'started', fromSessionId: null, projectId, choices: null, toolLimit: null, startedAt: `2026-01-0${sessionId.at(-1)}T00:00:00.000Z` });

/** What the last closed question told the agent of itself. */
const lastTold = (app) => app.cli.told.at(-1);

test('a ready agent waits in the catalog, with nothing remembered, until it works', () => {
  const { agents } = createAgentApp();
  assert.deepEqual(lists(agents), { catalog: ['Debugger', 'Financial Analyst', 'Economist'], used: [] });
  assert.deepEqual(agents.rows(), [], 'it is no agent of the user yet');

  const analyst = agents.adopt('financial-analyst');
  assert.equal(analyst.firstUsedAt, null);
  assert.deepEqual(lists(agents).used, [], 'to look at it or change it is not to use it');
  assert.equal(agents.adopt('financial-analyst').id, analyst.id, 'it is made once');
  assert.deepEqual(agents.knowledge.memories.list(analyst.id), []);
  const [skill] = agents.knowledge.skillList(analyst.id);
  assert.deepEqual([skill.name, skill.on, skill.approvedHash !== ''], ['double-check', true, true], 'its skill is ready');
});

test('its first session puts it with the used ones, once and for good', () => {
  const { agents, database } = createAgentApp();
  const analyst = agents.adopt('financial-analyst');
  agents.store.links.linkSession(session('s1', analyst));
  assert.deepEqual(lists(agents), { catalog: ['Debugger', 'Economist'], used: ['Financial Analyst'] });

  agents.store.links.linkSession(session('s2', analyst));
  assert.equal(agents.store.get(analyst.id).firstUsedAt, '2026-01-01T00:00:00.000Z', 'the first time is kept');
  database.prepare('DELETE FROM agent_profile_sessions').run();
  assert.equal(listOfAgent(agents.rows()[0]), 'used', 'also when its sessions went with their project');

  agents.remove(analyst.id);
  assert.deepEqual(lists(agents), { catalog: ['Debugger', 'Financial Analyst', 'Economist'], used: [] }, 'deleted, it is as it came');
});

test('one question is a first use too: the agent answers from the catalog, and what it learnt waits in its memory', async () => {
  const app = createAgentApp();
  app.cli.answer = 'Rates are up.\n\nRemember: Fernwood Shop reports in euros.';
  const answer = await app.use('ask_agent', { agent: 'economist', question: 'Why did it cost more?' });
  assert.equal(answer.answer, 'Rates are up.', 'who asked does not read what is for the memory');
  assert.match(lastTold(app), /You explain markets/);

  assert.deepEqual(lists(app.agents), { catalog: ['Debugger', 'Financial Analyst'], used: ['Economist'] });
  const [economist] = app.agents.rows();
  const [learnt] = app.agents.knowledge.memories.list(economist.id);
  assert.deepEqual([learnt.text, learnt.state, learnt.projectId], ['Fernwood Shop reports in euros.', 'proposed', 'app']);

  app.cli.answer = 'In euros.';
  await app.use('ask_agent', { agent: 'economist', question: 'In what currency?' });
  assert.doesNotMatch(lastTold(app), /reports in euros/, 'it is not used before the user says yes');
  app.agents.knowledge.memories.decide(learnt.id, true);
  await app.use('ask_agent', { agent: 'economist', question: 'In what currency?' });
  assert.match(lastTold(app), /reports in euros/);
});

test('an agent never reads the memory of another, be it of the same place in the catalog', async () => {
  const app = createAgentApp();
  app.cli.answer = 'Yes.';
  const { agents } = app;
  const { memories } = agents.knowledge;
  const [economist, analyst] = ['economist', 'financial-analyst'].map((id) => agents.adopt(id));
  const twin = agents.duplicate(economist.id);
  agents.update(twin.id, { callable: true });
  memories.add(economist.id, { kind: 'fact', text: 'The economist knows ALPHA.' });
  memories.add(analyst.id, { kind: 'fact', text: 'The analyst knows BRAVO.' });
  memories.add(economist.id, { kind: 'fact', text: 'Of another project: CHARLIE.', projectId: 'p2' });

  const told = {};
  for (const { slug } of [economist, analyst, agents.store.get(twin.id)]) {
    await app.use('ask_agent', { agent: slug, question: 'What do you know?' });
    told[slug] = ['ALPHA', 'BRAVO', 'CHARLIE'].filter((word) => lastTold(app).includes(word));
  }
  assert.deepEqual(Object.values(told), [['ALPHA'], ['BRAVO'], []]);

  agents.remove(economist.id);
  assert.deepEqual(memories.list(economist.id), []);
  assert.deepEqual(
    memories.list(analyst.id).map(({ text }) => text),
    ['The analyst knows BRAVO.'],
    'the memory of one goes with it, and with it alone',
  );
});

/** An agent of the catalog that worked, was changed and learnt; and the export of it, saved in `out`. */
async function workedAgent(out) {
  const app = createAgentApp();
  const { agents, database } = app;
  const { actions, memories, skillBook } = agents.knowledge;
  const { id } = agents.adopt('financial-analyst');
  agents.store.links.linkSession(session('s1', { id, name: 'Financial Analyst' }));
  agents.update(id, { name: 'Shop Analyst', role: 'Reads the shop’s numbers.', instructions: 'You read the numbers of a shop.', color: 'yellow', model: 'opus', effort: 'high', toolGroups: ['read'] });
  actions.save(id, { name: 'Month', prompt: 'Close the month.', opens: 'session', shortcut: 'Ctrl+Alt+Shift+KeyY' });
  memories.add(id, { kind: 'preference', text: 'Tables before words.', pinned: true });
  memories.add(id, { kind: 'fact', text: 'The year starts in July.', projectId: 'p1' });
  memories.propose({ profileId: id, projectId: 'p1', sessionId: 's1' }, { text: 'Refunds are booked late.' });
  skillBook.save(id, { name: 'close-month', description: 'Use to close a month.', body: 'Count twice.' });
  const handlers = new Map();
  registerAgentPackages({
    ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
    agents,
    db: { database, getProject: () => null, listProjects: () => [{ id: 'p1', name: 'Fernwood Shop' }], listProjectFolders: () => [] },
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [out] }) },
    windowOf: () => ({}),
    isCliEnabled: () => true,
    codexHarness: () => null,
  });
  const ask = (channel, ...args) => handlers.get(channel)({ sender: 'page' }, ...args);
  const preview = await ask('preview-agent-export', id, 'all');
  const saved = await ask('save-agent-export', id, 'all', preview.hash);
  return { agents, id, preview, folder: saved.folder };
}

/** What each computer gives of its own: the ids, the place in the list, and the account. */
const OF_THE_COMPUTER = ['id', 'slug', 'sortOrder', 'updatedAt', 'origin', 'claudeConfigDir'];

/** All that an agent is and knows, without what is of the computer. */
function wholeOf(agents, id, nameOf) {
  const profile = Object.fromEntries(Object.entries(agents.store.get(id)).filter(([key]) => !OF_THE_COMPUTER.includes(key)));
  const { actions, memories, skillBook } = agents.knowledge;
  const skills = skillBook.written(id).map(({ name, description, body, files, on, source }) => ({ name, description, body, files, on, source }));
  return {
    profile,
    revisions: agents.revisions(id).map(({ revision, instructions, by }) => [revision, instructions, by]),
    actions: actions.list(id).map(({ name, prompt, opens, shortcut }) => [name, prompt, opens, shortcut]),
    skills,
    // In the order of their texts: here they are all of the same moment.
    memory: memories
      .list(id)
      .map(({ text, kind, state, pinned, projectId }) => [text, kind, state, pinned, projectId && nameOf(projectId)])
      .sort(([a], [b]) => a.localeCompare(b)),
  };
}

test('the whole export has all that the agent is and learnt, and another computer gets it back as it was', async (t) => {
  const there = otherComputer(t, { projects: [{ id: 'other-id', name: 'Fernwood Shop' }] });
  const { agents, id, preview, folder } = await workedAgent(there.out);
  assert.deepEqual(idsOf(there.agents.rows()), []);
  const files = preview.files.map((file) => file.path);
  for (const file of ['agent.json', 'INSTRUCTIONS.md', 'history.json', 'memory.json', 'memory.md', 'NOTICE.txt', 'skills/close-month/SKILL.md', 'skills/double-check/SKILL.md', 'skills/double-check/references/list.md', 'skills/double-check/scripts/check.sh', 'skills/double-check/LICENSE.txt'])
    assert.ok(files.includes(file), file);
  for (const file of preview.files) assert.equal(fs.readFileSync(path.join(folder, file.path), 'utf8'), file.text, file.path);

  there.chosen = folder;
  const shown = await there.ask('pick-agent-import', 'folder');
  assert.equal(shown.isWhole, true);
  const made = await there.ask('import-agent', shown.token, true);
  const before = wholeOf(agents, id, () => 'Fernwood Shop');
  const after = wholeOf(there.agents, made.id, (projectId) => (projectId === 'other-id' ? 'Fernwood Shop' : projectId));
  assert.deepEqual(after, before);
  assert.deepEqual(lists(there.agents), { catalog: ['Debugger', 'Economist'], used: ['Shop Analyst'] }, 'it is a used agent there too');
});
