// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A view that fails to draw says so in its place: the rest of the interface goes on.
import { Component, type ReactNode } from 'react';
import { messageOf, useKeys } from './hooks';
import { Message } from './state';

function Failed({ error, focused, retry }: Readonly<{ error: string; focused: boolean; retry: () => void }>): ReactNode {
  useKeys(focused, [{ key: 'r', label: 'try again', run: retry }]);
  return (
    <box flexDirection="column" flexGrow={1}>
      <Message text={`This view failed: ${error}`} tone="danger" />
      <Message text="Press r to try again." />
    </box>
  );
}

interface Props {
  readonly focused: boolean;
  readonly children: ReactNode;
}

export class ViewBoundary extends Component<Props, { error: string | null }> {
  override state: { error: string | null } = { error: null };

  static getDerivedStateFromError(error: unknown): { error: string } {
    return { error: messageOf(error) };
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (error === null) return this.props.children;
    return <Failed error={error} focused={this.props.focused} retry={() => this.setState({ error: null })} />;
  }
}
