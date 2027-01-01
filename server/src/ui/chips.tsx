// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Labels as chips: a dot in the label's own colour and its name, which says which one it is without the colour.
//
//   <LabelChips labels={issue.labels} />       a row: the first three, then "+2", on one line
//   <LabelChips labels={page.labels} all />    a page: every one, on as many lines as they take
import type { ReactNode } from 'react';
import { plainText } from './plain-text';
import { useTheme } from './theme';

export interface ColouredLabel {
  readonly name: string;
  /** Six hex digits, with or without '#', as the forges give them; anything else draws as muted. */
  readonly color: string;
}

const HEX = /^#?([0-9a-f]{6})$/i;

/** How many a row shows, as the desktop's rows of merge requests do: the title keeps its room. */
const ROW_LABELS = 3;

function Chip({ label }: Readonly<{ label: ColouredLabel }>): ReactNode {
  const theme = useTheme();
  const hex = HEX.exec(label.color)?.[1];
  return (
    <>
      <span fg={hex === undefined ? theme.muted : `#${hex}`}>{' ●'}</span>
      {` ${plainText(label.name)}`}
    </>
  );
}

export function LabelChips({ labels, all = false }: Readonly<{ labels: readonly ColouredLabel[]; all?: boolean }>): ReactNode {
  const theme = useTheme();
  if (all) {
    return (
      <box flexDirection="row" flexWrap="wrap" flexShrink={1}>
        {labels.map((label) => (
          <text key={label.name} flexShrink={0} fg={theme.text}>
            <Chip label={label} />
          </text>
        ))}
      </box>
    );
  }
  const rest = labels.length - ROW_LABELS;
  return (
    <text flexShrink={1} wrapMode="none" fg={theme.text}>
      {labels.slice(0, ROW_LABELS).map((label) => (
        <span key={label.name}>
          <Chip label={label} />
        </span>
      ))}
      {rest > 0 ? ` +${rest}` : ''}
    </text>
  );
}
