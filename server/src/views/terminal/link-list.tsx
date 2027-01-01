// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The links in sight of a terminal, to open one with the keyboard. A web address is also written as a link the user's
// own terminal opens (OSC 8).
import { formatTarget } from '@axiboard/shared/terminal-links';
import { useState, type ReactNode } from 'react';
import { useKeys, useLoaded } from '../../ui/hooks';
import { List, type ListRow } from '../../ui/list';
import { State } from '../../ui/state';
import type { TerminalScreen } from '../../ui/terminal-screen';
import { useTheme } from '../../ui/theme';
import { linksIn } from './link-model';
import { contextOf, targetsOf, type ShownLink } from './link-targets';
import type { OutputMarks } from './output-marks';
import { linesInSight } from './scrollback';

interface LinkListProps {
  readonly sessionId: string;
  readonly screen: () => TerminalScreen | null;
  readonly marks: OutputMarks;
  readonly focused: boolean;
  readonly close: () => void;
  readonly open: (link: ShownLink) => void;
}

const keyOf = ({ hit }: ShownLink): string => `${hit.line.row}:${hit.start}`;

const MARKS = { web: '↗', file: '▤', interface: '◇' } as const;

function titleOf({ hit, files }: ShownLink): string {
  if (hit.kind === 'interface') return 'Shown interface';
  if (hit.kind === 'web') return hit.uri;
  const [only] = files;
  return files.length === 1 && only ? formatTarget(only) : `${files.length} files fit`;
}

const rowOf = (shown: ShownLink): ListRow => ({ mark: MARKS[shown.hit.kind], title: titleOf(shown), detail: shown.hit.text });

/** The links of what is on screen now, with the files they lead to. */
function useInSight({ sessionId, screen, marks }: LinkListProps) {
  return useLoaded(`links:${sessionId}`, (link) => {
    const on = screen();
    const hits = on ? linesInSight(on).flatMap((line) => linksIn(line, marks.links())) : [];
    return contextOf(link, sessionId, marks.folder()).then((context) => targetsOf(link, hits, context));
  });
}

export function LinkList(props: LinkListProps): ReactNode {
  const { focused, close, open } = props;
  const theme = useTheme();
  const links = useInSight(props);
  const [selected, setSelected] = useState<ShownLink | null>(null);
  useKeys(focused, [{ key: 'escape', label: 'close', run: close }]);
  const current = selected ?? links.data?.[0];
  const rows = Math.min(10, Math.max(1, links.data?.length ?? 1));
  return (
    <box position="absolute" bottom={0} left={0} width="100%" height={rows + 2} maxHeight="100%" zIndex={30} flexDirection="column" backgroundColor={theme.raised}>
      <text fg={theme.muted} wrapMode="none">
        {' Links on screen · enter opens, a web address is copied · esc closes'}
      </text>
      <State of={links} empty="No link on screen.">
        {(shown) => <List items={shown} keyOf={keyOf} row={rowOf} focused={focused} onSelect={setSelected} onOpen={open} />}
      </State>
      {current?.hit.kind === 'web' ? (
        <text wrapMode="none" truncate>
          <a href={current.hit.uri}>{current.hit.uri}</a>
        </text>
      ) : null}
    </box>
  );
}
