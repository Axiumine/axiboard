// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// start_session: an empty session opens at once, as the user is there to see
// it, but only from their own words; for one with a task, or one the model put
// something of its own in, they read the whole of it and say yes.

import { choice, MAKES_OTHERS_ACT, schema, text, type Tool } from '../../tool-schema';
import { OwnWords } from '../answers';
import type { VoiceConversation } from '../conversation';
import type { Started, VoiceSessions } from '../voice-sessions';
import type { Acted, Prepared, VoiceTool } from './kit';
import type { Named, NamedThing } from './named';
import { projectArgument } from './reads';

export interface StartDeps {
  named: Named;
  sessions: Pick<VoiceSessions, 'withTask' | 'empty'>;
}

const CLIS: ReadonlySet<string> = new Set(['claude', 'codex', 'opencode']);

const TOOL: Tool = {
  name: 'start_session',
  description: 'Start a new coding-agent session. Without a prompt it opens empty, ready for the user to write. With a prompt, the user is asked first. Claude, Codex and OpenCode are CLIs ("cli"); opus, sonnet or gpt are models ("model").',
  inputSchema: schema({
    project: projectArgument(),
    prompt: text('What the session must do, if the user said it. It hears nothing of this conversation, so include all of it.', { minLength: 1, maxLength: 20000 }),
    cli: choice('The CLI, only if the user named one.', [...CLIS]),
    model: text('The model, only if the user named one, such as opus. Never the name of a CLI.', { minLength: 1, maxLength: 200 }),
    effort: choice('The reasoning effort, only if the user said it.', ['low', 'medium', 'high', 'xhigh', 'max']),
  }),
  annotations: MAKES_OTHERS_ACT,
};

/** The words by which a user asks for one. "Open the session" is of one that is there: "the" is not among those in between. */
const OPEN = ['apri', 'aprimi', 'aprire', 'aprirmi', 'avvia', 'avviami', 'avviare', 'inizia', 'iniziare', 'lancia', 'lanciami', 'lanciare', 'crea', 'creami', 'creare', 'fai partire', 'fammi partire', 'open', 'start', 'launch', 'create', 'begin', 'spin up', 'fire up'];
const FOR_ONE = {
  verbs: OPEN,
  between: ['me', 'up', 'a', 'an', 'new', 'another', 'one more', 'fresh', 'empty', 'blank', 'un', 'una', 'nuova', 'altra', 'vuota', 'subito', 'ora', 'now', 'in', 'on', 'su', 'nel', 'nella', 'per', 'for', 'progetto', 'project'],
  things: ['session', 'sessione', 'claude', 'codex', 'opencode', 'open code'],
};

/** How many a model opens in ten minutes before the user is asked about each, whatever they say in between. */
const MOST = 3;
const WITHIN_MS = 10 * 60_000;

class OpenedAtOnce {
  #at: readonly number[] = [];

  /** Whether one more may be, which counts as opened. */
  isOneMore(): boolean {
    const now = Date.now();
    this.#at = this.#at.filter((at) => now - at < WITHIN_MS);
    if (this.#at.length >= MOST) return false;
    this.#at = [...this.#at, now];
    return true;
  }
}

type StartArgs = Partial<Parameters<VoiceSessions['withTask']>[0]>;

const startedIn = (conversation: VoiceConversation, { sessionId, projectId }: Started): Acted => ({
  answer: OwnWords.of({ session: conversation.refOf({ kind: 'session', id: sessionId }), project: conversation.refOf({ kind: 'project', id: projectId }) }),
  outcome: 'The session was started.',
});

export function startTool({ named, sessions }: StartDeps): VoiceTool {
  const opened = new OpenedAtOnce();

  /** Whether the user asked for it in full: a model may have made up the rest. */
  function isTheirs(given: string | undefined, choices: readonly string[], { isSure, isElsewhere }: NamedThing, conversation: VoiceConversation): boolean {
    const names = [given ?? '', ...choices.filter((choice) => !CLIS.has(choice))];
    return isSure && !isElsewhere && conversation.said.asksFor(FOR_ONE, names) && conversation.isAskedFor({ action: OPEN, to: given, choices });
  }

  const prepare = async (args: StartArgs, conversation: VoiceConversation): Promise<Prepared> => {
    const { prompt, project: given, ...choices } = args;
    const project = await named.project({ given, conversation, withChosen: (ref) => ({ ...args, project: ref }) });
    const { id, name } = project;
    const shown = { action: prompt === undefined ? 'New session in' : 'New session with a task in', name };
    if (prompt !== undefined) {
      const { start: begin, ...asking } = sessions.withTask({ ...choices, project: id, prompt });
      return { action: 'start_session', shown, asking, act: async () => startedIn(conversation, await begin()) };
    }
    const { makesWorktree, start: begin, ...asking } = sessions.empty({ ...choices, project: id });
    const act = async () => startedIn(conversation, await begin());
    if (makesWorktree) return { action: 'start_empty_session_in_worktree', shown, asking, act };
    const isAskedFor = isTheirs(given, Object.values(choices), project, conversation) && opened.isOneMore();
    return isAskedFor ? { action: 'start_empty_session', shown, isAskedFor, asking, act } : { action: 'start_more_empty_sessions', shown, asking, act };
  };

  return { tool: TOOL, prepare };
}
