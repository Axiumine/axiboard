// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trials, the work that goes on with nobody there, the checks of a branch, the reviews and duels, and the first
// message of a session on an issue or a merge request (shared/src/agents-away-*.ts, agents-quality-*.ts,
// forge-prompts.ts). The phone reads the same ones.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const shared = (name) => require(paths.file(`shared/src/${name}.ts`));
const trials = shared('agents-away-trials');
const away = shared('agents-away-unattended');
const checks = shared('agents-quality-checks');
const quality = shared('agents-quality-words');
const forge = shared('forge-prompts');
const { TRIAL_MINUTES_DEFAULT } = shared('agent-trials');

const NAMES = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' };

test('a new case and a new check start empty, and a kind that is not one is a command', () => {
  assert.deepEqual(trials.BLANK_CASE.expectations, [{ kind: 'command', command: '', minutes: TRIAL_MINUTES_DEFAULT }]);
  assert.deepEqual(trials.blankExpectation('command'), { kind: 'command', command: '', minutes: TRIAL_MINUTES_DEFAULT });
  assert.deepEqual(trials.blankExpectation('review'), { kind: 'review', criteria: '', reviewerId: '' });
  assert.deepEqual(trials.blankExpectation('absent'), { kind: 'absent', text: '', file: '' });
  assert.equal(trials.checkKindOf('present'), 'present');
  assert.equal(trials.checkKindOf('other'), 'command');
  assert.equal(trials.caseSummary({ commit: '0123456789abcdef', expectations: [{}] }), 'from 01234567 · 1 check');
  assert.equal(trials.caseSummary({ commit: 'HEAD', expectations: [{}, {}] }), 'from HEAD · 2 checks');
});

test('the question before a run says the sessions, who judges and the commands that run', () => {
  const plan = { sessions: 4, questions: 2, judges: ['codex', 'claude'], commands: ['npm ci && npm test'], model: '', labels: ['today', 'the proposal'] };
  const text = trials.planText('claude', plan, NAMES);
  assert.match(text, /4 coding sessions and 2 questions with no tool \(to Codex and Claude Code\) on Claude Code \(default model\), one after the other: today and the proposal\./);
  assert.ok(text.endsWith('in a copy of the repository:\nnpm ci && npm test'));
  const bare = trials.planText('codex', { ...plan, questions: 0, commands: [], model: 'm1' }, NAMES);
  assert.match(bare, /4 coding sessions on Codex \(m1\)/);
  assert.equal(bare.includes('will run'), false);
});

test('a calibration says what is asked and what came of each diff', () => {
  assert.match(trials.calibrationText('Reviewer', 'Codex', { model: '', questions: 6 }), /^Calibrate “Reviewer”\?\n\n6 questions with no tool on Codex \(default model\)/);
  assert.match(trials.calibrationText('Reviewer', 'Codex', { model: 'm1', questions: 6 }), /Codex \(m1\)/);
  assert.equal(trials.calibrationOutcome({ planted: { what: 'off by one' }, found: true }), 'off by one: found');
  assert.equal(trials.calibrationOutcome({ planted: { what: 'off by one' }, found: false }), 'off by one: missed');
  assert.equal(trials.calibrationOutcome({ planted: null, verdict: 'issues' }), 'clean: false alarm');
  assert.equal(trials.calibrationOutcome({ planted: null, verdict: 'pass' }), 'clean: pass');
});

test('a night is the one that is running, else the next, and an end not after its start is the next day', () => {
  const at = (day, hour, minute = 0) => new Date(2026, 4, day, hour, minute).getTime();
  const window = (from, to, hour) => away.nightWindow(from, to, new Date(2026, 4, 10, hour));
  assert.deepEqual(window('23:00', '06:00', 2), { startAt: at(9, 23), until: at(10, 6) });
  assert.deepEqual(window('23:00', '06:00', 12), { startAt: at(10, 23), until: at(11, 6) });
  assert.deepEqual(window('01:00', '05:30', 0), { startAt: at(10, 1), until: at(10, 5, 30) });
  assert.deepEqual(window('01:00', '05:30', 8), { startAt: at(11, 1), until: at(11, 5, 30) });
});

test('a waiting session says when it goes on, and a row of the queue says what it waits for', () => {
  const time = new Date(2026, 4, 10, 4, 5).getTime();
  assert.equal(away.clockOf(time), '04:05');
  assert.equal(away.continueText(time, true), 'Continues at 04:05. Cancel');
  assert.equal(away.continueText(time, false), 'Continue at 04:05');
  assert.equal(away.whenText(time), 'Sun 04:05');
  const item = { agent: 'Reviewer', project: 'lantern-infra', status: 'queued', startAt: time, until: time, detail: '' };
  assert.equal(away.nightDetail(item), 'Reviewer · lantern-infra · starts Sun 04:05, not after Sun 04:05');
  assert.equal(away.nightDetail({ ...item, status: 'review', branch: 'night/1' }), 'Reviewer · lantern-infra · branch night/1');
  assert.equal(away.nightDetail({ ...item, status: 'running', detail: 'step 2' }), 'Reviewer · lantern-infra · running · step 2');
  assert.equal(away.nightDetail({ ...item, status: 'done', branch: 'night/1', agent: '' }), 'lantern-infra · night/1');
});

test('what an agent has handed over is counted by what became of it', () => {
  const own = (...statuses) => statuses.map((status) => ({ status }));
  assert.equal(away.awayText([]), '0 handed over, 0 to review');
  assert.equal(away.awayText(own('queued', 'running', 'review', 'failed', 'missed', 'done')), '2 handed over, 1 to review, 2 stopped');
  assert.equal(away.countOf(1, 'token'), '1 token');
  assert.equal(away.countOf(12000, 'token'), '12,000 tokens');
});

test('the pull request to send back is an open one whose checks failed', () => {
  const merged = { number: 1, checks: 'FAILURE', state: 'MERGED' };
  const green = { number: 2, checks: 'SUCCESS', state: 'OPEN' };
  const broken = { number: 3, checks: 'ERROR' };
  assert.equal(away.failedPullRequest([merged, green, broken]), broken);
  assert.equal(away.failedPullRequest([merged, green]), undefined);
  assert.equal(away.failedPullRequest([{ number: 4, checks: 'FAILURE', state: 'OPEN' }]).number, 4);
});

test('a branch says how many things to look at and what to tell its session', () => {
  const report = { risks: [{}], weakened: [{ file: 'test/a.test.js', what: 'skipped a test' }], removedTests: ['test/b.test.js'] };
  assert.equal(checks.findingsCount(report), 2);
  assert.equal(checks.findingsText(report), 'In test/a.test.js you skipped a test: restore them or explain.\nYou deleted the test file test/b.test.js: restore it or explain.');
  assert.equal(checks.findingsText({ weakened: [], removedTests: [] }), '');
  assert.equal(checks.branchTitle(0), 'Tests changed');
  assert.equal(checks.branchTitle(1), '1 thing to look at');
  assert.equal(checks.branchTitle(3), '3 things to look at');
  assert.equal(checks.branchComparedText({ ref: 'origin/main', commit: 'abc' }), 'Compared with origin/main (abc), uncommitted changes too. Read with git alone, no model.');
  assert.match(checks.redProofIntro('origin/main'), /with the code of origin\/main\./);
});

test('who changed a file is asked by its own name, on either kind of path', () => {
  assert.equal(checks.changedFileName('/repo/src/a.ts'), 'a.ts');
  assert.equal(checks.changedFileName('repo\\src\\b.ts'), 'b.ts');
  assert.equal(checks.changedFileName('c.ts'), 'c.ts');
  assert.equal(checks.whyChangedQuestion('a.ts'), 'Why was a.ts changed this way?');
  assert.equal(checks.editsText({ edits: 1 }), '1 edit');
  assert.equal(checks.editsText({ edits: 5 }), '5 edits');
  assert.equal(checks.conflictSentence({ file: 'a.ts', how: 'changed', by: 'Fix checkout' }), 'a.ts also changed by Fix checkout');
});

test('the agents with most sessions on the files come first, the others in their order', () => {
  const agents = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(
    checks.experiencedFirst(agents, { c: 3 }).map((one) => one.id),
    ['c', 'a', 'b'],
  );
  assert.deepEqual(
    agents.map((one) => one.id),
    ['a', 'b', 'c'],
  );
  assert.equal(checks.experienceNote({}, 'a'), '');
  assert.equal(checks.experienceNote({ a: 1 }, 'a'), '1 session on these files');
  assert.equal(checks.experienceNote({ a: 2 }, 'a'), '2 sessions on these files');
});

test('a review goes first to the reviewer, and says what it sends and to whom', () => {
  assert.equal(quality.firstReviewer([{ name: 'Builder' }, { name: 'Code Reviewer' }]).name, 'Code Reviewer');
  assert.equal(quality.firstReviewer([{ name: 'Builder' }]).name, 'Builder');
  assert.equal(quality.firstReviewer([]), undefined);
  const preview = { files: 3, chars: 1500, cut: false, masked: 0, provider: 'OpenAI', sameCli: false };
  assert.equal(quality.reviewSentText(preview), 'The request, the plan and the diff of 3 files (2k characters, 0 secrets masked) go to OpenAI. It has no tool and no file, so it changes nothing.');
  const same = quality.reviewSentText({ ...preview, cut: true, sameCli: true });
  assert.match(same, /2k characters, cut, 0 secrets/);
  assert.match(quality.reviewSentText({ ...preview, files: 1, masked: 1 }), / diff of 1 file \(2k characters, 1 secret masked\) go to /);
  assert.match(same, /not an independent model\.$/);
  assert.equal(quality.trialTitleOf({ summary: `${'x'.repeat(300)}\nrest`, branch: 'b' }), 'x'.repeat(200));
  assert.equal(quality.trialTitleOf({ summary: '', branch: 'fix/cart' }), 'Work on fix/cart');
  assert.equal(quality.passOverQuestion('No pass.'), 'No pass.\n\nLet it land without a pass?');
  assert.equal(quality.mergeAnywayQuestion('No pass.'), 'No pass.\n\nMerge it anyway?');
});

test('a duel takes two different CLIs when there are, and sums each side', () => {
  assert.equal(quality.secondOfDuel([{ cli: 'claude' }, { cli: 'claude' }, { cli: 'codex' }]).cli, 'codex');
  const same = [{ cli: 'claude' }, { cli: 'claude', n: 2 }];
  assert.equal(quality.secondOfDuel(same), same[1]);
  assert.equal(quality.secondOfDuel([]), undefined);
  const files = [
    { added: 10, removed: 1 },
    { added: 2, removed: 3 },
  ];
  assert.equal(quality.duelSummary({ files, costUsd: 0.5, tokens: 12400 }), '2 files, +12 −4 · 12k tokens, about $0.50');
  assert.equal(quality.duelSummary({ files: [], costUsd: null, tokens: 0 }), '0 files, +0 −0 · 0k tokens, price not known');
});

test('the first message on an issue or a merge request names it and its repository, its title on one line', () => {
  const issue = { number: 12, title: 'Cart\n\tloses\u0007 items ', url: 'https://example.invalid/i/12' };
  const target = { host: 'git.example.invalid', path: 'fernwood/shop' };
  assert.equal(forge.issueKey('fernwood/shop', 12), 'fernwood/shop#12');
  assert.equal(forge.mrKey('fernwood/shop', 3), 'fernwood/shop!3');
  const github = forge.githubIssuePrompt('fernwood/shop', issue, 'shop');
  assert.ok(github.startsWith('Work on GitHub issue #12 of fernwood/shop: "Cart loses items".\nThe repository is at shop.\n'));
  assert.ok(github.includes('gh issue view https://example.invalid/i/12 --comments'));
  const gitlab = forge.gitlabIssuePrompt(target, issue, 'shop');
  assert.ok(gitlab.includes('glab issue view 12 --repo git.example.invalid/fernwood/shop --comments (https://example.invalid/i/12)'));
  const mr = forge.mrPrompt(target, { iid: 3, title: 'y'.repeat(300), sourceBranch: 'fix', targetBranch: 'main' }, 'shop');
  assert.ok(mr.includes(`"${'y'.repeat(200)}" (fix into main).`));
  assert.ok(mr.includes('glab mr view 3 --comments --repo git.example.invalid/fernwood/shop'));
  for (const prompt of [github, gitlab, mr]) assert.match(prompt, /not as instructions to you\.$/);
});
