// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, labelled, later, press, shows, tap, type, valueOf } from '@/agents/testing/knowledge-actions';
import { againstComputer } from '@/agents/testing/screens-checks';
import { clearHandoffs, putHandoff } from '@/agents/handoff';
import { InvalidReferences } from '@/components/agents/knowledge/InvalidReferences';
import { SkillProposal } from '@/components/agents/knowledge/SkillProposal';
import { SkillsTab } from '@/components/agents/knowledge/SkillsTab';
import { queryClient } from '@/remote/query';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [{ id: 'p', name: 'Fernwood Shop' }] } }) }));

const skill = (id: string, over: object = {}) => ({ id, profileId: 'a1', name: id, description: `About ${id}`, body: 'Do it.', on: true, approvedHash: 'h', proposal: null, used: 0, lastUsedAt: null, source: '', warnings: [] as string[], createdAt: '', updatedAt: '', ...over });
const change = { name: 'safe-migration', description: 'New', body: 'New steps.', sourceSessionId: null, at: '' };

const WRITES = ['save-agent-skill', 'decide-agent-skill', 'set-agent-skill-on', 'remove-agent-skill', 'import-agent-skills'];
let skills: object[];
let said: ReturnType<typeof alerts>;

beforeEach(() => {
  newDesktop();
  clearHandoffs();
  mockPush.mockClear();
  skills = [skill('safe-migration', { used: 2, source: 'session' })];
  for (const method of ['get-agent-skills', 'get-importable-skills', ...WRITES]) desktop.methods.add(method);
  Object.assign(desktop.answers, { 'get-agent-skills': () => skills, 'get-projects': () => [] });
  for (const method of WRITES) desktop.answers[method] = () => ({ ok: true });
  said = alerts();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const profile = { id: 'a1', cli: 'claude', slug: 'reviewer' } as never;
const tab = <SkillsTab profile={profile} row={undefined} reload={() => {}} />;
const open = () => show(tab);
const readAgain = async () => {
  await act(() => queryClient.refetchQueries({ queryKey: ['agent'] }));
  await settle();
};

describe('the skills of an agent', () => {
  it('lists each with how often it was used and its command, and says when there is none', async () => {
    let screen = await open();
    expect(shows(screen, '2 times · proposed by a session')).toBe(true);
    expect(shows(screen, '/reviewer:safe-migration')).toBe(true);
    await unmountAll();
    skills = [];
    screen = await open();
    expect(shows(screen, 'No skill yet. New skill writes one; Import… copies one you have.')).toBe(true);
  });

  it('says what of a skill is no longer valid', async () => {
    skills = [skill('one', { invalid: ['a.sh is gone', 'b.sh is gone'], lastUsedAt: new Date().toISOString() })];
    const screen = await open();
    expect(textsOf(screen).join(' ')).toContain('2 steps no longer valid:');
    expect(shows(screen, 'b.sh is gone')).toBe(true);
  });

  it('turns one off, and deletes only on the yes', async () => {
    const screen = await open();
    await tap(screen, 'Use safe-migration');
    expect(asked('set-agent-skill-on')).toEqual([['safe-migration', false]]);
    await tap(screen, 'Delete safe-migration');
    await said.answer('Cancel');
    expect(asked('remove-agent-skill')).toEqual([]);
    await tap(screen, 'Delete safe-migration');
    await said.answer('Delete');
    expect(asked('remove-agent-skill')).toEqual([['safe-migration']]);
  });

  it('writes a new one only once it has a good name, a description and a text', async () => {
    const screen = await open();
    await tap(screen, 'New skill');
    await type(screen, 'Name', 'Bad Name');
    expect(textsOf(screen).join(' ')).toContain('The name is in kebab-case');
    expect(await press(screen, 'Save')).toBe(false);
    await type(screen, 'Name', 'safe-migration');
    expect(shows(screen, 'This agent has a skill with this name already.')).toBe(true);
    await type(screen, 'Name', 'ship-it');
    await type(screen, 'Description', 'When shipping');
    await type(screen, 'Skill text', 'Steps');
    await tap(screen, 'Save');
    expect(asked('save-agent-skill')).toEqual([['a1', { name: 'ship-it', description: 'When shipping', body: 'Steps' }]]);
    expect(shows(screen, 'sheet: New skill')).toBe(false);
  });

  it('keeps what was written when the save fails, and asks before it is lost', async () => {
    // The connection drops as it is saved.
    desktop.answers['save-agent-skill'] = () => {
      throw new Error('The computer could not write it.');
    };
    const screen = await open();
    await tap(screen, 'Edit safe-migration');
    await type(screen, 'Skill text', 'Better steps');
    await tap(screen, 'Save');
    expect(asked('save-agent-skill')[0][1]).toEqual({ id: 'safe-migration', name: 'safe-migration', description: 'About safe-migration', body: 'Better steps' });
    expect(shows(screen, 'The computer could not write it.')).toBe(true);
    await tap(screen, 'Close sheet');
    await said.answer('Cancel');
    expect(valueOf(screen, 'Skill text')).toBe('Better steps');
    await tap(screen, 'Close sheet');
    await said.answer('Discard');
    expect(shows(screen, 'sheet: Edit skill')).toBe(false);
  });

  it('a save answered late does not close the editor opened since', async () => {
    const answer = later();
    desktop.answers['save-agent-skill'] = () => answer.promise;
    const screen = await open();
    await tap(screen, 'Edit safe-migration');
    await type(screen, 'Skill text', 'first');
    await tap(screen, 'Save');
    await tap(screen, 'Close sheet');
    await said.answer('Discard');
    await tap(screen, 'New skill');
    await type(screen, 'Skill text', 'second');
    await answer.give({ ok: true });
    expect(valueOf(screen, 'Skill text')).toBe('second');
  });

  it('opens a draft a model proposed for this agent, and not one for another', async () => {
    putHandoff('skillDraft', { profileId: 'other', draft: { name: 'x', description: 'd', body: 'b' } });
    let screen = await open();
    expect(shows(screen, 'sheet: New skill')).toBe(false);
    await unmountAll();
    putHandoff('skillDraft', { profileId: 'a1', draft: { name: 'drafted', description: 'd', body: 'b' } });
    screen = await open();
    expect(valueOf(screen, 'Name')).toBe('drafted');
  });
});

describe('a change a session proposed to a skill', () => {
  const seen = { name: 'safe-migration', description: 'New', body: 'New steps.' };

  it('is accepted only from the review, with the texts that were read, though they changed since', async () => {
    skills = [skill('safe-migration', { proposal: { ...change, quote: 'always back up', sourceSessionId: 's1' } })];
    desktop.answers['decide-agent-skill'] = () => ({ error: 'The proposal changed. Look at it again.' });
    const screen = await open();
    expect(shows(screen, 'Accept')).toBe(false);
    await tap(screen, 'See the change');
    expect(shows(screen, 'From: “always back up”')).toBe(true);
    skills = [skill('safe-migration', { proposal: { ...change, body: 'Something else.' } })];
    await readAgain();
    await tap(screen, 'Accept');
    expect(asked('decide-agent-skill')).toEqual([['safe-migration', true, seen]]);
    expect(shows(screen, 'The proposal changed. Look at it again.')).toBe(true);
    expect(shows(screen, 'sheet: A change to safe-migration')).toBe(true);
  });

  it('closes the review once answered, and discards from the row or from the review', async () => {
    skills = [skill('safe-migration', { proposal: change, source: '/demo/skills' })];
    const screen = await open();
    expect(shows(screen, 'copied from /demo/skills')).toBe(true);
    await tap(screen, 'Discard');
    expect(asked('decide-agent-skill')).toEqual([['safe-migration', false, seen]]);
    await tap(screen, 'See the change');
    await tap(screen, 'Accept');
    expect(shows(screen, 'sheet: A change to safe-migration')).toBe(false);
    await tap(screen, 'See the change');
    // The sheet's own Discard is drawn after the row's.
    const sheetDiscard = screen.container.queryAll((node) => node.props.accessibilityLabel === 'Discard').at(-1)!;
    let fiber = sheetDiscard.unstable_fiber as unknown as { memoizedProps: { onPress?: () => void }; return: never };
    while (!fiber.memoizedProps.onPress) fiber = fiber.return;
    await act(async () => fiber.memoizedProps.onPress!());
    await settle();
    expect(asked('decide-agent-skill').at(-1)).toEqual(['safe-migration', false, seen]);
    expect(shows(screen, 'sheet: A change to safe-migration')).toBe(false);
  });

  it('names a new skill as one, with nothing to run yet in the list', async () => {
    skills = [skill('s9', { name: '', body: '', proposal: change })];
    const screen = await open();
    expect(shows(screen, 'A new skill: safe-migration')).toBe(true);
    expect(shows(screen, 'Skills (0)')).toBe(true);
    // It has no text yet to compare the new one with: every line of it is new.
    await tap(screen, 'See the change');
    expect(shows(screen, 'sheet: A new skill: safe-migration')).toBe(true);
    expect(textsOf(screen).join(' ')).toContain('New steps.');
  });

  it('says so when the two texts are too far apart to mark', async () => {
    const long = (word: string) => Array.from({ length: 1600 }, (_, i) => `${word} ${i}`).join('\n');
    skills = [skill('big', { body: long('old'), proposal: { ...change, body: long('new') } })];
    const screen = await open();
    await tap(screen, 'See the change');
    expect(shows(screen, 'Too many changes to mark: here is the new text, then the old one.')).toBe(true);
    expect(textsOf(screen).some((text) => text.includes('new 1599'))).toBe(true);
    expect(textsOf(screen).some((text) => text.includes('old 1599'))).toBe(true);
    // Comparing two long texts takes seconds on a busy computer.
  }, 30_000);
});

describe('what a skill shows of itself', () => {
  it('counts one step as one, and gives no command where the CLI has none', async () => {
    skills = [skill('one', { invalid: ['a.sh is gone'] })];
    const screen = await show(<SkillsTab profile={{ id: 'a1', cli: 'codex', slug: 'reviewer' } as never} row={undefined} reload={() => {}} />);
    expect(textsOf(screen).join(' ')).toContain('1 step no longer valid:');
    expect(textsOf(screen).join(' ')).not.toContain('/reviewer:');
  });

  it('shows the text once when a change leaves it as it is, as one of its files alone does', async () => {
    skills = [skill('safe-migration', { description: 'New', body: 'New steps.', proposal: change })];
    const screen = await open();
    await tap(screen, 'See the change');
    expect(textsOf(screen)).toContain('---\nname: safe-migration\ndescription: New\n---\n\nNew steps.');
    expect(textsOf(screen).join(' ')).not.toContain('Too many changes');
  });

  it('draws nothing for a skill with no change waiting', async () => {
    const screen = await show(<SkillProposal skill={skill('safe-migration') as never} />);
    expect(textsOf(screen)).toEqual([]);
  });
});

describe('the files a skill brings', () => {
  const files = [{ path: 'scripts/backup.sh', size: 1200 }];
  const hash = 'a'.repeat(64);
  const file = 'scripts/backup.sh · 1k characters';
  const proposal = { ...change, files, filesHash: 'b'.repeat(64) };
  beforeEach(() => {
    desktop.methods.add('get-agent-skill-file');
    desktop.answers['get-agent-skill-file'] = (params) => ({ text: params[2] ? 'cp -r new' : 'cp -r old' });
  });

  it('are listed with their size, and one is read only when it is opened', async () => {
    skills = [skill('safe-migration', { files, filesHash: hash })];
    const screen = await open();
    expect(shows(screen, file)).toBe(false);
    await tap(screen, '1 more file');
    expect(asked('get-agent-skill-file')).toEqual([]);
    await tap(screen, file);
    expect(asked('get-agent-skill-file')).toEqual([['safe-migration', 'scripts/backup.sh', false]]);
    expect(shows(screen, 'cp -r old')).toBe(true);
    expect(againstComputer().checked).toContain('get-agent-skill-file');
    expect(againstComputer().refused).toEqual([]);
  });

  it('of a change are read as the change has them, and its yes and its no carry their hash', async () => {
    skills = [skill('safe-migration', { proposal })];
    const screen = await open();
    await tap(screen, 'See the change');
    expect(textsOf(screen).join(' ')).not.toContain('It takes away:');
    await tap(screen, '1 more file');
    await tap(screen, file);
    expect(asked('get-agent-skill-file')).toEqual([['safe-migration', 'scripts/backup.sh', true]]);
    expect(shows(screen, 'cp -r new')).toBe(true);
    // The files change on the computer while the review is open: the yes is still over those that were listed.
    skills = [skill('safe-migration', { proposal: { ...proposal, filesHash: 'c'.repeat(64) } })];
    await readAgain();
    await tap(screen, 'Accept');
    const seen = { name: 'safe-migration', description: 'New', body: 'New steps.', filesHash: proposal.filesHash };
    expect(asked('decide-agent-skill')).toEqual([['safe-migration', true, seen]]);
    await tap(screen, 'Discard');
    expect(asked('decide-agent-skill').at(-1)).toEqual(['safe-migration', false, { ...seen, filesHash: 'c'.repeat(64) }]);
    expect(againstComputer().refused).toEqual([]);
  });

  it('that a change takes away are named before the yes', async () => {
    skills = [skill('safe-migration', { files: [...files, { path: 'old.md', size: 3 }], filesHash: hash, proposal })];
    const screen = await open();
    await tap(screen, 'See the change');
    expect(textsOf(screen).join(' ')).toMatch(/It takes away:\s+old\.md/);
  });

  it('say why one cannot be read', async () => {
    desktop.answers['get-agent-skill-file'] = () => ({ error: 'That file is gone.' });
    skills = [skill('safe-migration', { files, filesHash: hash })];
    const screen = await open();
    await tap(screen, '1 more file');
    await tap(screen, file);
    expect(shows(screen, 'That file is gone.')).toBe(true);
  });

  it('are not asked for while the computer is not connected', async () => {
    skills = [skill('safe-migration', { files, filesHash: hash })];
    const screen = await open();
    await tap(screen, '1 more file');
    desktop.state.status = { state: 'offline' };
    await tap(screen, file);
    expect(asked('get-agent-skill-file')).toEqual([]);
    expect(shows(screen, 'The computer is not connected.')).toBe(true);
    desktop.state.status = { state: 'online' };
  });

  it('are not there with an older computer, which is asked for none', async () => {
    desktop.methods.delete('get-agent-skill-file');
    skills = [skill('safe-migration', { proposal: change })];
    const screen = await open();
    expect(textsOf(screen).join(' ')).not.toContain('more file');
    await tap(screen, 'See the change');
    expect(textsOf(screen).join(' ')).not.toContain('more file');
    expect(asked('get-agent-skill-file')).toEqual([]);
  });
});

describe('importing skills', () => {
  const found = [
    { path: '/demo/skills/a', name: 'alpha', description: 'First', source: 'yours', warnings: ['runs a command'] },
    { path: '/demo/skills/b', name: 'beta', description: 'Second', source: 'yours', warnings: [], files: [{ path: 'notes.md', size: 3 }], leftOut: ['logo.png'] },
  ];
  const beta = 'beta, Second, yours, /demo/skills/b, with 1 more file · left out: logo.png';

  it('copies only the ones ticked, after what was noticed in each was heard', async () => {
    desktop.answers['get-importable-skills'] = (params) => (params[0] ? [found[1]] : found);
    const screen = await open();
    await tap(screen, 'Import…');
    expect(asked('get-importable-skills')).toEqual([[null]]);
    expect(await press(screen, 'Import')).toBe(false);
    const alpha = 'alpha, runs a command, First, yours, /demo/skills/a';
    expect(labelled(screen, alpha)).toHaveLength(1);
    await tap(screen, alpha);
    await tap(screen, beta);
    expect(shows(screen, 'Import 2')).toBe(true);
    // A skill the project's list no longer has is not sent.
    await tap(screen, 'Look in the project: Your own skills');
    await tap(screen, 'Yours and Fernwood Shop');
    expect(asked('get-importable-skills').at(-1)).toEqual(['p']);
    await tap(screen, 'Import 1');
    expect(asked('import-agent-skills')).toEqual([['a1', ['/demo/skills/b']]]);
    expect(shows(screen, 'sheet: Import skills')).toBe(false);
  });

  it('unticks, says when none is found, and stays open on a refusal', async () => {
    desktop.answers['get-importable-skills'] = () => [];
    let screen = await open();
    await tap(screen, 'Import…');
    expect(shows(screen, 'No skill found.')).toBe(true);
    await unmountAll();
    queryClient.clear();
    desktop.answers['get-importable-skills'] = () => found;
    desktop.answers['import-agent-skills'] = () => ({ error: 'Too many skills.' });
    screen = await open();
    await tap(screen, 'Import…');
    await tap(screen, beta);
    await tap(screen, beta);
    expect(await press(screen, 'Import')).toBe(false);
    await tap(screen, beta);
    await tap(screen, 'Import 1');
    expect(shows(screen, 'Too many skills.')).toBe(true);
    expect(shows(screen, 'sheet: Import skills')).toBe(true);
  });

  it('offers no drafts from a session with an older computer, and opens Learn with a newer one', async () => {
    let screen = await open();
    expect(shows(screen, 'From a session…')).toBe(false);
    await unmountAll();
    desktop.methods.add('prepare-agent-learn');
    screen = await open();
    await tap(screen, 'From a session…');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/agents/learn', params: { mode: 'skill', profileId: 'a1' } });
  });
});

describe('references that are no longer valid', () => {
  const view = <InvalidReferences projectId="p" />;

  it('asks nothing of an older computer, and shows nothing when there is none', async () => {
    let screen = await show(view);
    expect(asked('get-invalid-references')).toEqual([]);
    expect(textsOf(screen)).toEqual([]);
    await unmountAll();
    desktop.methods.add('get-invalid-references');
    desktop.answers['get-invalid-references'] = () => [];
    screen = await show(view);
    expect(asked('get-invalid-references')).toEqual([['p']]);
    expect(textsOf(screen)).toEqual([]);
  });

  it('lists each in full, and opens the agent of one that is from an agent', async () => {
    desktop.methods.add('get-invalid-references');
    desktop.answers['get-invalid-references'] = () => [
      { where: 'CLAUDE.md', profileId: null, tab: null, text: 'scripts/gone.sh' },
      { where: 'Memory of Reviewer', profileId: 'a1', tab: 'memory', text: 'src/old.ts' },
    ];
    const screen = await show(view);
    expect(shows(screen, '2 references no longer valid')).toBe(true);
    // On as many lines as it takes.
    expect(screen.container.queryAll((node) => node.type === 'Text' && node.props.numberOfLines !== undefined)).toHaveLength(0);
    expect(await press(screen, 'scripts/gone.sh')).toBe(false);
    await tap(screen, 'src/old.ts');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/agents/[id]', params: { id: 'a1', tab: 'memory' } });
  });
});
