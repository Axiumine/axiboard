// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A plan that main would keep, faked for the project page's scenarios (scenarios.js): the text, the changes by id, the links sessions left.
const { planParser, TRACKER, TODOS, withIds, many } = require('./scenarios-base');
const { planResult, iso } = require('./project-page');

/**
 * A plan that main would keep: the tracker and todos as text, answering get-project-plan, the
 * changes by id of apply-plan-ops (an id is t<line> or d<line>, withIds). `deleted` keeps what a
 * delete took away, for restore.
 * @param {string} root
 * @param {{ tracker?: string, todos?: string, links?: import('./types').PlanLink[] }} [more]
 */
function live(root, more = {}) {
  /** @type {import('./types').PlanText} */
  const text = { 'plan-tracker.md': more.tracker ?? TRACKER, 'todos.md': more.todos ?? TODOS, 'CLAUDE.md': '' };
  const links = more.links || [];
  /** @type {Map<string, { file: import('./types').PlanFile, at: number, lines: string[] }>} */
  const deleted = new Map();
  const data = () => planResult(root, { ...withIds(text['plan-tracker.md'], text['todos.md']), links, hasPlan: true, store: 'db', migrationError: null, backupDir: null });
  /** @type {(kind: string) => import('./types').PlanFile} */ const fileOf = (kind) => (kind === 'todos' ? 'todos.md' : 'plan-tracker.md');
  const lines = (/** @type {import('./types').PlanFile} */ file) => text[file].split('\n');
  const isHeading = (/** @type {string} */ line) => /^##\s/.test(line);
  /** @type {(id: string) => { file: import('./types').PlanFile, line: number }} The file and the line an id names. */
  const at = (id) => ({ file: id[0] === 'd' ? 'todos.md' : 'plan-tracker.md', line: Number(id.slice(1)) });
  /** How many lines from `line` belong to the entry there: a phase's heading takes its items along. @param {string[]} all @param {number} line */
  const span = (all, line) => {
    if (!isHeading(all[line] ?? '')) return 1;
    let end = line + 1;
    while (end < all.length && !isHeading(all[end] ?? '') && all[end]?.trim()) end++;
    return end - line;
  };
  /** Ticks an entry or gives it other words. @param {import('./types').PlanOp} op */
  const set = (op) => {
    const { file, line } = at(op.id);
    if (op.op === 'set_text' && isHeading(lines(file)[line] || '')) {
      const all = lines(file);
      const heading = all[line] ?? '';
      const hashes = /^##\s+/.exec(heading)?.[0] ?? '';
      const box = /^\[[ xX]]\s+/.exec(heading.slice(hashes.length))?.[0] ?? '';
      all[line] = hashes ? hashes + box + op.text : heading;
      text[file] = all.join('\n');
      return null;
    }
    const result = op.op === 'set_done' ? planParser.toggleLine(text[file], line, op.done) : planParser.setLineText(text[file], line, op.text);
    if (!result.ok) return 'There is no such entry any more.';
    text[file] = result.content;
    return null;
  };
  /** @param {string} content the text without its last line breaks */
  const trimBreaks = (content) => {
    let end = content.length;
    while (content[end - 1] === '\n') end--;
    return content.slice(0, end);
  };
  /** A todo, a phase or an item more. @param {import('./types').PlanOp} op */
  const append = (op) => {
    if (op.op === 'add_todo') text['todos.md'] = planParser.appendItem(text['todos.md'], op.text, 'Todos');
    else if (op.op === 'add_phase') text['plan-tracker.md'] = `${trimBreaks(text['plan-tracker.md'])}\n\n## ${op.text}\n`;
    else {
      const all = lines('plan-tracker.md');
      const { line } = at(op.phase);
      all.splice(line + span(all, line), 0, `- [ ] ${op.text}`);
      text['plan-tracker.md'] = all.join('\n');
    }
    return null;
  };
  /** @param {import('./types').PlanOp} op */
  const remove = (op) => {
    const { file, line } = at(op.id);
    const all = lines(file);
    deleted.set(op.id, { file, at: line, lines: all.splice(line, span(all, line)) });
    text[file] = all.join('\n');
    return null;
  };
  /** @param {import('./types').PlanOp} op */
  const restore = (op) => {
    const gone = deleted.get(op.id);
    if (!gone) return 'There is nothing to restore.';
    deleted.delete(op.id);
    const all = lines(gone.file);
    all.splice(gone.at, 0, ...gone.lines);
    text[gone.file] = all.join('\n');
    return null;
  };
  /** Into the place after the sibling, counted before the line left; null: before the first sibling. @param {import('./types').PlanOp} op */
  const move = (op) => {
    const { file, line } = at(op.id);
    const all = lines(file);
    const moved = all.splice(line, 1);
    const target = op.after ? at(op.after).line : null;
    const first = () => {
      if (file === 'todos.md') return all.findIndex((l) => /^\s*- \[/.test(l));
      let heading = line - 1;
      while (heading >= 0 && !isHeading(all[heading] ?? '')) heading--;
      return heading + 1;
    };
    const beyond = target !== null && target < line ? target + 1 : target;
    all.splice(beyond === null ? first() : beyond, 0, ...moved);
    text[file] = all.join('\n');
    return null;
  };
  /** @param {import('./types').PlanOp} op */
  const apply = (op) => {
    switch (op.op) {
      case 'set_done':
      case 'set_text':
        return set(op);
      case 'add_todo':
      case 'add_phase':
      case 'add_item':
        return append(op);
      case 'delete':
        return remove(op);
      case 'restore':
        return restore(op);
      case 'move':
        return move(op);
      default:
        return `This fake has no ${op.op}.`;
    }
  };
  return {
    text,
    links,
    deleted,
    results: {
      getProjectPlan: () => Promise.resolve(data()),
      readMemory: (/** @type {string} */ file) => Promise.resolve(text[file.slice(root.length + 1)] ?? ''),
      applyPlanOps: (/** @type {string} */ id, /** @type {import('./types').PlanOp[]} */ ops) => {
        for (const op of ops) {
          const error = apply(op);
          if (error) return Promise.resolve({ error });
        }
        return Promise.resolve({ ok: true, ids: {}, created: [], plan: data() });
      },
      setPlanItem: (/** @type {string} */ id, /** @type {string} */ kind, /** @type {number} */ line, /** @type {boolean} */ done) => {
        const result = planParser.toggleLine(text[fileOf(kind)], line, done);
        if (!result.ok) return Promise.resolve({ error: 'There is no such line any more.' });
        text[fileOf(kind)] = result.content;
        return Promise.resolve({ ok: true });
      },
      editPlanItem: (/** @type {string} */ id, /** @type {string} */ kind, /** @type {number} */ line, /** @type {string} */ value) => {
        const result = planParser.setLineText(text[fileOf(kind)], line, value);
        if (!result.ok) return Promise.resolve({ error: 'There is no such line any more.' });
        text[fileOf(kind)] = result.content;
        return Promise.resolve({ ok: true });
      },
      appendPlanItem: (/** @type {string} */ id, /** @type {string} */ kind, /** @type {string} */ value) => {
        text['todos.md'] = planParser.appendItem(text['todos.md'], value, 'Todos');
        return Promise.resolve({ ok: true });
      },
    },
  };
}

/** Links that sessions left on plan items. */
const LINKS = [
  { file: 'plan', itemText: 'Phase 2: Build', sessionId: 's1', kind: 'started', at: iso(120) },
  { file: 'plan', itemText: 'Phase 2: Build', sessionId: 's3', kind: 'ticked', at: iso(60) },
  { file: 'plan', itemText: 'Phase 2: Build', sessionId: 'gone', kind: 'started', at: iso(30) },
  { file: 'plan', itemText: 'The screens', sessionId: 's1', kind: 'started', at: iso(45) },
  { file: 'plan', itemText: 'Phase 1: Setup', sessionId: 's2', kind: 'ticked', at: iso(2000) },
  { file: 'todos', itemText: 'Write the changelog', sessionId: 's4', kind: 'started', at: iso(10) },
  { file: 'todos', itemText: 'Update the logo', sessionId: 's1', kind: 'started', at: iso(300) },
  { file: 'todos', itemText: 'Update the logo', sessionId: 's2', kind: 'ticked', at: iso(200) },
];

/**
 * @param {{ tracker?: string, todos?: string, links?: import('./types').PlanLink[] }} [more]
 * @param {import('./types').ProjectPageOptions} [extra]
 */
const withPlan = (more = {}, extra = {}) => {
  const store = live('/demo/alpha', more);
  return { store, opts: many({ results: store.results, ...extra }) };
};

module.exports = { live, LINKS, withPlan };
