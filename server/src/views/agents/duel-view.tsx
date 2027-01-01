// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two tries compared: files, what to look at, cost and diff, with "Keep this one". Side by side where there is room,
// else one at a time.
import { DUEL_KEPT_NOTE, duelSummary } from '@axiboard/shared/agents-quality-words';
import type { AgentDuelSide, AgentDuelView } from '@axiboard/shared/remote/dto-agents-review';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { accepted, attempt } from '../../ui/attempt';
import { escapeIsHeld, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { DiffView, Message, plainText, State, useTheme } from '../../ui/kit';
import { sessionOf } from '../../ui/target';
import { useWidth } from '../../ui/use-width';

/** Narrower than this the two stand one at a time. */
const TWO_COLUMNS = 120;
const FILES_SHOWN = 6;

const NOT_A_TRY = 'This session is not one of a two-agent try.';

/** A carriage return inside a line would hide what stands before it, the sign of the line too: it is shown. */
const shownDiff = (diff: string): string => plainText(diff.replaceAll(/\r(?!\n)/g, '␍'));

interface SideFacts {
  readonly side: AgentDuelSide;
  readonly kept: boolean;
  /** Side by side, the one Return keeps and the keys of the diff move. */
  readonly marked: boolean;
}

/** Name, branch and folder, what it came to and what to look at. */
function Facts({ side, kept, marked }: Readonly<SideFacts>): ReactNode {
  const theme = useTheme();
  const { profileName, cli, running, branch, worktreePath, risks, files } = side;
  const more = files.length - FILES_SHOWN;
  const line = (text: string, fg: string): ReactNode => (
    <text fg={fg} wrapMode="none" truncate>
      {text}
    </text>
  );
  return (
    <box flexDirection="column" flexShrink={0}>
      {line(`${marked ? '› ' : ''}${plainText(profileName)} (${cli})${running ? ' · running' : ''}${kept ? ' · Kept' : ''}`, theme.accent)}
      {line(plainText(branch), theme.text)}
      {line(plainText(worktreePath), theme.muted)}
      {line(duelSummary(side), theme.text)}
      {risks.map((risk) => (
        <text key={risk} fg={theme.warning}>
          {plainText(risk)}
        </text>
      ))}
      {files.slice(0, FILES_SHOWN).map((file) => (
        <box key={file.path} flexShrink={0}>
          {line(`${plainText(file.path)} +${file.added} −${file.removed}`, theme.muted)}
        </box>
      ))}
      {more > 0 ? line(`and ${more} more`, theme.muted) : null}
    </box>
  );
}

function Side({ side, kept, marked, focused }: Readonly<SideFacts & { focused: boolean }>): ReactNode {
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} minWidth={0} paddingLeft={1}>
      <Facts side={side} kept={kept} marked={marked} />
      {side.diff ? <DiffView diff={shownDiff(side.diff)} focused={focused} /> : <Message text="No change yet." />}
    </box>
  );
}

interface Comparing {
  readonly duel: AgentDuelView;
  readonly focused: boolean;
  readonly reload: () => void;
}

/** "Keep this one", after a yes: the other session is archived. */
function useKeep({ duel, reload }: Comparing): (side: AgentDuelSide) => Promise<void> {
  const { link, dialogs } = useShell();
  return async ({ slot, profileName }) => {
    const text = `Keep the try of ${plainText(profileName)}? ${DUEL_KEPT_NOTE}`;
    if (!(await dialogs.confirm({ title: 'Keep this one', text, yes: 'Keep this one', danger: true }))) return;
    await attempt(dialogs, async () => accepted(await link.request('keep-agent-duel', duel.id, slot)));
    reload();
  };
}

function useCompareKeys(props: Comparing, side: AgentDuelSide | undefined, turn: () => void): KeyBinding[] {
  const { navigation } = useShell();
  const keep = useKeep(props);
  const keys: KeyBinding[] = [{ key: 'r', label: 'read again', run: props.reload }];
  if (!side) return keys;
  // While the find of a diff is open, Return is its own.
  const ask = (): void => {
    if (!escapeIsHeld()) void keep(side);
  };
  if (props.duel.kept === null) keys.push({ key: 'return', label: 'keep this one', run: ask });
  keys.push({ key: 'o', label: 'open session', run: () => navigation.open('terminal.live', { sessionId: side.sessionId }) });
  if (props.duel.sides.length > 1) keys.push({ key: 'tab', label: 'other try', run: turn });
  return keys;
}

function Compare(props: Readonly<Comparing>): ReactNode {
  const { duel, focused } = props;
  const { ref, width, measure } = useWidth();
  const [at, setAt] = useState(0);
  const wide = width >= TWO_COLUMNS;
  const front = duel.sides[at % duel.sides.length];
  useKeys(
    focused,
    useCompareKeys(props, front, () => setAt(at + 1)),
  );
  const shown = duel.sides.filter((side) => wide || side === front);
  return (
    <box ref={ref} onSizeChange={measure} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={plainText(duel.title)} tone="accent" />
      {duel.kept === null ? null : <Message text={DUEL_KEPT_NOTE} />}
      {!wide && front ? <Message text={`Try ${duel.sides.indexOf(front) + 1} of ${duel.sides.length}`} /> : null}
      <box flexDirection="row" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        {shown.map((side) => (
          <Side key={side.slot} side={side} kept={duel.kept === side.slot} marked={wide && side === front} focused={focused && side === front} />
        ))}
      </box>
    </box>
  );
}

export function DuelView({ target, focused }: ViewProps): ReactNode {
  const { navigation } = useShell();
  const sessionId = sessionOf(target);
  const loaded = useLoaded(`duel:${sessionId}`, async (link) => {
    const answer = await link.request('get-agent-duel', sessionId);
    if (answer && 'error' in answer) throw new Error(answer.error);
    return answer;
  });
  useKeys(focused, [
    {
      key: 'escape',
      label: 'back',
      run: () => {
        if (!escapeIsHeld()) navigation.close();
      },
    },
  ]);
  return <State of={loaded}>{(duel) => (duel ? <Compare duel={duel} focused={focused} reload={loaded.reload} /> : <Message text={NOT_A_TRY} />)}</State>;
}
