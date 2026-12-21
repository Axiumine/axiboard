// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one-field prompt, in React and as a function: an answer given twice, an empty field, and the options of the field.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../testing/need-value';
import { PromptDialog } from './PromptDialog';
import { promptDialogHtml, showPromptDialog } from './prompt-dialog';
import { instance } from '../../../testing/must';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('<PromptDialog>', () => {
  test('the first answer is the only one: Cancel, then Save and Escape are ignored', () => {
    const onResult = vi.fn();
    render(<PromptDialog title="Name" onResult={onResult} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith(null);
  });

  test('an empty or blank field answers null, a typed one its trimmed text', () => {
    const onResult = vi.fn();
    const view = render(<PromptDialog title="Name" confirm="Rename" onResult={onResult} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    expect(onResult).toHaveBeenLastCalledWith(null);
    view.unmount();
    const typed = vi.fn();
    render(<PromptDialog title="Name" onResult={typed} />);
    fireEvent.change(need(document.getElementById('ws-prompt-input'), 'input'), { target: { value: '  Alpha  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(typed).toHaveBeenCalledWith('Alpha');
  });

  test('Enter answers what is typed, and a blank field answers null', () => {
    const onResult = vi.fn();
    render(<PromptDialog title="Name" value="   " onResult={onResult} />);
    fireEvent.keyDown(document, { key: 'x' });
    expect(onResult).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(onResult).toHaveBeenCalledWith(null);
  });

  test('shows the label, the help, the placeholder, the type and the minimum', () => {
    render(<PromptDialog title="Count" label="How many" help="At least one" placeholder="1" type="number" min={1} value="3" onResult={() => {}} />);
    const input = instance(need(document.getElementById('ws-prompt-input'), 'input'), HTMLInputElement);
    expect(screen.getByText('How many')).toBeInTheDocument();
    expect(screen.getByText('At least one')).toBeInTheDocument();
    expect([input.type, input.min, input.placeholder, input.value]).toEqual(['number', '1', '1', '3']);
    expect(document.activeElement).toBe(input);
  });

  test('without options the field is plain text with no minimum, label or help', () => {
    render(<PromptDialog title="Name" onResult={() => {}} />);
    const input = instance(need(document.getElementById('ws-prompt-input'), 'input'), HTMLInputElement);
    expect([input.type, input.hasAttribute('min')]).toEqual(['text', false]);
    expect(document.querySelector('.new-project-label')).toBeNull();
    expect(document.querySelector('.add-project-hint')).toBeNull();
  });
});

describe('showPromptDialog', () => {
  const press = (name: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));

  test('resolves the trimmed text on Save and on Enter, and null for an empty field or on Cancel and Escape', async () => {
    const save = showPromptDialog({ title: 'Name', value: ' beta ' });
    need(document.querySelector<HTMLElement>('.add-project-add-btn'), 'save').click();
    await expect(save).resolves.toBe('beta');
    const blank = showPromptDialog({ title: 'Name' });
    need(document.querySelector<HTMLElement>('.add-project-add-btn'), 'save').click();
    await expect(blank).resolves.toBeNull();
    const enter = showPromptDialog({ title: 'Name', value: 'gamma' });
    press('x');
    press('Enter');
    await expect(enter).resolves.toBe('gamma');
    const cancel = showPromptDialog({ title: 'Name' });
    need(document.querySelector<HTMLElement>('.add-project-cancel-btn'), 'cancel').click();
    await expect(cancel).resolves.toBeNull();
    const escape = showPromptDialog({ title: 'Name' });
    press('Escape');
    await expect(escape).resolves.toBeNull();
    expect(document.querySelector('.add-project-overlay')).toBeNull();
  });
});

describe('promptDialogHtml', () => {
  test('escapes what it is given and leaves out what it is not', () => {
    const html = promptDialogHtml({ title: '<T>', label: 'a&b', value: '"v"', placeholder: '<p>', help: '<h>', confirm: 'Go<', type: 'number', min: 2 });
    expect(html).toContain('&lt;T&gt;');
    expect(html).toContain('a&amp;b');
    expect(html).toContain('min="2"');
    expect(html).toContain('type="number"');
    expect(html).toContain('Go&lt;');
    const plain = promptDialogHtml({ title: 'T' });
    expect(plain).not.toContain('new-project-label');
    expect(plain).not.toContain('add-project-hint');
    expect(plain).not.toContain(' min=');
  });
});
