// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Computers that share the agents of one repository (src/main/agents/repository), each with the real stores and its own
// checkout: what one writes in its team folder, `pulled` brings to the other, as a commit and a pull would.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { remote, setup } = require('./agent-package-world');

const KEY = 'example.com/fernwood/shop';
const TEAM = '.axiboard-team';

/** A computer whose project is a checkout of the repository. */
function computer(t, options) {
  const world = setup(t, options);
  remote(world.project, 'git@example.com:fernwood/shop.git');
  fs.writeFileSync(path.join(world.project, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  return world;
}

const at = (world, file) => path.join(world.project, TEAM, ...file.split('/'));
const text = (world, file) => fs.readFileSync(at(world, file), 'utf8');

/** Writes a file of the team folder by hand, as anybody who can commit does. */
function put(world, file, content) {
  fs.mkdirSync(path.dirname(at(world, file)), { recursive: true });
  fs.writeFileSync(at(world, file), typeof content === 'string' ? content : JSON.stringify(content));
}

/** The files of the team folder, by their paths. */
function files(world) {
  const root = path.join(world.project, TEAM);
  if (!fs.existsSync(root)) return [];
  const all = fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory());
  return all.map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')).toSorted((a, b) => a.localeCompare(b));
}

const listed = async (world, key = KEY) => (await world.ask('get-repository-agents')).find(({ repository }) => repository === key);
const itemOf = async (world, id) => (await listed(world)).items.find((item) => item.id === id);
const states = async (world) => Object.fromEntries((await listed(world)).items.map(({ id, state }) => [id, state]));

async function previewed(world, what, id) {
  await listed(world);
  return world.ask('preview-repository-write', KEY, what, id);
}

async function written(world, what, id) {
  const preview = await previewed(world, what, id);
  assert.ok(preview.token, JSON.stringify(preview));
  const answer = await world.ask('write-repository-files', preview.token);
  assert.equal(answer.ok, true, JSON.stringify(answer));
  return { preview, answer };
}

async function looked(world, what, id, replace = false) {
  await listed(world);
  return world.ask('look-at-repository-item', KEY, what, id, replace);
}

/** Looked at and imported, with the id it has here. */
async function taken(world, what, id, replace = false) {
  const look = await looked(world, what, id, replace);
  assert.ok(look.token, JSON.stringify(look));
  const answer = await world.ask('import-repository-item', look.token);
  assert.equal(answer.error, undefined);
  return { look, answer, id: answer.id };
}

/** The team folder of `from` in the checkout of `to`. */
function pulled(from, to) {
  fs.rmSync(path.join(to.project, TEAM), { recursive: true, force: true });
  fs.cpSync(path.join(from.project, TEAM), path.join(to.project, TEAM), { recursive: true });
}

/** An agent of the user's, with a skill of its own that brings a script, and one of the catalog. */
function reviewer({ agents }, more = {}) {
  const made = agents.create({ name: 'Reviewer', role: 'Reviews', instructions: 'Read the change.\n\nThen say what is wrong.', cli: 'codex', effort: 'high', ...more });
  const { skillBook } = agents.knowledge;
  skillBook.install(made.id, { name: 'ship', description: 'Ships "it": well', body: 'Ship it.', files: [{ path: 'run/go.sh', text: '#!/bin/sh\necho ok\n' }] }, 'me');
  agents.giveSkill(made.id, 'plain-words');
  return made;
}

const agentFile = (more = {}) => ({ format: 'axiboard-agent', version: 1, name: 'Reader', role: 'Reads', icon: 'globe', color: 'red', cli: 'claude', model: '', effort: '', ...more });

module.exports = { KEY, TEAM, agentFile, at, computer, files, itemOf, listed, looked, previewed, pulled, put, reviewer, states, taken, text, written };
