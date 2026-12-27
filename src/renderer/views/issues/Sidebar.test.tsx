// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar of an issue's page: its sections and their gears, who took part, and locking, pinning and deleting.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ctxOf, flush, makeCtl, menuEntry, menuOf, menuText, setUpWorld, tearDownWorld, PATH } from '../../../../testing/issues-kit';
import type { HeadExtra, World } from '../../../../testing/issues-kit';
import { showContextMenu } from '../../ui/context-menu';
import type { MenuItem } from '../../ui/menu-model';
import { confirmDestructive } from '../../ui/form-dialog';
import { pickItems, pickMilestone } from './pickers';
import type { PickOptions } from './pickers';
import { Labels, MilestoneLine, People, Section, Sidebar } from './Sidebar';
import { must } from '../../../../testing/must';

vi.mock('../../ui/context-menu', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../ui/context-menu')>()), showContextMenu: vi.fn() }));
vi.mock('../../ui/form-dialog', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../ui/form-dialog')>()), confirmDestructive: vi.fn() }));
vi.mock('./pickers', () => ({ pickItems: vi.fn(), pickMilestone: vi.fn() }));

let world: World;
beforeEach(() => {
  world = setUpWorld();
  vi.mocked(confirmDestructive).mockResolvedValue(true);
});
afterEach(() => {
  tearDownWorld();
  vi.clearAllMocks();
});

const ann = { id: 'U1', name: 'Ann', login: 'ann', avatar: null };
const bob = { id: 'U2', name: 'Bob', login: 'bob', avatar: 'https://avatars.test/bob' };
const bug = { id: 'L1', name: 'bug', color: 'd73a4a' };
const v2 = { id: 'M1', number: 2, title: 'v2', state: 'OPEN' };

function draw(headExtra: HeadExtra = {}) {
  const { ctl } = makeCtl();
  const ctx = ctxOf(ctl, { head: headExtra });
  const view = render(<Sidebar ctx={ctx} />);
  const side = (name: string): HTMLElement => must(view.container.querySelector<HTMLElement>(`[data-side="${name}"]`));
  return { ...view, ctx, side };
}

const items = (): MenuItem[] => menuOf(vi.mocked(showContextMenu));
const entry = (label: string): MenuItem => menuEntry(vi.mocked(showContextMenu), label);
const pickCall = (index = 0): PickOptions => {
  const call = vi.mocked(pickItems).mock.calls.at(index);
  if (!call) throw new Error(`pickItems was not called ${index + 1} times`);
  return call[0];
};

describe('the pieces', () => {
  test('a Section has its title, its gear only when it can be edited, and its content', () => {
    const edit = vi.fn();
    const { container, rerender } = render(
      <Section title="Labels" onEdit={edit}>
        inside
      </Section>,
    );
    expect(container.querySelector('[data-side="labels"] .pr-side-body')?.textContent).toBe('inside');
    const gear = screen.getByRole('button', { name: 'Edit labels' });
    fireEvent.click(gear);
    expect(edit).toHaveBeenCalledWith(gear);
    rerender(
      <Section title="Labels" onEdit={null}>
        inside
      </Section>,
    );
    expect(screen.queryByRole('button', { name: 'Edit labels' })).toBeNull();
  });

  test('People, Labels and the milestone say what is empty', () => {
    const { container, rerender } = render(
      <>
        <People people={[]} />
        <Labels labels={[]} />
        <MilestoneLine milestone={null} />
      </>,
    );
    expect(container.textContent).toBe('No oneNone yetNo milestone');
    rerender(
      <>
        <People people={[ann]} />
        <Labels labels={[bug]} />
        <MilestoneLine milestone={v2} />
      </>,
    );
    expect(container.querySelector('.pr-side-person')?.textContent).toBe('Aann');
    expect(container.querySelector('.pr-label')?.textContent).toBe('bug');
    expect(container.querySelector('.iss-milestone')?.textContent).toBe('v2');
  });
});

describe('the sections', () => {
  test('hold what the issue has', () => {
    const { side } = draw({ assignees: [ann, bob], labels: [bug], milestone: v2 });
    expect([...side('assignees').querySelectorAll('.pr-side-person')].map((person) => person.textContent)).toEqual(['Aann', 'bob']);
    expect(side('labels').textContent).toContain('bug');
    expect(side('milestone').textContent).toContain('v2');
  });

  test('hold nothing for an issue with nothing', () => {
    const { side } = draw();
    expect(side('assignees').textContent).toContain('No one');
    expect(side('labels').textContent).toContain('None yet');
    expect(side('milestone').textContent).toContain('No milestone');
    expect(side('participants').textContent).toContain('No one yet');
  });

  test.each([
    ['label', { label: true, update: false }],
    ['update', { label: false, update: true }],
  ])('a gear for each of the three when the account may %s', (_name, can) => {
    const { container } = draw({ can });
    expect([...container.querySelectorAll('.pr-side-edit')].map((gear) => gear.getAttribute('aria-label'))).toEqual(['Edit assignees', 'Edit labels', 'Edit milestone']);
  });

  test('no gear when it may neither', () => {
    expect(draw({ can: { label: false, update: false } }).container.querySelector('.pr-side-edit')).toBeNull();
  });

  test('the participants, and how many are not shown', () => {
    const { side } = draw({ participants: { totalCount: 5, items: [ann, bob] } });
    expect(side('participants').querySelectorAll('.pr-avatar')).toHaveLength(2);
    expect(side('participants').textContent).toContain('5 in all');
  });

  test('no count when all of them are shown', () => {
    const { side } = draw({ participants: { totalCount: 2, items: [ann, bob] } });
    expect(side('participants').textContent).not.toContain('in all');
  });
});

describe('the gears', () => {
  test.each<[side: string, name: string, held: HeadExtra]>([
    ['assignees', 'Edit assignees', { assignees: [ann] }],
    ['labels', 'Edit labels', { labels: [bug] }],
  ])('the one of %s opens the picker with what is held', (side, name, held) => {
    const { ctx } = draw(held);
    const gear = screen.getByRole('button', { name });
    fireEvent.click(gear);
    const call = pickCall();
    expect(call.side).toBe(side);
    expect(call.anchor).toBe(gear);
    expect(call.where).toEqual({ ctl: ctx.ctl, path: PATH });
    expect(call.current).toEqual(Object.values(held)[0]);
  });

  test('what is chosen is saved, and only what changed', async () => {
    draw({ labels: [bug] });
    fireEvent.click(screen.getByRole('button', { name: 'Edit labels' }));
    pickCall().done([{ id: 'L2', name: 'ui' }]);
    await flush();
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'labels', issueId: 'I1', add: ['L2'], remove: ['L1'] });
  });

  test('choosing what is held saves nothing', async () => {
    draw({ assignees: [ann] });
    fireEvent.click(screen.getByRole('button', { name: 'Edit assignees' }));
    pickCall().done([ann]);
    await flush();
    expect(world.api.editIssue).not.toHaveBeenCalled();
  });

  test('the milestone gear asks for the milestones, and the one chosen is set; none clears it', async () => {
    const { ctx } = draw({ milestone: v2 });
    const gear = screen.getByRole('button', { name: 'Edit milestone' });
    fireEvent.click(gear);
    const milestoneCall = vi.mocked(pickMilestone).mock.calls.at(0);
    if (!milestoneCall) throw new Error('pickMilestone was not called');
    const [where, anchor, current, done] = milestoneCall;
    expect(where).toEqual({ ctl: ctx.ctl, path: PATH });
    expect(anchor).toBe(gear);
    expect(current).toBe(ctx.head.milestone);
    done({ id: 'M2', number: 3, title: 'v3' });
    await flush();
    expect(world.api.editIssue).toHaveBeenLastCalledWith('p1', PATH, { kind: 'milestone', issueId: 'I1', milestoneId: 'M2' });
    done(null);
    await flush();
    expect(world.api.editIssue).toHaveBeenLastCalledWith('p1', PATH, { kind: 'milestone', issueId: 'I1' });
  });
});

describe('the admin block', () => {
  const buttons = (container: HTMLElement): string[] => [...container.querySelectorAll('.iss-admin button')].map((button) => button.textContent);

  test('is not there for an account that may neither write nor delete', () => {
    expect(draw({ can: { write: false, delete: false } }).container.querySelector('.iss-admin')).toBeNull();
  });

  test('has lock and pin for those who may write', () => {
    expect(buttons(draw({ can: { delete: false } }).container)).toEqual(['Lock conversation', 'Pin issue']);
  });

  test('has only Delete for those who may delete and not write', () => {
    expect(buttons(draw({ can: { write: false } }).container)).toEqual(['Delete issue']);
  });

  test('says Unlock and Unpin for a locked and pinned issue', () => {
    expect(buttons(draw({ locked: true, pinned: true }).container)).toEqual(['Unlock conversation', 'Unpin issue', 'Delete issue']);
  });

  test('Lock conversation offers the five reasons, and the one chosen locks it', async () => {
    draw();
    fireEvent.click(screen.getByRole('button', { name: 'Lock conversation' }));
    expect(items().map(menuText)).toEqual(['Lock conversation', 'Off topic', 'Resolved', 'Spam', 'Too heated', 'No reason']);
    entry('Too heated').onClick?.();
    await flush();
    expect(world.api.editIssue).toHaveBeenLastCalledWith('p1', PATH, { kind: 'lock', issueId: 'I1', reason: 'TOO_HEATED' });
    entry('No reason').onClick?.();
    await flush();
    expect(world.api.editIssue).toHaveBeenLastCalledWith('p1', PATH, { kind: 'lock', issueId: 'I1' });
  });

  test('Unlock conversation unlocks it without a menu', async () => {
    draw({ locked: true });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock conversation' }));
    await flush();
    expect(showContextMenu).not.toHaveBeenCalled();
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'unlock', issueId: 'I1' });
  });

  test.each([
    [false, 'Pin issue', 'pin'],
    [true, 'Unpin issue', 'unpin'],
  ])('pinned %s: "%s" sends %s', async (pinned, name, kind) => {
    draw({ pinned });
    fireEvent.click(screen.getByRole('button', { name }));
    await flush();
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind, issueId: 'I1' });
  });

  test('Delete issue asks first; told so, it deletes the issue and shows the list', async () => {
    const { ctx } = draw();
    vi.mocked(confirmDestructive).mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete issue' }));
    await flush();
    expect(world.api.editIssue).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete issue' }));
    await flush();
    expect(confirmDestructive).toHaveBeenLastCalledWith('Delete issue #7? It goes from GitHub for good, with its comments.');
    expect(world.api.editIssue).toHaveBeenCalledWith('p1', PATH, { kind: 'delete', issueId: 'I1', confirmed: true });
    expect(ctx.ctl.repoData(PATH).page).toEqual({ kind: 'list' });
  });
});
