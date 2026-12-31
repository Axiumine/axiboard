// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Skills tab: what a session proposes is shown with its diff and warnings and used only on a yes; writing, importing,
// turning on and off and deleting; nothing typed is dropped without asking.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { MockInstance } from 'vitest';

vi.mock('../../editor/MergeView', () => ({
  MergeView: (props: { original: string; modified: string }) => (
    <div>
      <pre data-testid="before">{props.original}</pre>
      <pre data-testid="after">{props.modified}</pre>
    </div>
  ),
}));

import { agent, fakeApi, project, type FakeApi } from '../../../../testing/agent-page-kit';
import { must } from '../../../../testing/must';
import { AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX, type AgentSkill } from '../../../../shared/src/agent-knowledge';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { app, sessionMap } from '../../app/shell/state';
import { setLearnDialogOpener } from './learn-dialog';
import { skillProblem, sourceText, usedText } from '../../../../shared/src/agents-knowledge-skills';
import { SkillsTab } from './SkillsTab';

let page: FakeApi;
let alert: MockInstance;
let confirm: MockInstance;
const learn = vi.fn();

const skill = (over: Partial<AgentSkill> = {}): AgentSkill => ({
  id: 'k1',
  profileId: 'a1',
  name: 'safe-migration',
  description: 'Before a migration',
  body: '1. Back up',
  files: [],
  filesHash: '',
  on: true,
  approvedHash: 'h',
  proposal: null,
  used: 0,
  lastUsedAt: null,
  source: '',
  warnings: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});

beforeEach(() => {
  page = fakeApi();
  alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop')] };
  setLearnDialogOpener(learn);
  learn.mockClear();
});

afterEach(() => {
  sessionMap().clear();
  vi.restoreAllMocks();
});

const flush = (): Promise<void> => act(async () => {});
const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
};
const button = (name: string | RegExp, scope: HTMLElement = document.body): HTMLElement => within(scope).getByRole('button', { name });
const row = (id: string): HTMLElement => must(document.querySelector<HTMLElement>(`[data-skill-id="${id}"]`));
const type = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const field = (label: string): HTMLInputElement => screen.getByLabelText<HTMLInputElement>(label);

async function show(skills: AgentSkill[], profile: AgentProfile = agent()): Promise<void> {
  must(page.api.getAgentSkills).mockResolvedValue(skills);
  render(<SkillsTab profile={profile} row={undefined} reload={() => {}} />);
  await flush();
}

test('why a draft cannot be saved', () => {
  const good = { name: 'a-b', description: 'when', body: 'how' };
  expect(skillProblem(good, [])).toBe('');
  expect(skillProblem({ ...good, name: '' }, [])).toBe('Give it a name.');
  expect(skillProblem({ ...good, name: '../x' }, [])).toContain('kebab-case');
  expect(skillProblem(good, ['a-b'])).toContain('already');
  expect(skillProblem({ ...good, description: '  ' }, [])).toContain('when to use it');
  expect(skillProblem({ ...good, description: 'x'.repeat(AGENT_SKILL_DESCRIPTION_MAX + 1) }, [])).toBe('The description is too long.');
  expect(skillProblem({ ...good, body: ' ' }, [])).toBe('Write what the skill does.');
  expect(skillProblem({ ...good, body: 'x'.repeat(AGENT_SKILL_BODY_MAX + 1) }, [])).toBe('The text is too long.');
  expect([usedText(0), usedText(1), usedText(3)]).toEqual(['never', '1 time', '3 times']);
  expect([sourceText('session'), sourceText('~/.claude/skills')]).toEqual(['proposed by a session', 'from ~/.claude/skills']);
});

test('a row says what was found, what no longer works, how often it was used and the command', async () => {
  await show([skill({ warnings: ['It downloads and runs a script'], invalid: ['file not found: a.sh', 'command keeps failing'], used: 2, lastUsedAt: '2026-01-02T00:00:00.000Z', source: 'session' }), skill({ id: 'k2', name: 'other', invalid: ['gone'] })]);
  expect(row('k1')).toHaveTextContent('It downloads and runs a script');
  expect(row('k1')).toHaveTextContent('2 steps no longer valid: file not found: a.sh');
  expect(row('k1')).toHaveTextContent('2 times');
  expect(within(row('k1')).getByTitle(/^Last used /)).toBeInTheDocument();
  expect(row('k1')).toHaveTextContent('proposed by a session');
  expect(row('k1')).toHaveTextContent('/reviewer:safe-migration');
  expect(row('k2')).toHaveTextContent('1 step no longer valid: gone');
  expect(within(row('k2')).getByTitle('Times its sessions used it')).toHaveTextContent('never');
});

test('only Claude Code has a slash command for a skill', async () => {
  await show([skill()], agent({ cli: 'codex' }));
  expect(row('k1')).not.toHaveTextContent('/reviewer:');
});

test('a skill is turned off, and deleted only after a yes', async () => {
  await show([skill()]);
  must(page.api.setAgentSkillOn).mockResolvedValue({ ok: true });
  await press(screen.getByRole('checkbox', { name: 'Use safe-migration' }));
  expect(page.api.setAgentSkillOn).toHaveBeenCalledWith('k1', false);
  confirm.mockReturnValueOnce(false);
  await press(button('Delete safe-migration'));
  expect(page.api.removeAgentSkill).not.toHaveBeenCalled();
  must(page.api.removeAgentSkill).mockResolvedValue({ ok: true });
  await press(button('Delete safe-migration'));
  expect(page.api.removeAgentSkill).toHaveBeenCalledWith('k1');
});

test('a proposed change shows its diff, who proposed it, the passage and the warnings, and decides on the text seen', async () => {
  sessionMap().set('s1', { sessionId: 's1', name: 'Fix the schema' });
  const proposal = { name: 'safe-migration', description: 'Before any migration', body: '1. Back up\n2. Dry run', sourceSessionId: 's1', at: '2026-01-02T00:00:00.000Z', quote: 'always dry run' };
  await show([skill({ proposal, warnings: ['Encoded block'] })]);
  const card = must(document.querySelector<HTMLElement>('[data-skill-proposal="k1"]'));
  expect(card).toHaveTextContent('A change to safe-migration');
  expect(card).toHaveTextContent('proposed by “Fix the schema”');
  expect(card).toHaveTextContent('From: “always dry run”');
  expect(card).toHaveTextContent('Encoded block');
  expect(within(card).getByTestId('before')).toHaveTextContent('description: Before a migration');
  expect(within(card).getByTestId('after')).toHaveTextContent('2. Dry run');
  expect(page.api.decideAgentSkill).not.toHaveBeenCalled();
  must(page.api.decideAgentSkill).mockResolvedValue({ ok: true });
  await press(button('Accept', card));
  expect(page.api.decideAgentSkill).toHaveBeenCalledWith('k1', true, proposal);
  await press(button('Discard', card));
  expect(page.api.decideAgentSkill).toHaveBeenLastCalledWith('k1', false, proposal);
});

test('a new proposed skill is not in the list until accepted, and says where it was copied from', async () => {
  const proposal = { name: 'deploy', description: 'Deploys', body: 'steps', sourceSessionId: null, at: '' };
  await show([skill({ id: 'k9', name: 'deploy', body: '', proposal, source: '~/skills/deploy' })]);
  const card = must(document.querySelector<HTMLElement>('[data-skill-proposal="k9"]'));
  expect(card).toHaveTextContent('A new skill: deploy');
  expect(card).toHaveTextContent('copied from ~/skills/deploy');
  expect(card).not.toHaveTextContent('From: “');
  expect(within(card).getByTestId('before').textContent).toBe('');
  expect(document.querySelector('[data-skill-id="k9"]')).toBeNull();
  expect(screen.getByText(/No skill yet/)).toBeInTheDocument();
});

test('a new skill is saved by Cmd+S once, and a refusal keeps the fields', async () => {
  await show([skill()]);
  await press(button('New skill'));
  const form = screen.getByRole('group', { name: 'New skill' });
  expect(within(form).getByRole('status').textContent).toBe('');
  fireEvent.keyDown(form, { key: 's', metaKey: true });
  expect(page.api.saveAgentSkill).not.toHaveBeenCalled();
  type('Name', 'safe-migration');
  expect(within(form).getByRole('status')).toHaveTextContent('already');
  type('Name', 'release');
  type('Description', 'To release');
  type('Skill text', 'Tag it');
  fireEvent.keyDown(form, { key: 'x', metaKey: true });
  fireEvent.keyDown(form, { key: 's' });
  expect(page.api.saveAgentSkill).not.toHaveBeenCalled();
  let answer: (value: unknown) => void = () => {};
  must(page.api.saveAgentSkill).mockReturnValue(new Promise((resolve) => (answer = resolve)));
  fireEvent.keyDown(form, { key: 's', ctrlKey: true });
  fireEvent.keyDown(form, { key: 'Enter', ctrlKey: true });
  expect(page.api.saveAgentSkill).toHaveBeenCalledTimes(1);
  await act(() => {
    answer({ error: 'Refused' });
    return Promise.resolve();
  });
  expect(alert).toHaveBeenCalledWith('Refused');
  expect(field('Name').value).toBe('release');
  must(page.api.saveAgentSkill).mockResolvedValue({ id: 'k2' });
  await press(button('Save', form));
  expect(page.api.saveAgentSkill).toHaveBeenLastCalledWith('a1', { name: 'release', description: 'To release', body: 'Tag it' });
  expect(screen.queryByRole('group', { name: 'New skill' })).toBeNull();
});

test('editing keeps the id, lets the skill keep its own name, and Escape asks only when it was changed', async () => {
  await show([skill()]);
  await press(button('Edit safe-migration'));
  let form = screen.getByRole('group', { name: 'Edit skill' });
  expect(button('Save', form)).toBeEnabled();
  fireEvent.keyDown(form, { key: 'Escape' });
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.queryByRole('group', { name: 'Edit skill' })).toBeNull();
  await press(button('Edit safe-migration'));
  form = screen.getByRole('group', { name: 'Edit skill' });
  type('Skill text', 'changed');
  confirm.mockReturnValueOnce(false);
  await press(button('Cancel', form));
  expect(field('Skill text').value).toBe('changed');
  confirm.mockReturnValueOnce(false);
  await press(button('Import…'));
  expect(screen.queryByRole('region', { name: 'Import skills' })).toBeNull();
  await press(button('New skill'));
  expect(screen.getByRole('group', { name: 'New skill' })).toBeInTheDocument();
});

test('Import lists what was found with its warnings and copies only what is still listed and ticked', async () => {
  must(page.api.getImportableSkills).mockImplementation((projectId) =>
    Promise.resolve(
      projectId
        ? [{ path: '/b', name: 'beta', description: 'B', source: 'Fernwood Shop', warnings: [] }]
        : [
            { path: '/a', name: 'alpha', description: 'A', source: 'yours', warnings: ['Invisible characters'] },
            { path: '/b', name: 'beta', description: 'B', source: 'yours', warnings: [], files: [{ path: 'notes.md', size: 3 }], leftOut: ['logo.png'] },
          ],
    ),
  );
  await show([]);
  await press(button('Import…'));
  const panel = screen.getByRole('region', { name: 'Import skills' });
  expect(panel).toHaveTextContent('Invisible characters');
  expect(panel).toHaveTextContent('with 1 more file · left out: logo.png');
  const [alpha, beta] = within(panel).getAllByRole('checkbox');
  await press(must(alpha));
  await press(must(beta));
  await press(must(beta));
  await press(must(beta));
  expect(button('Import 2', panel)).toBeEnabled();
  await act(() => {
    type('Look in the project', 'p1');
    return Promise.resolve();
  });
  expect(page.api.getImportableSkills).toHaveBeenLastCalledWith('p1');
  must(page.api.importAgentSkills).mockResolvedValueOnce({ error: 'Name taken' });
  await press(button('Import 1', panel));
  expect(page.api.importAgentSkills).toHaveBeenLastCalledWith('a1', ['/b']);
  expect(alert).toHaveBeenCalledWith('Name taken');
  expect(screen.getByRole('region', { name: 'Import skills' })).toBeInTheDocument();
  must(page.api.importAgentSkills).mockResolvedValue({ ok: true });
  must(page.api.getAgentSkills).mockClear();
  await press(button('Import 1', panel));
  expect(page.api.getAgentSkills).toHaveBeenCalled();
  expect(screen.queryByRole('region', { name: 'Import skills' })).toBeNull();
});

test('a skill’s yes and no, and Import, are off while their call is on its way', async () => {
  const proposal = { name: 'safe-migration', description: 'Before any migration', body: 'x', sourceSessionId: null, at: '2026-01-02T00:00:00.000Z', quote: '' };
  await show([skill({ proposal })]);
  must(page.api.decideAgentSkill).mockReturnValue(new Promise(() => {}));
  const card = must(document.querySelector<HTMLElement>('[data-skill-proposal="k1"]'));
  await press(button('Accept', card));
  expect(button('Accept', card)).toBeDisabled();
  expect(button('Discard', card)).toBeDisabled();
  expect(page.api.decideAgentSkill).toHaveBeenCalledOnce();
});

test('Import is off while the copy is on its way', async () => {
  must(page.api.getImportableSkills).mockResolvedValue([{ path: '/a', name: 'alpha', description: 'A', source: 'yours', warnings: [] }]);
  must(page.api.importAgentSkills).mockReturnValue(new Promise(() => {}));
  await show([]);
  await press(button(/^Import…/));
  const panel = screen.getByRole('region', { name: 'Import skills' });
  await press(within(panel).getByRole('checkbox'));
  await press(button('Import 1', panel));
  expect(button('Import 1', panel)).toBeDisabled();
  expect(page.api.importAgentSkills).toHaveBeenCalledOnce();
});

test('Import with nothing found says so, and Cancel closes it', async () => {
  must(page.api.getImportableSkills).mockResolvedValue([]);
  await show([]);
  await press(button('Import…'));
  expect(screen.getByText('No skill found.')).toBeInTheDocument();
  expect(button('Import', screen.getByRole('region', { name: 'Import skills' }))).toBeDisabled();
  await press(button('Cancel'));
  expect(screen.queryByRole('region', { name: 'Import skills' })).toBeNull();
});

test('From a session asks for a skill of this agent', async () => {
  await show([]);
  await press(button('From a session…'));
  expect(learn).toHaveBeenCalledWith({ mode: 'session', what: 'skill', profileId: 'a1' });
});

const openDetails = async (summary: HTMLElement): Promise<void> => {
  const details = must(summary.closest('details'));
  await act(() => {
    details.open = true;
    fireEvent(details, new Event('toggle'));
    return Promise.resolve();
  });
  await flush();
};

test('a file of a skill in use and one of a change that waits are asked for apart, only when opened', async () => {
  const proposal = { name: 'safe-migration', description: 'Before any migration', body: '2', files: [{ path: 'new.sh', size: 3 }], filesHash: 'f2', sourceSessionId: null, at: '' };
  await show([skill({ files: [{ path: 'old.sh', size: 3 }], filesHash: 'f1', proposal })]);
  expect(page.api.getAgentSkillFile).not.toHaveBeenCalled();
  must(page.api.getAgentSkillFile).mockImplementation((_id, _path, isWaiting) => Promise.resolve({ text: isWaiting ? 'waiting text' : 'used text' }));
  await openDetails(screen.getByText('old.sh'));
  await openDetails(screen.getByText('new.sh'));
  expect(page.api.getAgentSkillFile?.mock.calls).toEqual([
    ['k1', 'old.sh', false],
    ['k1', 'new.sh', true],
  ]);
  const card = must(document.querySelector<HTMLElement>('[data-skill-proposal="k1"]'));
  expect(card).toHaveTextContent('waiting text');
  expect(card).toHaveTextContent('It takes away: old.sh');
  must(page.api.decideAgentSkill).mockResolvedValue({ ok: true });
  await press(button('Accept', card));
  expect(page.api.decideAgentSkill).toHaveBeenCalledWith('k1', true, expect.objectContaining({ filesHash: 'f2' }));
});

test('when the change that waits gets other files, the text read of the one before is not shown for them', async () => {
  const proposal = (filesHash: string) => ({ name: 'safe-migration', description: 'd', body: 'b', files: [{ path: 'run.sh', size: 3 }], filesHash, sourceSessionId: null, at: '' });
  await show([skill({ proposal: proposal('f1') })]);
  must(page.api.getAgentSkillFile).mockResolvedValue({ text: 'first version' });
  await openDetails(screen.getByText('run.sh'));
  expect(screen.getByText('first version')).toBeInTheDocument();
  must(page.api.getAgentSkills).mockResolvedValue([skill({ proposal: proposal('f2') })]);
  await act(() => {
    page.emit('onAgentProfilesChanged', 'a1');
    return Promise.resolve();
  });
  await flush();
  expect(screen.queryByText('first version')).toBeNull();
});
