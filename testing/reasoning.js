// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the voice's reasoning share: a plan as a model writes it,
// and whoever thinks as a list of answers.
/** @typedef {{ text?: string; does?: string[]; apps?: string[]; sessions?: object[] }} Step */

/** With what the schema makes a model say even when it chose nothing. @param {string} project @param {string} prompt */
const session = (project, prompt) => ({ project, cli: '', model: '', effort: '', prompt });
/** @param {Step} [more] */
const step = (more = {}) => ({ text: 'Scrivi i test della pagina, con tutto quello che serve', does: ['adds'], apps: [], sessions: [], ...more });
/** @param {object} [more] */
const planSaid = (more = {}) => ({ goal: 'La pagina ha i suoi test, per non romperla', steps: [step()], risks: [], touches: [], alternatives: [], questions: [], ...more });

/** @param {{ project: string }} asked */
const resolve = ({ project }) => ({ project, details: [{ label: 'Project', value: project }], seal: `seal of ${project}` });

/** Lets what was begun and not waited for go on. */
const settled = async () => { for (let turn = 0; turn < 20; turn++) await Promise.resolve(); };

module.exports = { planSaid, resolve, session, settled, step };
