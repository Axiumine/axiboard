// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GenUiView } from './GenUiView';

const VALID = `root = Stack([title, body])
title = TextContent("Deploy report", "large-heavy")
body = TextContent("All checks passed")`;

describe('GenUiView', () => {
  it('shows a loading state, then the components of a valid source', async () => {
    const { container } = render(<GenUiView source={VALID} className="mine" />);
    expect(screen.getByText('Loading interface…')).toBeInTheDocument();
    expect(await screen.findByText('All checks passed', {}, { timeout: 20000 })).toBeInTheDocument();
    expect(screen.getByText('Deploy report')).toBeInTheDocument();
    expect(container.querySelector('.genui-root.mine')).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  }, 30000);

  it('shows the problems of an invalid source, with its source behind a toggle', async () => {
    render(<GenUiView source={'root = Nope('} />);
    const alert = await screen.findByRole('alert', {}, { timeout: 20000 });
    expect(alert).toHaveTextContent('This interface has problems');
    expect(screen.queryByText('root = Nope(')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Source' }));
    await waitFor(() => expect(screen.getByText('root = Nope(')).toBeInTheDocument());
  }, 30000);

  it('sends the message of an action to onSend', async () => {
    const onSend = vi.fn();
    const source = `root = Stack([form])
form = Form("f", Buttons([Button("Approve", Action([@ToAssistant("Approve it")]), "primary")]), [])`;
    render(<GenUiView source={source} onSend={onSend} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }, { timeout: 20000 }));
    await waitFor(() => expect(onSend).toHaveBeenCalledWith('Approve it'));
  }, 30000);
});
