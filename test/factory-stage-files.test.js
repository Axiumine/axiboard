// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require(srcPaths.file('src/common/factory/stage-files.ts'));

const ITEM = {
  key: 'issue:42',
  source: 'issue',
  id: '42',
  title: 'Add CSV\n  export',
  body: 'body',
  url: 'https://example.test/o/r/issues/42',
  provenance: { trusted: true },
};
const SUMMARY = ['First point', 'Second point'];
const lines = (text) => text.split('\n');

const intake = (extra = {}) => ({
  decision: 'ACCEPT',
  risk: 'medium',
  surfaces: ['ui', 'security'],
  rescoped: true,
  summary: SUMMARY,
  scope: 'Export the list as CSV.',
  why: 'Users ask for it.',
  questions: [],
  dependsOn: [],
  ...extra,
});

test('intakeFile: the verdict first, then risk, surfaces, rescoped and the item', () => {
  const text = S.intakeFile(intake(), ITEM);
  assert.deepEqual(lines(text).slice(0, 7), [
    'DECISION: ACCEPT',
    'RISK: medium',
    'SURFACES: ui, security',
    'RESCOPED: yes',
    'ITEM: Add CSV export',
    'URL: https://example.test/o/r/issues/42',
    '',
  ]);
  assert.match(
    text,
    /\n\n## Summary\n\n- First point\n- Second point\n\n## Scope\n\nExport the list as CSV\.\n\n## Why\n\nUsers ask for it\.\n\n## Questions\n\nNone\.\n$/,
  );
});

test('intakeFile: needs-info lists numbered questions, no surface and no url', () => {
  const item = { ...ITEM };
  delete item.url;
  const text = S.intakeFile(
    intake({
      decision: 'NEEDS-INFO',
      surfaces: [],
      rescoped: false,
      scope: '',
      questions: ['Which list?', 'Which columns?'],
    }),
    item,
  );
  assert.deepEqual(lines(text).slice(0, 6), [
    'DECISION: NEEDS-INFO',
    'RISK: medium',
    'SURFACES: none',
    'RESCOPED: no',
    'ITEM: Add CSV export',
    '',
  ]);
  assert.match(text, /## Scope\n\nNone\.\n/);
  assert.match(text, /## Questions\n\n1\. Which list\?\n2\. Which columns\?\n$/);
});

const spec = (extra = {}) => ({
  title: 'CSV export',
  summary: SUMMARY,
  context: 'Lives in src/list.ts.',
  requirements: ['Add a button', 'Write the file'],
  acceptance: [
    { criterion: 'The button exists', verify: 'Open the list page' },
    { criterion: 'The file is valid', verify: 'npm test' },
  ],
  outOfScope: ['Excel'],
  assumptions: [],
  touches: ['src/list.ts'],
  ...extra,
});

test('specFile: status, titles, then the numbered requirements and criteria with how to check', () => {
  const text = S.specFile(spec(), ITEM);
  assert.deepEqual(lines(text).slice(0, 5), [
    'STATUS: READY',
    'TITLE: CSV export',
    'ITEM: Add CSV export',
    'URL: https://example.test/o/r/issues/42',
    '',
  ]);
  assert.match(
    text,
    /## Context\n\nLives in src\/list\.ts\.\n\n## Requirements\n\n1\. Add a button\n2\. Write the file\n\n/,
  );
  assert.match(
    text,
    /## Acceptance criteria\n\n1\. The button exists\n {3}How to check: Open the list page\n2\. The file is valid\n {3}How to check: npm test\n\n/,
  );
  assert.match(text, /## Out of scope\n\n- Excel\n\n## Assumptions\n\nNone\.\n$/);
});

test('specFile: empty lists read None.', () => {
  const text = S.specFile(spec({ requirements: [], acceptance: [], outOfScope: [] }), { ...ITEM, url: undefined });
  assert.match(text, /## Requirements\n\nNone\.\n\n## Acceptance criteria\n\nNone\.\n\n## Out of scope\n\nNone\./);
  assert.doesNotMatch(text, /URL:/);
});

const build = (extra = {}) => ({
  status: 'READY',
  summary: SUMMARY,
  changes: ['src/list.ts: button'],
  acceptance: [
    { criterion: 'The button exists', met: true, evidence: 'test/list.test.js' },
    { criterion: 'The file is valid', met: false, evidence: 'not run' },
  ],
  validation: ['npm test: passed'],
  log: 'Added the button.',
  blocked: '',
  ...extra,
});

test('buildFile: status, changes, the checklist with evidence, validation and the round log', () => {
  const text = S.buildFile(build(), 2);
  assert.equal(lines(text)[0], 'STATUS: READY');
  assert.match(text, /## Changes\n\n- src\/list\.ts: button\n\n/);
  assert.match(
    text,
    /## Acceptance criteria\n\n- \[x\] The button exists\n {2}Evidence: test\/list\.test\.js\n- \[ \] The file is valid\n {2}Evidence: not run\n\n/,
  );
  assert.match(text, /## Validation\n\n- npm test: passed\n\n## Log\n\n### Round 2\n\nAdded the button\.\n$/);
  assert.doesNotMatch(text, /## Blocked/);
});

test('buildFile: a blocked build says what blocks it; empty lists read None.', () => {
  const text = S.buildFile(
    build({ status: 'BLOCKED', blocked: 'No API key', changes: [], acceptance: [], validation: [] }),
    1,
  );
  assert.equal(lines(text)[0], 'STATUS: BLOCKED');
  assert.match(
    text,
    /## Changes\n\nNone\.\n\n## Acceptance criteria\n\nNone\.\n\n## Validation\n\nNone\.\n\n## Blocked\n\nNo API key\n\n## Log\n\n### Round 1/,
  );
});

test('reviewFile: verdict and role, numbered findings with the fix, notes', () => {
  const text = S.reviewFile('security', {
    verdict: 'CHANGES',
    summary: SUMMARY,
    findings: [
      { where: 'src/a.ts:3', problem: 'Unescaped input', fix: 'Escape it' },
      { where: 'src/b.ts:9', problem: 'No check', fix: 'Add one' },
    ],
    notes: ['Looks fine otherwise'],
  });
  assert.deepEqual(lines(text).slice(0, 3), ['VERDICT: CHANGES', 'ROLE: security', '']);
  assert.match(
    text,
    /## Findings\n\n1\. src\/a\.ts:3: Unescaped input\n {3}Fix: Escape it\n2\. src\/b\.ts:9: No check\n {3}Fix: Add one\n\n## Notes\n\n- Looks fine otherwise\n$/,
  );
});

test('reviewFile: a pass with no finding or note reads None.', () => {
  const text = S.reviewFile('code', { verdict: 'PASS', summary: SUMMARY, findings: [], notes: [] });
  assert.equal(lines(text)[0], 'VERDICT: PASS');
  assert.match(text, /## Findings\n\nNone\.\n\n## Notes\n\nNone\.\n$/);
});

const approve = (extra = {}) => ({
  decision: 'APPROVE',
  summary: SUMMARY,
  why: 'It meets the spec.',
  acceptance: [
    { criterion: 'The button exists', met: true, how: 'Ran the page' },
    { criterion: 'The file is valid', met: false, how: 'Not checked' },
  ],
  forHuman: '',
  kind: 'none',
  ...extra,
});

test('decisionFile: an approval starts with APPROVE, no kind line, an empty section for the person', () => {
  const text = S.decisionFile(approve());
  assert.deepEqual(lines(text).slice(0, 3), ['APPROVE', '', '## Summary']);
  assert.match(text, /## Why\n\nIt meets the spec\.\n\n/);
  assert.match(
    text,
    /## Acceptance criteria\n\n- \[x\] The button exists\n {2}How: Ran the page\n- \[ \] The file is valid\n {2}How: Not checked\n\n/,
  );
  assert.match(text, /## For the person\n\nNone\.\n$/);
});

test('decisionFile: an escalation starts with ESCALATE, names the kind and asks the person', () => {
  const text = S.decisionFile(
    approve({ decision: 'ESCALATE', kind: 'rule', acceptance: [], forHuman: 'Look at .github/ci.yml' }),
  );
  assert.deepEqual(lines(text).slice(0, 3), ['ESCALATE', 'KIND: rule', '']);
  assert.match(text, /## Acceptance criteria\n\nNone\.\n\n## For the person\n\nLook at \.github\/ci\.yml\n$/);
});

const report = (extra = {}) => ({
  pass: true,
  exitCode: 0,
  seconds: 42,
  commit: 'abc1234',
  protected: [],
  scriptsChanged: false,
  logTail: 'all green',
  ...extra,
});

test('checksFile: a pass, with its facts, no protected path and the output fenced', () => {
  const text = S.checksFile(report(), 2);
  assert.deepEqual(lines(text).slice(0, 7), [
    'GATE: PASS',
    'ROUND: 2',
    'COMMIT: abc1234',
    'EXIT: 0',
    'SECONDS: 42',
    '',
    '## Summary',
  ]);
  assert.match(
    text,
    /- The checks passed \(exit code 0\) in 42 seconds\.\n\n## Protected paths\n\nNone\.\n\n## Output\n\n```\nall green\n```\n$/,
  );
});

test('checksFile: a failure lists the protected paths and the changed scripts', () => {
  const text = S.checksFile(
    report({ pass: false, exitCode: 1, protected: ['local.sh', '.github/ci.yml'], scriptsChanged: true }),
    1,
  );
  assert.equal(lines(text)[0], 'GATE: FAIL');
  assert.match(
    text,
    /- The checks failed \(exit code 1\) in 42 seconds\.\n- The branch changed protected paths\.\n- The branch changed the scripts of package\.json\.\n/,
  );
  assert.match(text, /## Protected paths\n\n- local\.sh\n- \.github\/ci\.yml\n/);
});

test('checksFile: checks that passed on a branch the rules turned down say so, not that they failed with exit code 0', () => {
  const protectedOnly = S.checksFile(report({ pass: false, protected: ['.github/ci.yml', 'local.sh'] }), 1);
  assert.equal(lines(protectedOnly)[0], 'GATE: FAIL');
  assert.match(protectedOnly, /- The checks passed, but the branch changed protected paths: \.github\/ci\.yml, local\.sh\.\n- The checks ran in 42 seconds \(exit code 0\)\.\n\n## Protected paths/);
  assert.equal(protectedOnly.includes('failed'), false);
  const scriptsOnly = S.checksFile(report({ pass: false, scriptsChanged: true }), 1);
  assert.match(scriptsOnly, /- The checks passed, but the branch changed the scripts of package\.json\.\n- The checks ran in 42 seconds \(exit code 0\)\./);
  const both = S.checksFile(report({ pass: false, protected: ['a.yml'], scriptsChanged: true }), 1);
  assert.match(both, /- The checks passed, but the branch changed protected paths: a\.yml, and the branch changed the scripts of package\.json\.\n/);
  const odd = S.checksFile(report({ pass: false }), 1);
  assert.match(odd, /- The checks failed \(exit code 0\) in 42 seconds\.\n\n## Protected paths/);
});

test('checksFile: the fence is longer than any run of backticks in the output', () => {
  const text = S.checksFile(report({ logTail: 'a ````` b `x`' }), 1);
  assert.match(text, /## Output\n\n``````\na ````` b `x`\n``````\n$/);
});

test('what the agents wrote goes in as it is', () => {
  const text = S.reviewFile('ux', {
    verdict: 'PASS',
    summary: ['**bold** <b>x</b>'],
    findings: [],
    notes: ['$(rm -rf /)'],
  });
  assert.match(text, /- \*\*bold\*\* <b>x<\/b>/);
  assert.match(text, /- \$\(rm -rf \/\)/);
});

test('a requirement that comes with a number of its own is numbered once, and a number that is part of its text stays', () => {
  const text = S.specFile(spec({ requirements: ['1. Add a button', '2) Write the file', '3 retries at most', '1.5 seconds at most'], acceptance: [{ criterion: '1. It exists', verify: 'npm test' }] }), ITEM);
  assert.match(text, /## Acceptance criteria\n\n1\. It exists\n/);
  assert.match(text, /## Requirements\n\n1\. Add a button\n2\. Write the file\n3\. 3 retries at most\n4\. 1\.5 seconds at most\n/);
});
