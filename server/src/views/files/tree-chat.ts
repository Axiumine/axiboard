// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file added to a chat, as the desktop's menu of the tree has it: to a running session of the project, or to a new one
// of a CLI. What is typed is the desktop's mention; no Enter is pressed.
import { chatMentionFor } from '@axiboard/shared/chat-mention';
import type { Session } from '@axiboard/shared/remote/dto';
import { liveFromStates, sessionTitle } from '@axiboard/shared/session-rows';
import { isList } from '@axiboard/shared/is-record';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Choice } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { typeInto, type Typist } from '../../ui/session-input';
import type { TerminalDeps } from './tree-reach';
import { starting } from '../session-overview/holding';
import { launch, rememberStart } from '../sessions/start-again';

/** A new chat gets the mention once its CLI has drawn itself and gone quiet. */
interface Timing {
  readonly quietMs: number;
  /** Then it gets it all the same. */
  readonly deadlineMs: number;
}

const TIMING: Timing = { quietMs: 900, deadlineMs: 20_000 };

const CONTROL = /\p{Cc}/u;

/** A name with an Enter in it would send the message by itself. */
export function mentionOf(runtime: string, cwd: string, filePath: string): string {
  if (CONTROL.test(filePath)) throw new Error('A name with control characters cannot be typed into a chat.');
  return chatMentionFor(runtime, cwd, filePath);
}

const modified = (session: Session): number => Date.parse(String(session.modified)) || 0;

/** The project's CLI sessions that run, the most recent first. */
export async function runningChats(link: Link, projectId: string): Promise<Session[]> {
  const [tree, states] = await Promise.all([act(link, 'get-project-tree', false), link.request('get-session-states')]);
  const live = liveFromStates(isList(states) ? states : []);
  const sessions = tree.projects.find((project) => project.id === projectId)?.sessions ?? [];
  return sessions.filter((session) => live[session.sessionId]?.exited === false && session.type !== 'terminal').sort((a, b) => modified(b) - modified(a));
}

export const chatChoice = (session: Session): Choice => ({ id: session.sessionId, title: plainText(sessionTitle(session)), detail: session.runtime || 'claude' });

/** Types the file's mention into a running session and shows it. */
export async function addToChat({ link, dialogs, navigation }: TerminalDeps, session: Session, filePath: string): Promise<void> {
  const { sessionId, projectPath } = session;
  const runtime = session.runtime || 'claude';
  const text = mentionOf(runtime, projectPath, filePath);
  if (await typeInto({ link, dialogs }, { current: sessionId, cli: runtime }, (write) => write(text))) navigation.open('terminal.live', { sessionId });
}

/** Types the text once the session's program has gone quiet. */
export function prefillWhenQuiet(typist: Typist, sessionId: string, text: string, { quietMs, deadlineMs }: Timing = TIMING): void {
  let current = sessionId;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const done = (): void => {
    clearTimeout(quiet);
    clearTimeout(deadline);
    stop();
  };
  const send = (): void => {
    done();
    // What the computer refuses is said by typeInto.
    void typeInto(typist, { current }, (write) => write(text));
  };
  const deadline = setTimeout(send, deadlineMs);
  deadline.unref();
  const stop = typist.link.onEvent(({ event, args }) => {
    if (args[0] !== current) return;
    if (event === 'session-detected' || event === 'session-forked') current = String(args[1]);
    else if (event === 'process-exited') done();
    else if (event === 'terminal-data') {
      clearTimeout(quiet);
      quiet = setTimeout(send, quietMs);
      quiet.unref();
    }
  });
}

/** The CLIs that are on. */
export async function chatClis(link: Link): Promise<Choice[]> {
  const harnesses = await link.request('get-harnesses');
  return harnesses.filter((one) => one.enabled).map((one) => ({ id: one.id, title: one.label }));
}

interface NewChat {
  readonly projectId: string;
  /** Where the session starts: the project's own folder. */
  readonly projectPath: string;
  readonly runtime: string;
  readonly filePath: string;
}

export async function addToNewChat({ link, dialogs, navigation, preferences }: TerminalDeps, asked: NewChat): Promise<void> {
  const { projectId, projectPath, runtime, filePath } = asked;
  const text = mentionOf(runtime, projectPath, filePath);
  const spec = { mode: 'new', projectPath, projectId, runtime };
  const sessionId = await starting(link, () => launch(link, spec, 'Could not start the session'));
  rememberStart(preferences, sessionId, spec);
  navigation.open('terminal.live', { projectId, sessionId });
  prefillWhenQuiet({ link, dialogs }, sessionId, text);
}
