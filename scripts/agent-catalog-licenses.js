// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// agent-catalog-licenses.js — the notices of the agent catalog (templates/agent-catalog): the repositories its skills
// and the texts of its agents were taken from, each once, for third-party-extra.js. The texts are the catalog's own
// files, which go with each copy of a skill or of an agent too.

const fs = require('fs');
const path = require('path');

const FOLDER = path.join(__dirname, '..', 'templates', 'agent-catalog');
// In the LICENSE.txt of a skill: above it, where the skill is from and what was changed; below, the licence.
const RULE = '-'.repeat(78);
const SOURCE = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/tree\/[0-9a-f]{40}(?:\/|$)/;

/** @typedef {{ name: string, source: string, license: string }} CatalogSkill */
/** @typedef {{ upstream: { repository: string, commit: string, license: string }, skills: CatalogSkill[] }} Catalog */

/**
 * The repository of a skill ('owner/name').
 * @param {CatalogSkill} skill
 * @returns {string}
 */
function repositoryOf({ name, source }) {
  const found = SOURCE.exec(source);
  if (!found) throw new Error(`${name}: its source is no folder of a GitHub repository at a commit`);
  return String(found[1]);
}

/**
 * The licence in the LICENSE.txt of a skill, without what is above it.
 * @param {string} folder
 * @param {string} name
 * @returns {string}
 */
function licenceOf(folder, name) {
  const [, ...licence] = fs.readFileSync(path.join(folder, 'skills', name, 'LICENSE.txt'), 'utf8').split(`\n${RULE}\n`);
  const text = licence.join(`\n${RULE}\n`).trim();
  if (!text) throw new Error(`${name}: its LICENSE.txt has no licence below the line`);
  return text;
}

/**
 * The copied work of the catalog, as third-party-extra.js holds it. A repository whose skills carry two licences, or two
 * texts of one, is there once for each.
 * @param {string} [folder]
 * @returns {import('./git-mq-licenses').Copied[]}
 */
function components(folder = FOLDER) {
  /** @type {Catalog} */
  const { upstream, skills } = JSON.parse(fs.readFileSync(path.join(folder, 'catalog.json'), 'utf8'));
  /** @type {Map<string, { repository: string, license: string, text: string, names: string[] }>} */
  const works = new Map();
  for (const skill of skills) {
    // A skill written for Axiboard (empty source) is under the app's own licence: no upstream repository to credit.
    if (!skill.source) continue;
    const repository = repositoryOf(skill);
    const text = licenceOf(folder, skill.name);
    const key = JSON.stringify([repository, skill.license, text]);
    const work = works.get(key) ?? { repository, license: skill.license, text, names: [] };
    work.names.push(skill.name);
    works.set(key, work);
  }
  return [
    {
      name: upstream.repository.replace('https://github.com/', ''),
      license: upstream.license,
      url: upstream.repository,
      note: 'The texts of most agents of the catalog (templates/agent-catalog), changed for the app.',
      text: fs.readFileSync(path.join(folder, 'NOTICE.txt'), 'utf8'),
    },
    ...[...works.values()].map(({ repository, license, text, names }) => ({
      name: repository,
      license,
      url: `https://github.com/${repository}`,
      note: `Skills of the agent catalog: ${names.join(', ')}. What was changed is in the LICENSE.txt of each.`,
      text,
    })),
  ];
}

module.exports = { RULE, components, licenceOf, repositoryOf };
