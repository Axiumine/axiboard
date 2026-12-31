// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The IPC handlers the main process registers, wherever they live in src/main
// (main.js, app/*, ipc/<domain>.ts): the same channels, each with the same kind
// (handle or on), before and after main.js's registrations moved into
// src/main/ipc/<domain>.ts (WP-24). The list is kept as a golden
// (fixtures/main-ipc-channels.json). And each ipc/<domain>.ts module main.ts
// registers gets from it exactly the names its Deps interface lists, so no
// handler reads a name main.ts forgot to hand over; a part of the app (app/*)
// that registers one hands it a typed object, which the type check holds to the
// same list.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MAIN = path.join(__dirname, '..', 'src', 'main');
const GOLDEN = path.join(__dirname, 'fixtures', 'main-ipc-channels.json');

function sources(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(file));
    else if (/\.(js|ts)$/.test(entry.name)) out.push(file);
  }
  return out;
}

/** A channel's name: words with a dash between them. */
const isChannel = (word) => word.includes('-') && /^[a-z-]+$/.test(word);
/** How a line that registers one starts, in a file that registers them in one place. */
const BEFORE_CHANNEL = ["handle('", "handle(ipcMain, '", "answered(ipcMain, '"];

/**
 * The channels of a file that registers them in one place (`ipcMain.handle(channel, ...)` or a table of names), which turns an
 * error into an answer for all of them: a call of its `handle` or `answered`, or a line of its table (`'channel': ...`, `name: 'channel'`).
 */
function channelsOfOnePlace(code) {
  if (!code.includes('ipcMain.handle(channel') && !code.includes('ipcMain.handle(CHANNELS[')) return [];
  const words = code.split('\n').flatMap((line) => {
    const [before, word, after = ''] = line.split("'");
    if (word === undefined || !isChannel(word)) return [];
    const isCall = BEFORE_CHANNEL.some((start) => `${before}'`.trimStart() === start);
    const isRow = (before.trim() === '' && after.startsWith(':')) || (before.trimEnd().endsWith(':') && after === ',');
    return isCall || isRow ? [word] : [];
  });
  return words.map((word) => `handle ${word}`);
}

/** "handle <channel>" / "on <channel>" for every registration outside comments, sorted. */
function registeredChannels() {
  const out = [];
  for (const file of sources(MAIN)) {
    // Without the comment lines, and as one text: Prettier may put the channel on the line after the bracket.
    const code = fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join('\n');
    for (const match of code.matchAll(/ipcMain\.(handle|on)\(\s*'([^']+)'/g)) out.push(`${match[1]} ${match[2]}`);
    out.push(...channelsOfOnePlace(code));
  }
  return out.sort();
}

test('main registers the same IPC channels, with the same kind, as before WP-24', () => {
  const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
  assert.deepEqual(registeredChannels(), golden.toSorted());
});

/** The top-level keys of an object literal's text (shorthand or `key: value`). */
function literalKeys(text) {
  const keys = [];
  let depth = 0;
  let start = 0;
  const parts = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  for (const part of parts) {
    const match = part.trim().match(/^([A-Za-z_$][\w$]*)\s*(?::|$)/);
    if (match) keys.push(match[1]);
  }
  return keys.sort();
}

/** Whether a part of the app registers `ipc/<stem>.ts`: it imports its register(). */
function registeredByPart(stem) {
  return sources(path.join(MAIN, 'app')).some((file) =>
    fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .some((line) => line.startsWith('import { register as ') && line.endsWith(` from '../ipc/${stem}';`)),
  );
}

/** The call main.ts registers `ipc/<stem>.ts` with, up to its bracket: the name it imports its register() by. Null when a part does it. */
function registeredByMain(main, stem) {
  const imported = main.split('\n').find((line) => line.startsWith('import { register as ') && line.endsWith(` from './ipc/${stem}';`));
  return imported ? `${imported.slice('import { register as '.length, imported.indexOf(' }'))}(` : null;
}

/** The text between the bracket at `open` and its match. */
function balanced(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if ('([{'.includes(text[i])) depth++;
    else if (')]}'.includes(text[i])) {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  throw new Error('unbalanced');
}

/** The members of `export interface <Name>` (top level only), sorted. */
function interfaceKeys(source, name) {
  const at = source.indexOf(`export interface ${name} {`);
  assert.ok(at >= 0, `interface ${name}`);
  const body = balanced(source, source.indexOf('{', at));
  const keys = [];
  let depth = 0;
  for (const line of body.split('\n')) {
    if (depth === 0) {
      const match = line.match(/^\s*([A-Za-z_$][\w$]*)\??\s*[:(<]/);
      if (match) keys.push(match[1]);
    }
    for (const ch of line) {
      if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) depth--;
    }
  }
  return [...new Set(keys)].sort();
}

// The tool domains' modules (WP-24b); the others are wired their own way.
const TOOL_DOMAINS = ['schedules', 'git', 'github', 'project-files', 'worktrees', 'lsp', 'knowledge', 'shell', 'files', 'drafts', 'commands', 'prompt-improver', 'tasks', 'process-usage', 'task-manager', 'remote', 'squads'];

test('each ipc/<domain>.ts gets from main.js exactly the names its Deps list', () => {
  const dir = path.join(MAIN, 'ipc');
  const modules = TOOL_DOMAINS.map((stem) => `${stem}.ts`).filter((name) => fs.existsSync(path.join(dir, name)));
  const main = fs.readFileSync(path.join(MAIN, 'main.ts'), 'utf8');
  for (const name of modules) {
    const stem = name.replace(/\.ts$/, '');
    const source = fs.readFileSync(path.join(dir, name), 'utf8');
    const call = registeredByMain(main, stem);
    if (!call) {
      assert.ok(registeredByPart(stem), `${stem}: main.ts or a part of the app registers it`);
      continue;
    }
    const at = main.indexOf(call);
    assert.ok(at >= 0, `${stem}: main.ts calls the register() it imports`);
    const args = balanced(main, at + call.length - 1);
    const getter = args.lastIndexOf('() => ({');
    assert.ok(getter >= 0, `${stem}: main.js hands its state through a getter`);
    const given = literalKeys(balanced(args, getter + '() => ('.length));
    const depsName = (source.match(/get: \(\) => (\w+Deps)\b/) || [])[1];
    assert.ok(depsName, `${stem}: register(…, get: () => …Deps)`);
    assert.deepEqual(given, interfaceKeys(source, depsName), `${stem}: main.js's getter and ${depsName}`);
  }
});

// The core domains' modules (WP-24a): main.js hands each an object of getters,
// `get name() { return name; }`, and a setter, `set name(value) { name = value; }`,
// for a let a handler sets.
const CORE_DOMAINS = ['projects', 'settings', 'sessions', 'terminals', 'windows', 'app'];

test('each core ipc/<domain>.ts gets from main.js exactly the names its Deps list, each through a getter of its own name', () => {
  const dir = path.join(MAIN, 'ipc');
  const main = fs.readFileSync(path.join(MAIN, 'main.ts'), 'utf8');
  for (const stem of CORE_DOMAINS) {
    const source = fs.readFileSync(path.join(dir, `${stem}.ts`), 'utf8');
    const call = registeredByMain(main, stem);
    if (!call) {
      assert.ok(registeredByPart(stem), `${stem}: main.ts or a part of the app registers it`);
      continue;
    }
    const at = main.indexOf(call);
    assert.ok(at >= 0, `${stem}: main.ts calls the register() it imports`);
    const args = balanced(main, at + call.length - 1);
    assert.ok(args.startsWith('ipcMain, {'), `${stem}: main.js hands it ipcMain and an object`);
    const object = balanced(args, args.indexOf('{'));
    const getters = [...object.matchAll(/\bget ([A-Za-z_$][\w$]*)\(\) \{\s*return (?:state\.)?([A-Za-z_$][\w$]*);\s*}/g)];
    for (const [, key, value] of getters) assert.equal(value, key, `${stem}: get ${key}() returns ${key}`);
    for (const [, key, target] of object.matchAll(/\bset ([A-Za-z_$][\w$]*)\(value\) \{\s*(?:state\.)?([A-Za-z_$][\w$]*) = value;\s*}/g)) {
      assert.equal(target, key, `${stem}: set ${key}() sets ${key}`);
      assert.ok(
        getters.some(([, name]) => name === key),
        `${stem}: ${key} has a getter too`,
      );
    }
    const members = object
      .replace(/\bget [A-Za-z_$][\w$]*\(\) \{\s*return (?:state\.)?[A-Za-z_$][\w$]*;\s*},?/g, '')
      .replace(/\bset [A-Za-z_$][\w$]*\(value\) \{\s*(?:state\.)?[A-Za-z_$][\w$]* = value;\s*},?/g, '')
      .trim();
    assert.equal(members, '', `${stem}: only getters and setters`);
    const depsName = (source.match(/ctx: (\w+Deps)\): void/) || [])[1];
    assert.ok(depsName, `${stem}: register(ipcMain, ctx: …Deps)`);
    assert.deepEqual(getters.map(([, key]) => key).sort(), interfaceKeys(source, depsName), `${stem}: main.js's getters and ${depsName}`);
  }
});
