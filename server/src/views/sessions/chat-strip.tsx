// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the message box, as the desktop's strip: that the CLI works, for how long and how to stop it; that it has gone
// quiet; that it waits for an answer that the chat cannot show; or, its turn over, what it awaits and what it still runs
// in the background.
import { awaitingText, backgroundText } from '@axiboard/shared/session-awaiting-text';
import { quietText } from '@axiboard/shared/session-quiet-text';
import { elapsedLabel, stateAfterTurn, type LiveState } from '@axiboard/shared/session-rows';
import type { ReactNode } from 'react';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { useTheme } from '../../ui/theme';
import { useNow } from '../attempt';

interface WorkingProps {
  readonly cli: string;
  /** When the work began, when it is known. */
  readonly since: number | undefined;
  /** The message box has the keyboard: there "x" is a letter. */
  readonly writing: boolean;
  readonly stop: () => void;
}

function Working({ cli, since, writing, stop }: WorkingProps): ReactNode {
  const theme = useTheme();
  const now = useNow(1000);
  const time = since === undefined ? '' : ` · ${elapsedLabel(now - since)}`;
  return (
    <box height={1} flexShrink={0} paddingLeft={1} flexDirection="row" onMouseDown={stop}>
      <text wrapMode="none" truncate fg={theme.info}>{`● ${cli} is working${time} · ${writing ? 'ctrl+x' : 'x'} stops`}</text>
    </box>
  );
}

/** With its turn over: what it goes on waiting for, else what it still runs. Not while a subagent works or it asks. */
function After({ state, now }: Readonly<{ state: LiveState; now: number }>): ReactNode {
  const ended = stateAfterTurn(state, false);
  if (ended?.awaiting) return <Message text={plainText(awaitingText(ended.awaiting, now))} />;
  return ended?.background ? <Message text={plainText(backgroundText(ended.background, now))} /> : null;
}

export interface StripProps {
  readonly state: LiveState | undefined;
  readonly cli: string;
  /** It waits for an answer. */
  readonly waits: boolean;
  /** What is asked is on screen, as a permission, a question or a plan. */
  readonly shown: boolean;
  /** The message box has the keyboard. */
  readonly writing: boolean;
  readonly now: number;
  readonly stop: () => void;
}

/**
 * The CLI can wait on a prompt that is not in the transcript: Claude Code writes a question there only once it is
 * answered, and a permission never. The chat cannot show it, so it says where it is.
 */
export function StateStrip({ state, cli, waits, shown, writing, now, stop }: StripProps): ReactNode {
  // While the box is written "t" is a letter: the line over the box says how to leave it.
  if (waits) return shown || writing ? null : <Message text="The session waits for your answer: press t to answer it in the terminal." tone="warning" />;
  if (!state || state.exited) return null;
  if (state.quiet) return <Message text={quietText(state.quiet, now)} tone="warning" />;
  return state.busy ? <Working cli={cli} since={state.busySince} writing={writing} stop={stop} /> : <After state={state} now={now} />;
}
