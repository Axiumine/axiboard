// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent of a scheduled task: what the list says, what the editor offers and what is saved.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCHEDULE_AGENT_HELP, SCHEDULE_AGENT_NOTES } from '@axiboard/shared/agents-actions-text';
import type { Schedule } from '@axiboard/shared/remote/dto';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { agentCli, agentField, agentText, agentToSave } from '../../../src/views/schedules/agent';
import type { EditorData } from '../../../src/views/schedules/editor-data';
import { VIEWS } from '../../../src/views/schedules/index';
import { createFakeLink } from '../../support/fake-link';
import { answer, notice, viewOf } from '../screen';
import { PROJECT, TREE } from '../fixtures';
import { SCHEDULE } from '../schedules/fixtures';
import { at } from '../support/pick';
import { renderView } from '../support/screens';
import { action, row } from './fixtures';

const agents = [row(), row({ id: 'a2', name: 'Coder', cli: 'codex' }), row({ id: 'a3', name: 'Waiting', approved: false }), row({ id: 'a4', name: 'Old', status: 'archived' })];
const PLAIN = { project: PROJECT, cwd: undefined, harnesses: [], first: {}, conditionsOff: false, templates: true };
const data = (existing?: Partial<Schedule>, list = agents): EditorData => ({ ...PLAIN, agents: list, existing: existing ? { ...SCHEDULE, ...existing } : undefined });

test('a task says which agent runs it, that it was removed, or that there is a note on it', () => {
  assert.equal(agentText(SCHEDULE), null);
  assert.equal(agentText({ ...SCHEDULE, agentProfileId: 'a1', agentName: 'Reviewer' }), 'agent Reviewer');
  assert.equal(agentText({ ...SCHEDULE, agentProfileId: 'a1', agentName: 'Reviewer', agentNote: 'wider' }), 'agent Reviewer (see its note)');
  assert.equal(agentText({ ...SCHEDULE, agentProfileId: 'a1', agentName: null }), 'its agent was removed');
});

test('the field is there when there is an agent to pick or the task has one, else the agent is left as it is', () => {
  const none = data(undefined, []);
  assert.deepEqual(agentField(none, {}), []);
  assert.equal(agentToSave(none, {}), undefined);
  assert.equal(agentToSave({ ...PLAIN, existing: undefined }, {}), undefined);
  const gone = data({ agentProfileId: 'zz', agentName: null }, []);
  const [field] = agentField(gone, {});
  assert.deepEqual(field?.kind === 'choice' && field.choices.map((one) => one.title), ['No agent', 'Deleted agent']);
  assert.equal(agentToSave(gone, {}), 'zz');
  const named = agentField(data({ agentProfileId: 'zz', agentName: 'Former' }, []), {});
  assert.deepEqual(named[0]?.kind === 'choice' && named[0].choices.at(-1), { id: 'zz', title: 'Former' });
  assert.equal(agentToSave(data(), {}), null);
  assert.equal(agentToSave(data({ agentProfileId: 'a1' }), { agent: '' }), null);
});

test('the note of the computer shows while the noted agent is the one picked, and its CLI is the one used', () => {
  const noted = data({ agentProfileId: 'a1', agentNote: 'session' });
  // Whole, in the desktop's words: a session's task runs with the folder's permissions, or with stricter ones of the agent.
  assert.equal(agentField(noted, {})[0]?.help, SCHEDULE_AGENT_NOTES['session']);
  assert.match(agentField(noted, {})[0]?.help ?? '', /or with the agent’s where they are stricter/);
  assert.equal(agentField(noted, { agent: 'a2' })[0]?.help, SCHEDULE_AGENT_HELP);
  assert.equal(agentField(data({ agentProfileId: 'a1', agentNote: 'wider' }), {})[0]?.help, SCHEDULE_AGENT_NOTES['wider']);
  assert.equal(agentCli(data(), { agent: 'a2' }), 'codex');
  assert.equal(agentCli(noted, {}), 'claude');
  assert.equal(agentCli(data(undefined, []), {}), null);
});

const edit = viewOf(VIEWS, 'schedules.edit-project');

function fake(schedules: readonly unknown[], computer: Record<string, unknown> = {}, more: Record<string, unknown> = {}, missing: readonly 'get-agents'[] = []) {
  return createFakeLink(
    {
      'get-project-tree': TREE,
      'list-schedules': schedules,
      'get-harnesses': [{ id: 'claude', label: 'Claude', enabled: true }],
      'get-schedule-context': { target: { projectPath: PROJECT.root }, runtime: 'claude' },
      'get-effective-settings': {},
      'get-claude-accounts': { accounts: [] },
      'update-schedule': null,
      'create-schedule': null,
      ...more,
    },
    { missing, computer: { 'get-agent-profiles': agents, ...computer } },
  );
}

async function editor(link: ReturnType<typeof fake>, id?: string) {
  return renderView(edit, { projectId: 'p1', ...(id ? { focusOn: { id } } : {}) }, link, { width: 120, height: 80 });
}

test('a task is offered the agents that may start and its own, and a new one is saved through the computer with the agent', async () => {
  const link = fake([]);
  const screen = await editor(link);
  await screen.press('ctrl+p');
  await answer(screen, 'triage');
  for (let step = 0; step < 20 && !(await screen.frame()).includes('› Agent'); step += 1) await screen.press('tab');
  await screen.press('right');
  assert.match(await screen.frame(), /‹ Reviewer ›/);
  await screen.press('right');
  assert.match(await screen.frame(), /‹ Coder ›/);
  await screen.press('right');
  assert.match(await screen.frame(), /‹ No agent ›/);
  await screen.press('right', 'right', 'ctrl+s');
  const spec = fieldsOf(at(link.callsOf('create-schedule'), 0)[0]);
  assert.equal(spec['agentProfileId'], 'a2');
  assert.equal(spec['projectId'], 'p1');
});

test('saving a task with an agent keeps it, and one that is archived stays on the list of its own task', async () => {
  const link = fake([{ ...SCHEDULE, agentProfileId: 'a4', agentName: 'Old' }]);
  const screen = await editor(link, 's1');
  assert.match(await screen.frame(), /‹ Old ›/);
  await screen.press('ctrl+s');
  const [id, patch] = at(link.callsOf('update-schedule'), 0);
  assert.equal(id, 's1');
  assert.equal(fieldsOf(patch)['agentProfileId'], 'a4');
});

test('a refusal of the computer to save the agent is said', async () => {
  const link = fake([{ ...SCHEDULE, agentProfileId: 'a1', agentName: 'Reviewer' }], {}, { 'update-schedule': { error: 'That agent is not approved' } });
  const screen = await editor(link, 's1');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'That agent is not approved');
  assert.equal(screen.place().viewId, 'schedules.edit-project');
});

test('on an engine without agents the task is saved as a phone does, with no agent in it', async () => {
  const link = fake([SCHEDULE], {}, {}, ['get-agents']);
  const screen = await editor(link, 's1');
  assert.ok(!(await screen.frame()).includes('Agent'));
  await screen.press('ctrl+s');
  assert.ok(!('agentProfileId' in fieldsOf(at(link.callsOf('update-schedule'), 0)[1])));
  assert.equal(link.callsOf('get-agent-profiles').length, 0);
});

const actions = [action({ prompt: 'Triage {{project}} on {{branch}}' }), action({ id: 'x2', name: 'On a text', prompt: '{{selection}}' })];

test('a task opened for an agent starts with it and its name, and ctrl+o writes the prompt of one of its actions', async () => {
  const link = fake([], { 'get-agent-actions': actions });
  const screen = await renderView(edit, { projectId: 'p1', focusOn: { agent: 'a1', name: 'Reviewer' } }, link, { width: 120, height: 80 });
  assert.match(await screen.frame(), /‹ Reviewer ›/);
  await screen.press('ctrl+o');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.deepEqual(asked?.kind === 'pick' && asked.choices.map((one) => one.title), ['Check it']);
  await answer(screen, null);
  await screen.press('ctrl+o');
  await answer(screen, 'x1');
  await screen.press('ctrl+s');
  const spec = fieldsOf(at(link.callsOf('create-schedule'), 0)[0]);
  assert.equal(spec['prompt'], `Triage ${PROJECT.name} on the current branch`);
  assert.equal(spec['name'], 'Reviewer');
  assert.equal(spec['agentProfileId'], 'a1');
});

test('an action of a task in a folder names the folder, and a task with no agent has no actions', async () => {
  const link = fake([], { 'get-agent-actions': actions });
  const screen = await renderView(viewOf(VIEWS, 'schedules.edit'), { focusOn: { cwd: '/work/loose', agent: 'a1', name: 'Reviewer' } }, link, { width: 120, height: 80 });
  await screen.press('ctrl+o');
  await answer(screen, 'x1');
  assert.ok((await screen.frame()).includes(`Triage ${shortProjectPath('/work/loose')} on the current branch`));
  const bare = await editor(fake([], { 'get-agent-actions': actions }));
  assert.ok(!bare.hints().some((hint) => hint.keys === 'ctrl+o'));
});
