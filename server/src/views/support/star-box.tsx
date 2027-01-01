// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box that asks for a star, under the side bar, as the desktop pins it under the projects list.
import type { ReactNode } from 'react';
import { REPOSITORY_URL } from '../../../../src/common/repository';
import { useTheme } from '../../ui/kit';

export const STAR_TITLE = 'Enjoying Axiboard?';

export const STAR_TEXT = 'A star on GitHub helps others find it.';

export function StarBox({ onStar, onClose }: Readonly<{ onStar: () => void; onClose: () => void }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0} border={['top']} borderColor={theme.border} paddingLeft={1}>
      <box flexDirection="row" height={1}>
        <text flexGrow={1} flexShrink={1} wrapMode="none" truncate fg={theme.text}>
          <b>{STAR_TITLE}</b>
        </text>
        <box flexShrink={0} onMouseDown={onClose}>
          <text fg={theme.muted}>{' × '}</text>
        </box>
      </box>
      <text fg={theme.muted}>{STAR_TEXT}</text>
      <box onMouseDown={onStar}>
        <text fg={theme.warning}>★ Star on GitHub</text>
      </box>
      <text>
        <a href={REPOSITORY_URL}>{REPOSITORY_URL.replace('https://', '')}</a>
      </text>
    </box>
  );
}
