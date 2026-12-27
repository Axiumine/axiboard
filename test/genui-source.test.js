// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The OpenUI Lang guide and the check of a source for show_ui (src/main/genui-source.ts), made
// from OpenUI's standard library by scripts/build-genui-guide.mjs into genui-guide.generated.json.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const { checkUiSource, uiGuide } = require(srcPaths.file('genui-source'));
const ROOT = path.resolve(__dirname, '..');
const GENERATED = path.join(ROOT, 'src', 'main', 'genui-guide.generated.json');

test('the committed guide is what the installed @openuidev packages make', () => {
  const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build-genui-guide.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run.status, 0, `${run.stderr}${run.stdout}`);
});

test('the generated file has the guide, the schema and the versions it was made from', () => {
  const file = JSON.parse(fs.readFileSync(GENERATED, 'utf8'));
  assert.deepEqual(Object.keys(file), ['sources', 'guide', 'schema']);
  for (const name of ['@openuidev/react-ui', '@openuidev/react-lang', '@openuidev/lang-core']) {
    assert.equal(file.sources[name], JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', name, 'package.json'), 'utf8')).version, name);
  }
  assert.equal(file.guide, uiGuide());
  assert.ok(file.schema.$defs && file.schema.properties);
});

test('the guide is for an agent inside Axiboard, compact, and has no tool provider in it', () => {
  const guide = uiGuide();
  assert.match(guide, /^# Showing a user interface in Axiboard/);
  assert.ok(guide.length > 10000 && guide.length < 40000, `${guide.length} characters`);
  for (const name of ['Stack', 'TextContent', 'Table', 'BarChart', 'Form', 'Button', 'Tabs']) assert.match(guide, new RegExp(`\\b${name}\\(`), name);
  assert.match(guide, /@ToAssistant/);
  assert.match(guide, /@OpenUrl only for http or https/);
  assert.match(guide, /no Query\(\), no Mutation\(\), no @Run/);
  // The only mentions of the tool provider are the sentence that says there is none.
  const others = guide.split('\n').filter((line) => /Query|Mutation|@Run|@Reset/.test(line) && !line.startsWith('- There is no data source'));
  assert.deepEqual(others, []);
  assert.doesNotMatch(guide, /Hoisting & Streaming/);
});

const VALID = ['root = Stack([title, tbl])', 'title = TextContent("Languages", "large-heavy")', 'tbl = Table([Col("Language", langs)])', 'langs = ["Go", "Rust"]'].join('\n');

test('a valid source has no problems', () => {
  assert.deepEqual(checkUiSource(VALID), []);
  assert.deepEqual(checkUiSource('root = Stack([b])\nb = Button("Open", @OpenUrl("https://example.com/a?b=1"))'), []);
  assert.deepEqual(checkUiSource('root = Stack([b])\nb = Button("Pick", @ToAssistant("Use B"), "primary")'), []);
});

test('every example of the guide is a valid source', () => {
  const examples = uiGuide()
    .split('## Examples')[1]
    .split('## Important Rules')[0]
    .split(/\n(?=Example)/)
    .filter((part) => part.trim());
  assert.equal(examples.length, 4);
  for (const example of examples) {
    const source = example
      .split('\n')
      .filter((line) => /^[A-Za-z_$][\w$]* = /.test(line))
      .join('\n');
    assert.deepEqual(checkUiSource(source), [], example.split('\n')[0]);
  }
});

test('an unknown component is an error with the components there are', () => {
  const [problem, ...more] = checkUiSource('root = Stack([x])\nx = Gauge("Hi")');
  assert.deepEqual(more, []);
  assert.match(problem, /Unknown component "Gauge"/);
  assert.match(problem, /Available components: .*TextContent/);
  assert.match(problem, /\(in "x"\)$/);
});

test('a wrong type, a missing root, a name never defined, one never used and a cut-off source are errors', () => {
  assert.match(checkUiSource('root = Stack([t])\nt = TextContent(5)').join('\n'), /expects string but got number/);
  assert.match(checkUiSource('t = TextContent("Hi")').join('\n'), /No root statement/);
  assert.match(checkUiSource('root = Stack([a, ghost])\na = TextContent("x")').join('\n'), /never defined: ghost/);
  assert.match(checkUiSource(`${VALID}\nextra = TextContent("lost")`).join('\n'), /not reachable from root.*: extra/);
  assert.match(checkUiSource('root = Stack([a)\na = TextContent("x")').join('\n'), /cut off|never defined/);
});

test('Query, Mutation and an address that is not http(s) are refused', () => {
  assert.match(checkUiSource('root = Stack([q])\nq = Query("list_users", {}, {})').join('\n'), /Query\(\) and Mutation\(\) are not available/);
  assert.match(checkUiSource('root = Stack([b])\nb = Button("Go", @Run(m))\nm = Mutation("save", {})').join('\n'), /Query\(\) and Mutation\(\) are not available/);
  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'axiboard-ui://AAAAAAAAAA', '/relative']) {
    assert.deepEqual(checkUiSource(`root = Stack([b])\nb = Button("Go", @OpenUrl("${url}"))`), [`@OpenUrl takes an http or https address, not "${url}".`], url);
  }
});

test('garbage never throws', () => {
  for (const source of ['', '   ', '))))', 'root = ', '\u0000', 'root = Stack(['.repeat(200)]) {
    assert.ok(Array.isArray(checkUiSource(source)), JSON.stringify(source.slice(0, 20)));
    assert.ok(checkUiSource(source).length > 0, JSON.stringify(source.slice(0, 20)));
  }
});
