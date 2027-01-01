// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The note of a session that is back from Later, over its terminal or its chat, with the desktop's words, until "Got it".
import type { AgentResumeNote } from '@axiboard/shared/remote/dto-agents-review';
import type { ReactNode } from 'react';
import { useCommands } from '../../ui/command-registry';
import { useLoaded, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { useKeysOf } from '../../ui/prefix';
import { useTheme } from '../../ui/theme';
import { attempt } from '../attempt';
import { Card } from './card';

const COMMAND = 'got-it';

function linesOf({ note, lastSentence, files, pullRequests }: AgentResumeNote): string[] {
  return [
    ...(note ? [`Your note: ${note}`] : []),
    ...(lastSentence ? [`Last said: ${lastSentence}`] : []),
    ...(files.length ? [`Files: ${files.join(', ')}`] : []),
    ...pullRequests.map(({ url, state }) => `${url} · ${state.toLowerCase()}`),
    // An agent's words are in it: nothing of them is taken for a command by the terminal.
  ].map((line) => plainText(line));
}

function Shown({ note, onPress }: Readonly<{ note: AgentResumeNote; onPress: () => void }>): ReactNode {
  const theme = useTheme();
  const keys = useKeysOf(COMMAND);
  return (
    // The note is told once: a click beside "Got it" must not take it away.
    <Card title="Back from Later" tall>
      <box flexShrink={0} onMouseDown={onPress}>
        <text fg={theme.accent}>{`${keys} Got it`}</text>
      </box>
      {linesOf(note).map((line) => (
        <text key={line} fg={theme.text}>
          {line}
        </text>
      ))}
    </Card>
  );
}

/** `sessionId` is the session on screen, or none. */
export function ResumeCard({ sessionId }: Readonly<{ sessionId: string }>): ReactNode {
  const { link, dialogs } = useShell();
  // A session comes back from Later with a change of that list.
  const loaded = useLoaded(`resume-note:${sessionId}`, (engine) => (sessionId && engine.has('get-agent-resume-note') ? engine.request('get-agent-resume-note', sessionId) : Promise.resolve(null)), ['sessions-later-changed']);
  const note = loaded.data ?? null;
  const dismiss = async (): Promise<void> => {
    await attempt(dialogs, () => link.request('dismiss-agent-resume-note', sessionId));
    loaded.reload();
  };
  useCommands(note ? [{ id: COMMAND, label: 'Got it: back from Later', group: 'Session', run: () => void dismiss() }] : []);
  return note ? <Shown note={note} onPress={() => void dismiss()} /> : null;
}
