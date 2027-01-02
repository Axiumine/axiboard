// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was said or typed to the voice, or dictated on a paired phone: the last thing with what came of it, the ones
// before it a line each, and what to try when there is nothing yet. A name may have been written by others.
import type { ReactNode } from 'react';
import type { VoiceTurn } from '../../../../src/common/ipc/voice-api';
import { plainText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';

/** The app's words, then the name of something. */
export const named = (words: string, name: string | undefined): string => plainText(name ? `${words} ${name}` : words);

function Outcome({ turn }: Readonly<{ turn: VoiceTurn }>): ReactNode {
  const theme = useTheme();
  const outcome = turn.outcome || (turn.state === 'working' ? 'Working on it…' : '');
  return (
    <>
      {turn.action ? <text fg={theme.accent}>{named(turn.action, turn.name)}</text> : null}
      {outcome ? <text fg={turn.state === 'failed' ? theme.danger : theme.text}>{plainText(outcome)}</text> : null}
    </>
  );
}

export function LastTurn({ turn }: Readonly<{ turn: VoiceTurn | undefined }>): ReactNode {
  const theme = useTheme();
  if (!turn) return null;
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={1}>
      <text fg={theme.muted}>{plainText(turn.said)}</text>
      <Outcome turn={turn} />
      {turn.isThinking ? <text fg={theme.warning}>The local model is at it: z stops it.</text> : null}
      {turn.card ? <text fg={theme.muted}>{plainText(turn.card.title)}</text> : null}
    </box>
  );
}

export function EarlierTurns({ turns }: Readonly<{ turns: readonly VoiceTurn[] }>): ReactNode {
  const theme = useTheme();
  if (!turns.length) return null;
  return (
    <box flexDirection="column" flexShrink={1} overflow="hidden" paddingLeft={1}>
      {turns.map(({ id, said, action, name, outcome }) => (
        <text key={id} fg={theme.muted} wrapMode="none" truncate>
          {`${plainText(said)} · ${action ? named(action, name) : plainText(outcome)}`}
        </text>
      ))}
    </box>
  );
}

const EXAMPLES = {
  it: ['Apri una nuova sessione', 'Vai al piano', 'Apri le impostazioni'],
  en: ['Open a new session', 'Go to the plan', 'Open Settings'],
};

/** In the language of the terminal, as the desktop's are in the window's. */
export function examplesFor({ LC_ALL, LC_MESSAGES, LANG }: NodeJS.ProcessEnv = process.env): readonly string[] {
  return EXAMPLES[(LC_ALL || LC_MESSAGES || LANG)?.toLowerCase().startsWith('it') ? 'it' : 'en'];
}

/** What can be typed, or said on a paired phone; a click says it. */
export function Examples({ onSay }: Readonly<{ onSay: (text: string) => void }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={1}>
      <text fg={theme.muted}>Try:</text>
      {examplesFor().map((example) => (
        <text key={example} fg={theme.accent} onMouseDown={() => onSay(example)}>
          {`  ${example}`}
        </text>
      ))}
    </box>
  );
}
