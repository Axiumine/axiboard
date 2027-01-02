// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the voice does over whatever view is on screen: its command, a short sign in the status line while it waits for
// the user or could not do what it was told, and the commands of the app it asks for. It draws nothing. In the first
// window alone.
import { engineFor } from '@axiboard/shared/prompt-improver-model';
import { useRenderer } from '@opentui/react';
import { useContext, useRef } from 'react';
import type { VoiceTurn } from '../../../../src/common/ipc/voice-api';
import type { VoiceBoard } from '../../../../src/common/ipc/voice-plan-api';
import type { AskedAppCommand } from '../../../../src/common/shortcuts/app-commands';
import { useCommands, useOfferedCommands } from '../../ui/command-registry';
import { titleOf } from '../../ui/commands';
import type { FrontProps } from '../../ui/contract';
import { UnsavedContext, useEngineEvent, useShell } from '../../ui/hooks';
import { readPrompt } from '../../ui/prompt-box';
import { isRecord } from '../../ui/record';
import { sessionsOf } from '../../ui/sidebar-model';
import { plainTarget } from '../../ui/tabs-model';
import { useTheme } from '../../ui/theme';
import { unsavedOf } from '../../ui/unsaved';
import { useChip } from '../../ui/waiting';
import { runAsked, type Here } from './app-command';
import { hasVoice, useBoard, useTurns } from './data';

const VIEW = 'voice.main';

const SIGNS: Readonly<Partial<Record<VoiceTurn['state'], string>>> = { asks: 'Voice asks', failed: 'Voice: not done', unknown: 'Voice: not understood' };

/** What the user should look at, in a few words; null for nothing. */
export function signOf(turns: readonly VoiceTurn[], board: VoiceBoard | null): string | null {
  const state = board?.plan?.state;
  if (state === 'proposed' || state === 'paused') return 'Voice: a plan waits';
  if (board?.problem) return 'Voice: a problem';
  const last = turns.at(-1);
  return (last && SIGNS[last.state]) ?? null;
}

function useSign({ target, viewId }: FrontProps): void {
  const { navigation } = useShell();
  const turns = useTurns().data;
  const board = useBoard().data;
  useChip('voice', viewId === VIEW ? null : signOf(turns ?? [], board ?? null), () => navigation.open(VIEW, plainTarget(target)));
}

const isAsked = (value: unknown): value is AskedAppCommand => isRecord(value) && typeof value['kind'] === 'string' && typeof value['until'] === 'number';

/** Where the interface is, read as it is at the moment a command looks at it. */
function useHere({ target, data }: FrontProps): () => Here {
  const { link, navigation, keysFree } = useShell();
  const unsaved = useContext(UnsavedContext);
  const commands = useOfferedCommands();
  const renderer = useRenderer();
  const colors = useTheme().terminal;
  const canRead = (sessionId: string): boolean => {
    // A session of a CLI the app does not know is read as Claude's.
    const runtime = String(sessionsOf(data).find((session) => session.sessionId === sessionId)?.runtime);
    return readPrompt(link, { sessionId, cli: engineFor(null, runtime) }, { renderer, colors }).confident;
  };
  const here: Here = {
    link,
    data,
    target,
    commands,
    open: (viewId, at) => navigation.open(viewId, at),
    isBusy: !keysFree || unsavedOf(unsaved, true).length > 0,
    canRead,
  };
  const latest = useRef(here);
  latest.current = here;
  return () => latest.current;
}

/** The engine is always answered: unanswered, it takes the command as not done, only later. */
function useAnswers(props: FrontProps): void {
  const { link } = useShell();
  const here = useHere(props);
  const answer = async (id: number, asked: AskedAppCommand): Promise<void> => {
    const isDone = await runAsked(asked, here).catch(() => false);
    await link.computer('answer-app-command', id, isDone).catch(() => undefined);
  };
  useEngineEvent(({ event, args }) => {
    const [id, asked] = args;
    if (event === 'app-command-asked' && typeof id === 'number' && isAsked(asked)) void answer(id, asked);
  });
}

export function VoiceFront(props: FrontProps): null {
  const { link, navigation } = useShell();
  const open = (): void => navigation.open(VIEW, plainTarget(props.target));
  useCommands(hasVoice(link) ? [{ id: 'voice', label: titleOf('voice'), group: 'App', run: open }] : []);
  useSign(props);
  useAnswers(props);
  return null;
}
