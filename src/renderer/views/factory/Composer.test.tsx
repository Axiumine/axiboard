// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Composer, forgetComposer } from './Composer';

const scrollIntoView = vi.fn();
beforeEach(() => {
  scrollIntoView.mockReset();
  Element.prototype.scrollIntoView = scrollIntoView;
});

describe('Composer', () => {
  test('a box the user opens takes the focus and scrolls into view; one drawn again with their words in it does not', () => {
    const props = { projectId: 'p1', slot: 'row:focus:reject', label: 'Why reject it?', submitLabel: 'Reject', busy: false, onSubmit: () => undefined, onCancel: () => undefined };
    const first = render(<Composer {...props} />);
    expect(screen.getByRole('textbox', { name: 'Why reject it?' })).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'half typed' } });
    first.unmount();
    scrollIntoView.mockClear();
    const other = document.createElement('input');
    document.body.append(other);
    other.focus();
    render(<Composer {...props} />);
    expect(other).toHaveFocus();
    expect(scrollIntoView).not.toHaveBeenCalled();
    other.remove();
    forgetComposer('p1', 'row:focus:reject');
  });

  test('sends the trimmed text, only when there is some and it is not busy; Cancel calls back', () => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    const { rerender } = render(<Composer projectId="p1" slot="row:a:answer" label="Your answer" submitLabel="Send" busy={false} onSubmit={onSubmit} onCancel={onCancel} />);
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), { target: { value: '  yes, archived too ' } });
    expect(send).toBeEnabled();
    fireEvent.click(send);
    expect(onSubmit).toHaveBeenCalledWith('yes, archived too');
    rerender(<Composer projectId="p1" slot="row:a:answer" label="Your answer" submitLabel="Send" busy onSubmit={onSubmit} onCancel={onCancel} />);
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  test('Escape in the box closes the composer and keeps the words for when it is opened again; an Escape that is part of an input method does not', () => {
    const onCancel = vi.fn();
    const props = { projectId: 'p1', slot: 'row:esc:reject', label: 'Why reject it?', submitLabel: 'Reject', busy: false, onSubmit: () => undefined, onCancel };
    const first = render(<Composer {...props} />);
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'maybe later' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.keyDown(box, { key: 'Escape', isComposing: true });
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    first.unmount();
    render(<Composer {...props} />);
    expect(screen.getByRole('textbox')).toHaveValue('maybe later');
    forgetComposer('p1', 'row:esc:reject');
  });

  test('shows its help under the box, when it has one', () => {
    const { rerender } = render(<Composer projectId="p1" slot="s" label="Why" submitLabel="Send" busy={false} onSubmit={() => undefined} onCancel={() => undefined} />);
    expect(document.querySelector('.fx-composer-help')).toBeNull();
    rerender(<Composer projectId="p1" slot="s" label="Why" submitLabel="Send" help="It will be written again." busy={false} onSubmit={() => undefined} onCancel={() => undefined} />);
    expect(document.querySelector('.fx-composer-help')?.textContent).toBe('It will be written again.');
  });

  test('keeps the text when the tab is drawn again, and drops it on Cancel or once sent', () => {
    const props = { projectId: 'p1', slot: 'row:a:answer', label: 'Your answer', submitLabel: 'Send', busy: false, onSubmit: () => undefined, onCancel: () => undefined };
    const first = render(<Composer {...props} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'half typed' } });
    first.unmount();
    const second = render(<Composer {...props} />);
    expect(screen.getByRole('textbox')).toHaveValue('half typed');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    second.unmount();
    const third = render(<Composer {...props} />);
    expect(screen.getByRole('textbox')).toHaveValue('');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'sent' } });
    third.unmount();
    forgetComposer('p1', 'row:a:answer');
    render(<Composer {...props} />);
    expect(screen.getByRole('textbox')).toHaveValue('');
  });
});
