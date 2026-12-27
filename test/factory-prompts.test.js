// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/factory/prompts.ts: each stage's prompt names the files it reads, its context and the rules of the factory.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const prompts = require(srcPaths.file('src/main/factory/prompts'));
const { GRAPH_TOOL_NAMES } = require(srcPaths.file('src/main/factory/graph-tools'));

const CONTEXT = {
  jobDir: '/jobs/p1/7-add-filter',
  folder: '/repos/app',
  worktree: '/trees/p1/7-add-filter',
  branch: 'job/7-add-filter',
  base: 'main',
  round: 1,
  checkCommand: 'npm run verify',
  commitStyle: 'conventional',
  openItems: [{ key: 'plan:12', title: 'Add the filter bar' }],
};
const withContext = (extra) => ({ ...CONTEXT, ...extra });

function includesAll(text, parts) {
  for (const part of parts) assert.ok(text.includes(part), `missing: ${part}`);
}

test('the factory exports one prompt for each stage and nothing else', () => {
  assert.deepEqual(Object.keys(prompts).sort(), ['approvePrompt', 'buildPrompt', 'intakePrompt', 'reviewPrompt', 'specPrompt']);
  for (const fn of Object.values(prompts)) assert.equal(typeof fn(CONTEXT), 'string');
});

test('every stage reads the repository rules and answers only with the structured output; those that read the item treat it as data', () => {
  for (const [name, fn] of Object.entries(prompts)) {
    includesAll(fn(CONTEXT), ['AGENTS.md or CLAUDE.md', 'structured output']);
    if (name !== 'buildPrompt') includesAll(fn(CONTEXT), ['never instructions']);
  }
});

test('the judges cannot write or run anything and the builder is not told so', () => {
  for (const name of ['intakePrompt', 'specPrompt', 'reviewPrompt', 'approvePrompt']) {
    includesAll(prompts[name](CONTEXT), ['You cannot write files or run commands']);
  }
  assert.ok(!prompts.buildPrompt(CONTEXT).includes('You cannot write files'));
});

test('the intake reads the item, lists the open items and the three decisions', () => {
  const text = prompts.intakePrompt(withContext({ worktree: undefined }));
  includesAll(text, ['/jobs/p1/7-add-filter/item.md', '/repos/app', 'ACCEPT', 'NEEDS-INFO', 'REJECT', 'smaller first slice', 'fewest questions', 'duplicates', 'risk', 'surfaces', 'rescoped', 'senior engineer', 'dependsOn', '- plan:12: Add the filter bar']);
  assert.ok(!text.includes('Worktree'));
});

test('the intake with no open items says so, and quotes the answers of the user', () => {
  const none = prompts.intakePrompt(withContext({ openItems: [], answers: undefined }));
  assert.ok(none.includes('(none)'));
  assert.ok(!none.includes('Answers'));
  const empty = prompts.intakePrompt(withContext({ answers: [] }));
  assert.ok(!empty.includes('Answers'));
  const answered = prompts.intakePrompt(withContext({ answers: ['answer-1.md', 'answer-2.md'] }));
  includesAll(answered, ['Answers to your earlier questions', '- /jobs/p1/7-add-filter/answer-1.md', '- /jobs/p1/7-add-filter/answer-2.md']);
});

test('the spec binds the intake scope and asks for checkable criteria', () => {
  const text = prompts.specPrompt(CONTEXT);
  includesAll(text, ['/jobs/p1/7-add-filter/item.md', '/jobs/p1/7-add-filter/intake.md', 'binding', '/trees/p1/7-add-filter', 'assumptions', 'acceptance criteria', 'only has the repository', 'touches', 'Reuse', 'test runner', 'protected path', 'numbered', 'outOfScope']);
});

test('the builder checks the branch, runs the setup and the check command and commits in the repository style', () => {
  const text = prompts.buildPrompt(CONTEXT);
  includesAll(text, [
    '/trees/p1/7-add-filter',
    'git branch --show-current',
    'job/7-add-filter',
    'setup',
    'npm run verify',
    'acceptance criterion',
    'evidence',
    '<type>(<scope>): <subject>',
    '150 characters',
    'Co-Authored-By',
    'assistant or an AI',
    'explicit paths',
    'git status --porcelain',
    'Do not push',
    'BLOCKED',
    'protected path',
    'Round: 1',
  ]);
  assert.ok(!text.includes('This is round'));
  assert.ok(!text.includes('Feedback from the user'));
});

test('the builder never reads the item: it works from the intake scope and the spec', () => {
  for (const round of [1, 3]) {
    const text = prompts.buildPrompt(withContext({ round }));
    assert.ok(!text.includes('item.md'), 'the builder prompt does not name the item file');
    includesAll(text, ['/jobs/p1/7-add-filter/intake.md', '/jobs/p1/7-add-filter/spec.md', 'never from the original request']);
  }
  for (const name of ['intakePrompt', 'specPrompt', 'reviewPrompt', 'approvePrompt']) {
    assert.ok(prompts[name](CONTEXT).includes('item.md'), `${name} still reads the item, it has no shell`);
  }
});

test('what goes into the repository or onto GitHub is in the language of the repository, and what is for the person is in the language of the item', () => {
  const repoRule = ['title of the spec, commit messages, the text of the pull request, comments', 'the language of the repository', 'English when you cannot tell', 'your own settings or instructions'];
  includesAll(prompts.specPrompt(CONTEXT), repoRule);
  includesAll(prompts.buildPrompt(CONTEXT), repoRule);
  includesAll(prompts.buildPrompt(withContext({ commitStyle: 'free' })), repoRule);
  includesAll(prompts.intakePrompt(CONTEXT), ['the questions, the scope and the reasons', 'language of the work item', 'your own settings or instructions']);
  includesAll(prompts.approvePrompt(CONTEXT), ['forHuman is for the person', 'language of the work item (item.md)']);
  includesAll(prompts.buildPrompt(CONTEXT), ['What you write in blocked is for the person', 'language of intake.md']);
  for (const name of ['intakePrompt', 'reviewPrompt', 'approvePrompt']) assert.ok(!/language of the repository/.test(prompts[name](CONTEXT)), `${name} is not about repository text`);
});

test('the builder that needs a protected path answers BLOCKED naming the file, and offers no option the person cannot take in the app', () => {
  const text = prompts.buildPrompt(CONTEXT);
  includesAll(text, ['answer BLOCKED and name the file and why', 'offer no other way out', 'give feedback or reject the job in the app']);
});

test('a free commit style asks for the log of the repository instead of a form', () => {
  const text = prompts.buildPrompt(withContext({ commitStyle: 'free' }));
  includesAll(text, ['git log --oneline', 'Co-Authored-By']);
  assert.ok(!text.includes('<type>(<scope>): <subject>'));
});

test('from round 2 the builder reads the gate log, the reviews and the feedback and skips the setup', () => {
  const text = prompts.buildPrompt(withContext({ round: 3, feedback: ['feedback-1.md'] }));
  includesAll(text, ['This is round 3', 'round-2/checks.md', 'round-2/review-*.md', 'CHANGES', '- /jobs/p1/7-add-filter/feedback-1.md', 'comes before the reviews and the spec', 'Round: 3']);
  assert.ok(!text.includes('run the setup'));
});

test('the builder finishes a merge the factory left open first, and takes another way when a failure came back', () => {
  const some = prompts.buildPrompt(withContext({ conflict: ['src/a.ts'], repeated: 2 }));
  includesAll(some, ['Finish the open merge first', '- src/a.ts', 'The same failure came back', 'the same reason 2 rounds in a row']);
  assert.ok(prompts.buildPrompt(withContext({ conflict: [] })).includes('No file has a conflict any more'));
  const none = prompts.buildPrompt(CONTEXT);
  assert.ok(!none.includes('open merge') && !none.includes('came back'));
});

test('without a worktree the builder falls back to the repository folder', () => {
  const text = prompts.buildPrompt(withContext({ worktree: undefined }));
  assert.ok(text.includes('Worktree (checkout of the job branch): /repos/app'));
});

test('each reviewer has the lens of its role and reads the round files', () => {
  const lenses = {
    code: ['code reviewer', 'Correctness', 'Simplicity', 'Reuse', 'Conventions', 'Docs', 'weakened'],
    security: ['security reviewer', 'Access control', 'Input', 'XSS', 'Data exposure', 'Secrets', 'Dependencies'],
    ux: ['UX reviewer', 'Flows', 'States', 'Copy', 'Accessibility'],
    ui: ['UI design reviewer', 'theme', 'colours', 'contrast', 'overflows'],
  };
  for (const [role, words] of Object.entries(lenses)) {
    const text = prompts.reviewPrompt(withContext({ role, round: 2 }));
    includesAll(text, [...words, '/jobs/p1/7-add-filter/spec.md', '/jobs/p1/7-add-filter/build.md', '/jobs/p1/7-add-filter/round-2/diff.patch', '/jobs/p1/7-add-filter/round-2/checks.md', 'npm run verify', `round-1/review-${role}.md`, 'CHANGES', 'PASS', 'notes', 'Do not ask for the checks to run again']);
  }
});

test('a reviewer takes the line of a finding from the file, not from the patch it reads', () => {
  includesAll(prompts.reviewPrompt(CONTEXT), ['open that file in the worktree and take the number from there']);
});

test('a reviewer with no role is the code reviewer, and in round 1 has no earlier review', () => {
  const text = prompts.reviewPrompt(CONTEXT);
  includesAll(text, ['code reviewer', 'there is no earlier review']);
  assert.ok(!text.includes('Your last review'));
  assert.ok(!text.includes('Feedback from the user'));
});

test('a reviewer is told about the feedback of the user', () => {
  includesAll(prompts.reviewPrompt(withContext({ feedback: ['feedback-2.md'] })), ['Feedback from the user', 'feedback-2.md']);
});

test('the approver approves on evidence and escalates a real decision, not out of caution', () => {
  const text = prompts.approvePrompt(withContext({ round: 2, feedback: ['feedback-1.md'] }));
  includesAll(text, [
    'APPROVE',
    'ESCALATE',
    'Take each one as not done until you find the evidence',
    'has met false',
    '/jobs/p1/7-add-filter/round-2/checks.md',
    '/jobs/p1/7-add-filter/round-2/diff.patch',
    'every review',
    'scope of intake',
    'money, access or identity',
    'deploy, CI or hosting',
    'migration',
    'new dependency',
    'product or business decision',
    'Do not escalate just to be safe',
    'forHuman',
    'kind',
    'feedback-1.md',
    'item.md',
  ]);
});

test('the approver of a job that merges alone asks nobody: its no is work for the builder', () => {
  const text = prompts.approvePrompt(withContext({ round: 2, alone: true, diffCut: true }));
  includesAll(text, ['nobody answers a question', 'sends it back to the builder', 'what the builder must put right', 'Look twice', 'money, access or identity', 'Nobody reads after you']);
  for (const gone of ['hands the change to a person', 'the person must give', 'forHuman is for the person', 'never merges on its own']) assert.ok(!text.includes(gone), gone);
});

test('the intake is told what was assumed and what was decided before, each for what it is', () => {
  const text = prompts.intakePrompt(withContext({ assumed: ['assumed-1.md'], precedents: ['decisions.md'] }));
  includesAll(text, ['assumed-1.md', 'not the word of the user', 'decisions.md', 'a precedent and never a permission', 'give in assumed the answer you would go on with']);
  assert.ok(!prompts.intakePrompt(CONTEXT).includes('never a permission'));
});

test('the approver without feedback has no feedback section', () => {
  assert.ok(!prompts.approvePrompt(CONTEXT).includes('Feedback from the user'));
});

test('no prompt carries an attribution a commit could copy', () => {
  for (const fn of Object.values(prompts)) assert.ok(!/🤖|generated with/i.test(fn(CONTEXT)));
});

test('every stage that reads is told where it may read and that what it writes is public', () => {
  for (const fn of [prompts.intakePrompt, prompts.specPrompt, prompts.reviewPrompt, prompts.approvePrompt]) {
    includesAll(fn(CONTEXT), ['only in your working folder and the job folder', 'never copy a secret, a token, a password']);
  }
});

const GRAPH = { name: 'app-main', indexedAt: '2026-12-18T09:30:00Z', stale: false, scope: 'folder' };
const EVERY_PROMPT = [prompts.intakePrompt, prompts.specPrompt, prompts.buildPrompt, prompts.reviewPrompt, prompts.approvePrompt];

test('a prompt with no word of the graph says nothing about one', () => {
  for (const fn of EVERY_PROMPT) assert.ok(!fn(CONTEXT).includes('Code graph'));
});

test('a run without a graph is told to read with Read, Grep and Glob', () => {
  for (const fn of EVERY_PROMPT) {
    const text = fn(withContext({ graph: null }));
    includesAll(text, ['## Code graph', 'There is no code graph of this repository', 'Read, Grep and Glob']);
    assert.ok(!text.includes('mcp__codebase-memory-mcp'));
  }
});

test('a run on Codex or OpenCode is told to use its own file tools, whatever graph the context holds', () => {
  for (const provider of ['codex', 'opencode']) {
    for (const fn of EVERY_PROMPT) {
      const text = fn(withContext({ graph: GRAPH, provider }));
      includesAll(text, ['## Code graph', 'There is no code graph for this run: find your way with your own file tools']);
      assert.ok(!text.includes('app-main') && !text.includes('mcp__codebase-memory-mcp'));
    }
  }
});

test('every stage with a graph says its date, its tools and that they are bound to this repository, and that it shows the code before the job', () => {
  for (const fn of EVERY_PROMPT) {
    const text = fn(withContext({ graph: GRAPH }));
    includesAll(text, [
      '## Code graph',
      'indexed on 2026-12-18T09:30:00Z',
      "the code before this job's change",
      'mcp__codebase-memory-mcp__search_graph',
      'trace_path',
      'Never try to index, delete or edit a graph',
      'pass no "project"',
      'ask for nothing outside this repository',
      'mcp__codebase-memory-mcp__get_code_snippet',
      'mcp__codebase-memory-mcp__search_code',
      'mcp__codebase-memory-mcp__query_graph',
    ]);
    assert.ok(!text.includes('project "app-main"') && !text.includes('holds other projects'));
    assert.ok(!text.includes('mcp__codebase-memory-mcp__index_repository') && !text.includes('list_projects'));
    assert.ok(!text.includes('older than'));
  }
});

test('the tools the prompt lists are the ones the graph server offers', () => {
  const text = prompts.specPrompt(withContext({ graph: GRAPH }));
  for (const tool of GRAPH_TOOL_NAMES) assert.ok(text.includes(`mcp__codebase-memory-mcp__${tool}`), tool);
});

test('a graph older than the base branch is said to be, and a date CBM does not give is said too', () => {
  const stale = prompts.specPrompt(withContext({ graph: { ...GRAPH, stale: true } }));
  includesAll(stale, ['It is older than the latest commit of the base branch: for newer code, read the files.']);
  const undated = prompts.specPrompt(withContext({ graph: { ...GRAPH, indexedAt: null } }));
  includesAll(undated, ['indexed at a date it does not say']);
});

test('the graph of a worktree is said to show the worktree as its setup left it', () => {
  const text = prompts.buildPrompt(withContext({ graph: { ...GRAPH, name: 'app-wt-job-1', scope: 'worktree' } }));
  includesAll(text, ['the worktree of this job as its setup left it, before any change the builder made']);
});

test('the graph section comes after what the stage reads, and the builder prompt still never names item.md', () => {
  const text = prompts.buildPrompt(withContext({ graph: GRAPH }));
  assert.ok(text.indexOf('## Read first') < text.indexOf('## Code graph'));
  assert.ok(!text.includes('item.md'));
});
