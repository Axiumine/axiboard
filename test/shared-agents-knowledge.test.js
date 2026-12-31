// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Memory tab, the skills, Ask an agent, and the words of Learn and of export and import
// (shared/src/agents-knowledge-*.ts, agents-ask-model.ts, agents-learn-*.ts). The phone reads the same ones.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const shared = (name) => require(paths.file(`shared/src/${name}.ts`));
const memory = shared('agents-knowledge-memory');
const skills = shared('agents-knowledge-skills');
const ask = shared('agents-ask-model');
const learn = shared('agents-learn-words');
const pack = shared('agents-learn-package');
const { AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX } = shared('agent-knowledge');
const { AGENT_INSTRUCTIONS_MAX } = shared('agent-profile');

const entry = (id, more = {}) => ({ id, state: 'active', projectId: null, repository: null, pinned: false, createdAt: `2026-01-0${id}`, updatedAt: `2026-02-0${id}`, ...more });
const ids = (list) => list.map((one) => one.id);

test('the memory shows proposals as they came and what is in use pinned first, then the latest changed', () => {
  const entries = [entry(1), entry(2, { pinned: true }), entry(3), entry(5, { state: 'proposed' }), entry(4, { state: 'proposed' }), entry(6, { state: 'rejected' })];
  const shown = memory.memoryShown(entries, memory.ALL);
  assert.deepEqual(ids(shown.proposals), [4, 5]);
  assert.deepEqual(ids(shown.inUse), [2, 3, 1]);
});

test('a filter keeps everywhere, one project or one repository', () => {
  const entries = [entry(1), entry(2, { projectId: 'p1' }), entry(3, { repository: 'r1' }), entry(4, { projectId: 'p2' })];
  const inUse = (filter) => ids(memory.memoryShown(entries, filter).inUse);
  assert.deepEqual(inUse(memory.EVERYWHERE), [1]);
  assert.deepEqual(inUse('p1'), [2]);
  assert.deepEqual(inUse(`${memory.REPOSITORY}r1`), [3]);
  assert.deepEqual(memory.memoryProjects([...entries, entry(5, { projectId: 'p1' })]), ['p1', 'p2']);
  assert.deepEqual(memory.memoryRepositories([...entries, entry(6, { repository: 'r1' })]), ['r1']);
});

test('how full the memory is stays between 0 and 100', () => {
  assert.equal(memory.usedPercent(50, 200), 25);
  assert.equal(memory.usedPercent(500, 200), 100);
  assert.equal(memory.usedPercent(5, 0), 0);
});

test('a new entry takes the scope the list shows', () => {
  const scope = (filter) => {
    const { projectId, repository } = memory.newFields(filter);
    return [projectId, repository];
  };
  assert.deepEqual(scope(memory.ALL), [null, null]);
  assert.deepEqual(scope(memory.EVERYWHERE), [null, null]);
  assert.deepEqual(scope('p1'), ['p1', null]);
  assert.deepEqual(scope(`${memory.REPOSITORY}r1`), [null, 'r1']);
  assert.ok(memory.MEMORY_KINDS.includes(memory.newFields('p1').kind));
});

test('editing an entry keeps what it cites and leaves the notes of its evidence out', () => {
  const { isEvidenceNote } = shared('agent-knowledge');
  const note = ['note: checked', 'Note: checked', 'stale: gone', '# note'].find((one) => isEvidenceNote(one));
  const fields = memory.fieldsOfEntry({ id: 'm1', text: 'T', kind: 'lesson', projectId: 'p', repository: null, pinned: true, evidence: ['src/a.ts', ...(note ? [note] : [])], state: 'active' });
  assert.deepEqual(fields, { text: 'T', kind: 'lesson', projectId: 'p', repository: null, pinned: true, evidence: ['src/a.ts'] });
  assert.deepEqual(memory.citedOf(' src/a.ts, parse ,, '), ['src/a.ts', 'parse']);
});

test('a scope is named, and two repositories of one name are told apart by their key', () => {
  assert.equal(memory.scopeLabel(null, ''), 'Everywhere');
  assert.equal(memory.scopeLabel('p1', 'Fernwood Shop'), 'Fernwood Shop');
  assert.equal(memory.scopeLabel('p1', ''), 'A project that is gone');
  assert.equal(memory.repositoryLabel('host/team/shop'), 'Repository shop');
  assert.equal(memory.repositoryLabel('host/team/shop', ['host/team/shop', 'host/team/api']), 'Repository shop');
  assert.equal(memory.repositoryLabel('host/team/shop', ['host/other/shop']), 'Repository shop (host/team/shop)');
  assert.equal(memory.repositoryLabel('/'), 'Repository /');
  assert.equal(memory.memoryStaleText(''), 'No longer valid: not given to sessions as a fact');
  assert.equal(memory.memoryStaleText('the file is gone'), 'No longer valid, the file is gone: not given to sessions as a fact');
});

test('a skill says how much it was used and where it came from, and its text carries name and description', () => {
  assert.equal(skills.usedText(0), 'never');
  assert.equal(skills.usedText(1), '1 time');
  assert.equal(skills.usedText(4), '4 times');
  assert.equal(skills.sourceText('session'), 'proposed by a session');
  assert.equal(skills.sourceText('your home'), 'from your home');
  assert.equal(skills.skillText({ name: 'a', description: 'b', body: 'c' }), '---\nname: a\ndescription: b\n---\n\nc');
  assert.equal(skills.isNewSkill({ proposal: {}, body: '' }), true);
  assert.equal(skills.isNewSkill({ proposal: {}, body: 'x' }), false);
  assert.equal(skills.isNewSkill({ body: '' }), false);
  assert.equal(skills.deleteSkillTitle('a'), 'Delete the skill "a"?');
});

test('the files of a skill are counted and each says its size', () => {
  assert.equal(skills.filesTitle(1), '1 more file');
  assert.equal(skills.filesTitle(3), '3 more files');
  assert.equal(skills.fileSize(999), '999 characters');
  assert.equal(skills.fileSize(1000), '1k characters');
  assert.equal(skills.fileSize(12_600), '13k characters');
  const files = [{ path: 'a.md', size: 3 }];
  assert.equal(skills.foundFilesText({}), '', 'an older computer says nothing of the files');
  assert.equal(skills.foundFilesText({ files, leftOut: [] }), 'with 1 more file');
  assert.equal(skills.foundFilesText({ files, leftOut: ['logo.png', 'b', 'c', 'd', 'e'] }), 'with 1 more file · left out: logo.png, b, c and 2 more');
  const change = { name: 'n', description: 'd', body: 'b', sourceSessionId: null, at: '' };
  assert.deepEqual(skills.filesTakenAway({ files, proposal: null }), []);
  assert.deepEqual(skills.filesTakenAway({ files, proposal: change }), [], 'a change of the text leaves the files');
  assert.deepEqual(skills.filesTakenAway({ files, proposal: { ...change, files: [{ path: 'b.md', size: 1 }] } }), ['a.md']);
  assert.deepEqual(skills.filesTakenAway({ proposal: { ...change, files } }), []);
});

test('a skill being written says the first thing that is wrong', () => {
  const good = { name: 'safe-migration', description: 'When a table changes.', body: 'Steps.' };
  const problem = (more, taken = []) => skills.skillProblem({ ...good, ...more }, taken);
  assert.equal(problem({}), '');
  assert.equal(problem({ name: '' }), 'Give it a name.');
  assert.match(problem({ name: 'Not Kebab' }), /kebab-case/);
  assert.match(problem({}, ['safe-migration']), /already/);
  assert.match(problem({ description: '  ' }), /when to use it/);
  assert.equal(problem({ description: 'x'.repeat(AGENT_SKILL_DESCRIPTION_MAX + 1) }), 'The description is too long.');
  assert.equal(problem({ body: ' ' }), 'Write what the skill does.');
  assert.equal(problem({ body: 'x'.repeat(AGENT_SKILL_BODY_MAX + 1) }), 'The text is too long.');
});

test('the prompt of an action becomes a question that points at the quoted selection, or keeps the place for it', () => {
  const prompt = 'Look at {{selection}} of {{project}} on {{branch}}';
  assert.equal(ask.actionQuestion(prompt, 'Fernwood Shop', 'main', true), 'Look at the quoted text of Fernwood Shop on main');
  assert.equal(ask.actionQuestion(prompt, '', '', false), 'Look at {{selection}} of this project on the current branch');
});

test('an action prompt is filled in one pass, and a place with no value is left empty', () => {
  const { fillAgentPrompt } = shared('agent-knowledge');
  assert.equal(fillAgentPrompt('{{selection}} of {{project}} on {{branch}}', { selection: '{{branch}}', project: 'Fernwood Shop' }), '{{branch}} of Fernwood Shop on ');
});

test('Ask says where the text goes and what was masked', () => {
  assert.equal(ask.destinationNote('Anthropic', null), 'The text goes to Anthropic.');
  assert.equal(ask.destinationNote('Anthropic', 'Anthropic'), 'The text goes to Anthropic, which this session already uses.');
  assert.equal(ask.destinationNote('OpenAI', 'Anthropic'), 'The text goes to OpenAI: this session uses Anthropic.');
  assert.match(ask.maskedNote(0), /^No secret was found/);
  assert.equal(ask.maskedNote(1), '1 secret was masked.');
  assert.equal(ask.maskedNote(3), '3 secrets were masked.');
});

test('a session asked a question is named by its first line, cut at 60 characters', () => {
  assert.equal(ask.askSessionName('Question:  Why here? \nmore'), 'Why here?');
  assert.equal(ask.askSessionName(undefined), '');
  const long = ask.askSessionName(`${'word '.repeat(20)}`);
  assert.equal(long.length <= 60, true);
  assert.ok(long.endsWith('…'));
  assert.equal(ask.askSessionName('x'.repeat(60)), 'x'.repeat(60));
});

test('the words of Learn count in full and say what was masked', () => {
  const sent = (masked) => learn.sentSizeText({ characters: 12000, tokens: 3000, masked });
  assert.match(sent(0), /^12,000 characters, about 3,000 tokens\. One question/);
  assert.match(sent(1), /tokens\. 1 secret masked\. One question/);
  assert.match(sent(1200), / 1,200 secrets masked\./);
  assert.equal(learn.askedWithText({ account: 'your login', provider: 'OpenAI' }), 'With your login. The text goes to OpenAI.');
  assert.match(learn.lessonsText('Checkout'), /^The phase “Checkout”/);
  assert.match(learn.proposalsText(2), /wait for your yes/);
  assert.equal(learn.proposalsText(0), 'Nothing new to keep was found.');
  assert.match(learn.skippedText(2), /^2 left out/);
  assert.equal(learn.tidyEndText(3), 'No change is left to look at.');
  assert.equal(learn.tidyEndText(0), 'Nothing to tidy was found.');
  assert.equal(learn.changeText(0, 2, { type: 'merge', reason: 'Same fact.' }), 'Change 1 of 2: merge. Same fact.');
  assert.equal(learn.changeText(1, 2, { type: 'remove', reason: 'Old.' }), 'Change 2 of 2: remove. Old.');
});

test('the words of export and import name the agent, the files and what it runs on', () => {
  assert.equal(pack.SUBAGENT_MOST_BYTES, AGENT_INSTRUCTIONS_MAX * 4 + 8000);
  assert.equal(pack.exportTitle('Reviewer'), 'Export "Reviewer"');
  assert.equal(pack.exportedText('reviewer-agent'), 'Exported to reviewer-agent');
  assert.deepEqual(pack.removedLines([{ file: 'agent.md', what: 'a secret', count: 2 }]), ['agent.md: a secret (2)']);
  assert.equal(pack.importedRunsWith('Codex', { model: '', effort: '' }), 'Codex · default model');
  assert.equal(pack.importedRunsWith('Claude Code', { model: 'opus', effort: 'high' }), 'Claude Code · opus · high');
});
