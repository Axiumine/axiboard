// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { FactoryAutonomy } from '../../../common/factory/types';
import { AutonomySelect } from './AutonomySelect';
import { AUTONOMY_LEVELS } from '../../../../shared/src/factory-labels';

afterEach(cleanup);

function setup(value: FactoryAutonomy = 'assisted', mergeLock: string | null = null) {
  const onPick = vi.fn();
  render(<AutonomySelect value={value} mergeLock={mergeLock} onPick={onPick} />);
  return { onPick };
}

const combo = (): HTMLElement => screen.getByRole('combobox', { name: 'Autonomy' });
const options = (): HTMLElement[] => screen.getAllByRole('option');
const option = (index: number): HTMLElement => options().at(index) as HTMLElement;
const key = (name: string): void => { fireEvent.keyDown(combo(), { key: name }); };

describe('the closed combobox', () => {
  test('names the level and says what it does on hover', () => {
    setup('pr');
    expect(combo().textContent).toBe('L2 To the pull request');
    expect(combo().title).toBe(AUTONOMY_LEVELS[2]?.description);
    expect(combo().getAttribute('aria-expanded')).toBe('false');
    expect(combo().hasAttribute('aria-activedescendant')).toBe(false);
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('the list', () => {
  test('opens on a click with the four levels, each with its description on hover and in the list', () => {
    setup('assisted');
    fireEvent.click(combo());
    expect(combo().getAttribute('aria-expanded')).toBe('true');
    expect(options().map(option => option.querySelector('strong')?.textContent)).toEqual(['L0 Manual', 'L1 Assisted', 'L2 To the pull request', 'L3 With merge']);
    expect(options().map(option => option.title)).toEqual(AUTONOMY_LEVELS.map(level => level.description));
    expect(options().map(option => option.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false', 'false']);
    for (const level of AUTONOMY_LEVELS) expect(screen.getByText(level.description)).toBeInTheDocument();
    expect(combo().getAttribute('aria-activedescendant')).toBe(option(1).id);
  });

  test('a second click closes it, and Escape too', async () => {
    setup();
    fireEvent.click(combo());
    fireEvent.click(combo());
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(combo());
    // The popover listens from the tick after it opened.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  test('a click on a level picks it and closes the list', () => {
    const { onPick } = setup();
    fireEvent.click(combo());
    fireEvent.click(option(2));
    expect(onPick).toHaveBeenCalledWith('pr');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  test('a locked L3 shows why, and cannot be picked or reached', () => {
    const { onPick } = setup('assisted', 'After 10 merged jobs (now 4).');
    fireEvent.click(combo());
    const merge = option(3);
    expect(merge.getAttribute('aria-disabled')).toBe('true');
    expect(merge.title).toBe(`${AUTONOMY_LEVELS[3]?.description} After 10 merged jobs (now 4).`);
    expect(merge.querySelector('em')?.textContent).toBe('After 10 merged jobs (now 4).');
    fireEvent.click(merge);
    fireEvent.mouseEnter(merge);
    expect(onPick).not.toHaveBeenCalled();
    expect(combo().getAttribute('aria-activedescendant')).toBe(option(1).id);
    key('ArrowDown');
    key('ArrowDown');
    key('ArrowDown');
    expect(combo().getAttribute('aria-activedescendant')).toBe(option(2).id);
  });
});

describe('the keys', () => {
  test('an arrow opens the list, from the level that is set', () => {
    setup('pr');
    key('ArrowDown');
    expect(combo().getAttribute('aria-expanded')).toBe('true');
    expect(combo().getAttribute('aria-activedescendant')).toBe(option(2).id);
  });

  test('the arrows move through the levels and stop at the ends, and Enter picks', () => {
    const { onPick } = setup('assisted');
    key('ArrowUp');
    key('ArrowUp');
    expect(combo().getAttribute('aria-activedescendant')).toBe(option(0).id);
    key('ArrowUp');
    expect(combo().getAttribute('aria-activedescendant')).toBe(option(0).id);
    key('ArrowDown');
    key('ArrowDown');
    key('ArrowDown');
    key('ArrowDown');
    expect(combo().getAttribute('aria-activedescendant')).toBe(option(3).id);
    key('Enter');
    expect(onPick).toHaveBeenCalledWith('merge');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  test('the pointer moves the active level too', () => {
    const { onPick } = setup();
    fireEvent.click(combo());
    fireEvent.mouseEnter(option(0));
    key('Enter');
    expect(onPick).toHaveBeenCalledWith('manual');
  });

  test('Tab closes the list, and Enter or another key on a closed one does nothing', () => {
    const { onPick } = setup();
    key('Enter');
    key('a');
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(combo());
    key('Tab');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
  });

  test('a mouse press outside closes the list', async () => {
    setup();
    fireEvent.click(combo());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
