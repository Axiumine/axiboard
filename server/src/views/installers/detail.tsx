// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A column of lines that scrolls: what a list's item says when it is open.
import type { ReactNode } from 'react';
import { Scroll, useTheme } from '../../ui/kit';

export interface DetailProps {
  readonly title: string;
  readonly lines: readonly string[];
  readonly focused: boolean;
}

export function Detail({ title, lines, focused }: DetailProps): ReactNode {
  const theme = useTheme();
  return (
    <Scroll focused={focused}>
      <box flexDirection="column" flexShrink={0} paddingLeft={1}>
        <text fg={theme.text}>
          <b>{title}</b>
        </text>
        {lines.map((line) => (
          <text key={line} fg={theme.text}>
            {line}
          </text>
        ))}
      </box>
    </Scroll>
  );
}
