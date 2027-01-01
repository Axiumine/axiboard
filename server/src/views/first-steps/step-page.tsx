// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A step: its title, what it is for, and what is done there.
import type { ReactNode } from 'react';
import { Message, useTheme } from '../../ui/kit';

export function StepPage({ title, text, children }: Readonly<{ title: string; text: string; children: ReactNode }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <box paddingLeft={1} flexShrink={0}>
        <text fg={theme.accent}>
          <b>{title}</b>
        </text>
      </box>
      <Message text={text} />
      {children}
    </box>
  );
}
