// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cards of the Session Overview: a session's line of title over its live terminal, or, closed, over its last
// message with Resume; and the rows of a group.
import { contextShort } from '@axiboard/shared/context-usage-text';
import { relativeTime } from '@axiboard/shared/session-rows';
import type { ReactNode } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { useLoaded } from '../../ui/hooks';
import { PinStar } from '../../ui/list';
import { clicked, pressed } from '../../ui/mouse';
import { useTheme } from '../../ui/theme';
import { colorOf } from '../../ui/tone';
import { useEvery } from '../attempt';
import type { ListFacts } from '../sessions/list-model';
import { listRow, rowDetail } from '../sessions/list-rows';
import { SessionTerminal } from '../terminal/session-terminal';
import type { Card, Shown } from './model';

/** A card narrower than this shows its name alone, without what follows it. */
const DETAIL_COLUMNS = 34;

export interface Button {
  readonly mark: string;
  readonly run: () => void;
}

export interface TitleProps {
  readonly card: Card;
  readonly facts: ListFacts;
  readonly now: number;
  readonly width: number;
  readonly selected: boolean;
  /** The group, where the layout has no headings. */
  readonly group?: string | undefined;
  readonly buttons: readonly Button[];
  readonly onPress: () => void;
  readonly onMenu: () => void;
}

/** What follows the name: its group, the context it holds, and what the Sessions list says of it. */
function detailOf({ card, facts, now, group }: TitleProps): string {
  const context = facts.live[card.id]?.context;
  return [group, context ? contextShort(context) : '', rowDetail(card.session, facts, { now })].filter(Boolean).join(' · ');
}

function CardTitle(props: TitleProps): ReactNode {
  const { card, facts, now, width, selected, buttons, onPress, onMenu } = props;
  const theme = useTheme();
  const row = listRow({ kind: 'session', key: card.id, card }, facts, now);
  const color = selected ? theme.selectedText : theme.text;
  const muted = selected ? theme.selectedText : theme.muted;
  return (
    <box height={1} flexShrink={0} flexDirection="row" backgroundColor={selected ? theme.selected : theme.surface} onMouseDown={pressed(onPress, onMenu)}>
      <text flexShrink={0} fg={colorOf(theme, row.tone)}>{`${selected ? '▸' : ' '}${row.mark} `}</text>
      <PinStar color={row.pin} />
      <box flexShrink={1} overflow="hidden">
        <text wrapMode="none" truncate fg={color}>
          {row.title}
        </text>
      </box>
      {/* What follows the name takes only the room it leaves. */}
      <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden" paddingLeft={1}>
        <text wrapMode="none" truncate fg={muted}>
          {width < DETAIL_COLUMNS ? '' : detailOf(props)}
        </text>
      </box>
      {buttons.map(({ mark, run }) => (
        <text key={mark} flexShrink={0} fg={color} onMouseDown={clicked(run)}>
          {` ${mark}`}
        </text>
      ))}
    </box>
  );
}

export interface LiveCardProps extends TitleProps {
  /** The card takes the keys: it is in front, and the page has the keyboard. */
  readonly focused: boolean;
  readonly onResumed: (sessionId: string) => void;
}

export function LiveCard(props: LiveCardProps): ReactNode {
  const { card, selected, focused, onPress, onResumed } = props;
  return (
    <>
      <CardTitle {...props} />
      <SessionTerminal sessionId={card.id} front={selected} focused={focused} onPress={onPress} onResumed={onResumed} card />
    </>
  );
}

/** How long the computer is left before a session it has not read yet is asked again. */
const AGAIN_MS = 60_000;

/** The last message of a closed session; '' until the computer has read it. */
function usePreview(sessionId: string, modified: string): string {
  const read = useLoaded(`preview:${sessionId}:${modified}`, async (link) => {
    if (!link.has('get-session-previews')) return '';
    const preview = fieldsOf(await link.request('get-session-previews', [sessionId]))[sessionId];
    return typeof preview === 'string' ? preview : '';
  });
  useEvery(AGAIN_MS, () => {
    if (read.data === '') read.reload();
  });
  return read.data ?? '';
}

export interface ClosedCardProps extends TitleProps {
  readonly onResume: () => void;
  readonly onEarlier: () => void;
}

function messages(count: number | undefined): string {
  if (count === undefined) return '';
  return count === 1 ? '1 message' : `${count} messages`;
}

export function ClosedCard(props: ClosedCardProps): ReactNode {
  const { card, now, selected, onPress, onMenu, onResume, onEarlier } = props;
  const theme = useTheme();
  const preview = usePreview(card.id, card.session.modified ?? '');
  const meta = [messages(card.session.messageCount), relativeTime(card.session.modified, now)].filter(Boolean).join(' · ');
  // A CLI the user added is only started: the button shows the one that ended.
  const action = card.session.otherCli ? 'Open' : 'Resume';
  return (
    <>
      <CardTitle {...props} />
      <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} paddingLeft={1} paddingRight={1} backgroundColor={theme.raised} onMouseDown={pressed(onPress, onMenu)}>
        <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden">
          <text fg={theme.muted} wrapMode="word">
            {preview}
          </text>
        </box>
        <box height={1} flexShrink={0} overflow="hidden">
          <text fg={theme.muted} wrapMode="none">
            {meta}
          </text>
        </box>
        <box height={1} flexShrink={0} flexDirection="row">
          <text flexShrink={0} fg={theme.accent} onMouseDown={clicked(onResume)}>
            {selected ? `[ ${action} ⏎ ]` : `[ ${action} ]`}
          </text>
          {card.earlier > 0 ? (
            <text flexShrink={0} fg={theme.accent} onMouseDown={clicked(onEarlier)}>
              {`  +${card.earlier} earlier`}
            </text>
          ) : null}
        </box>
      </box>
    </>
  );
}

export interface RowCardProps {
  readonly group: Shown;
  readonly selected: boolean;
  readonly onPress: () => void;
}

/** A group's "+ N older": the closed cards held back. */
export function OlderCard({ group, selected, onPress }: RowCardProps): ReactNode {
  const theme = useTheme();
  return (
    <box flexGrow={1} alignItems="center" justifyContent="center" backgroundColor={selected ? theme.selected : theme.raised} onMouseDown={onPress}>
      <text fg={selected ? theme.selectedText : theme.muted}>{`+ ${group.older} older`}</text>
    </box>
  );
}

/** A collapsed group: its heading is what the cursor is on. */
export function FoldedRow({ group, selected, onPress }: RowCardProps): ReactNode {
  const theme = useTheme();
  return (
    <box height={1} flexShrink={0} backgroundColor={selected ? theme.selected : theme.surface} onMouseDown={onPress}>
      <text wrapMode="none" truncate fg={selected ? theme.selectedText : theme.accent}>{`▸ ${group.label} (${group.count})`}</text>
    </box>
  );
}

export interface HeadingProps {
  readonly group: Shown;
  readonly y: number;
  readonly onFold: () => void;
  /** A new session in the group's folder or project; none for other groups. */
  readonly onNew?: (() => void) | undefined;
  /** The actions of the folder or project, on its button and on a right click; none for other groups. */
  readonly onMenu?: (() => void) | undefined;
}

export function Heading({ group, y, onFold, onNew, onMenu }: HeadingProps): ReactNode {
  const theme = useTheme();
  return (
    <box position="absolute" left={0} top={y} width="100%" height={1} flexDirection="row" backgroundColor={theme.surface}>
      <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden" onMouseDown={onMenu ? pressed(onFold, onMenu) : onFold}>
        <text wrapMode="none" truncate fg={theme.accent}>{`▾ ${group.label} (${group.count})`}</text>
      </box>
      {onNew ? (
        <text flexShrink={0} fg={theme.accent} onMouseDown={clicked(onNew)}>
          {' + '}
        </text>
      ) : null}
      {onMenu ? (
        <text flexShrink={0} fg={theme.accent} onMouseDown={clicked(onMenu)}>
          {'⋯ '}
        </text>
      ) : null}
    </box>
  );
}
