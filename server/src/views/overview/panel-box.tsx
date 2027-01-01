// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One panel drawn: its title and count on the frame, a line for each entry, the one under the cursor marked.
import type { ReactNode } from 'react';
import { plainText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';
import { colorOf } from '../../ui/tone';
import type { Entry } from './entries';
import type { Panel } from './panel-model';

interface LineProps {
  readonly entry: Entry;
  readonly selected: boolean;
  readonly onClick: () => void;
}

function EntryLine({ entry, selected, onClick }: LineProps): ReactNode {
  const theme = useTheme();
  const color = selected ? theme.selectedText : colorOf(theme, entry.tone);
  return (
    <box flexDirection="column" flexShrink={0} backgroundColor={selected ? theme.selected : 'transparent'} onMouseDown={onClick}>
      <text wrapMode="none" truncate fg={color}>
        {`${selected ? '›' : ' '} ${plainText(entry.strong ? entry.text.toUpperCase() : entry.text)}`}
      </text>
      {entry.detail ? (
        <text wrapMode="none" truncate fg={selected ? theme.selectedText : theme.muted}>
          {`    ${plainText(entry.detail).replaceAll('\n', ' ')}`}
        </text>
      ) : null}
    </box>
  );
}

export interface PanelBoxProps {
  readonly panel: Panel;
  /** The keyboard is on this panel. */
  readonly current: boolean;
  /** The key of the entry under the cursor. */
  readonly selected: string | null | undefined;
  readonly onSelect: (entry: Entry) => void;
}

export function PanelBox({ panel, current, selected, onSelect }: PanelBoxProps): ReactNode {
  const theme = useTheme();
  const named = [panel.title, panel.count].filter(Boolean).join(' · ');
  const title = ` ${current ? '● ' : ''}${named} `;
  return (
    <box id={`panel:${panel.id}`} flexDirection="column" flexShrink={0} border borderStyle="rounded" borderColor={current ? theme.accent : theme.border} title={title}>
      {panel.entries.map((entry) => (
        <EntryLine key={entry.key} entry={entry} selected={current && entry.key === selected} onClick={() => onSelect(entry)} />
      ))}
    </box>
  );
}
