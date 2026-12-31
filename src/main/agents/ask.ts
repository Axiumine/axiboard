// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent, in the main process: what a window sends is checked, the quoted text is masked and put in its envelope,
// and the options of the agent's session are returned; the window then starts it as any other. What comes back of it,
// and the request to consult an agent, are put in a session's prompt and never sent (src/common/ipc/agents-api.d.ts).

import { paste } from '../../../shared/src/chat/answer-keys';
import type { AgentProfile } from '../../../shared/src/agent-profile';
import { ASK_QUESTION_MAX, ASK_SELECTION_MAX } from '../../../shared/src/agents-ask-model';
import type { AgentAskOrigin, AgentAskPreview, AgentAskReady, AgentInsertHow } from '../../common/ipc/agents-api';
import { fieldsOf, messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import type { AskFiles } from './ask-files';
import { keepReading } from './ask-grants';
import { ASK_INLINE_MAX, askPrompt, envelopeId, maskSecrets, plainText, providerOf, quoteFileText } from './ask-prompt';
import type { AgentStore } from './store';

/** What is known of a session: its CLI ('terminal' for a shell), its name, and whether it has a conversation. */
export interface AskSession {
  cli: string;
  title: string;
  hasConversation: boolean;
}

export interface AgentAskDeps {
  store: Pick<AgentStore, 'get' | 'links'>;
  /** null for an id that is no session. */
  session(sessionId: string): AskSession | null;
  projectExists(projectId: string): boolean;
  /** The copy of a session's conversation (handoff/), for who has no tool to read it with. */
  writeCopy(sessionId: string): Promise<{ path: string } | { error: string }>;
  files: AskFiles;
  randomId(): string;
  /** The text of the last answer of a session; '' when it has none. */
  lastAnswer(sessionId: string): Promise<string>;
  /** Whether it works or waits for the user now. */
  isAtWork(sessionId: string): boolean;
  /** Open, idle and waiting for no one: what is typed there joins its prompt and answers nothing. */
  isReady(sessionId: string): boolean;
  /** Types into its terminal, as the user would. */
  type(sessionId: string, data: string): void;
}

const MAX_ID = 200;

function textOf(value: unknown, what: string, most: number): string {
  if (typeof value !== 'string') throw new Error(`${what} must be text.`);
  if (value.length > most) throw new Error(`${what} is longer than ${most} characters.`);
  return value;
}

function idOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > MAX_ID) throw new Error('This is not an id.');
  return value;
}

const idOrNull = (value: unknown): string | null => (value === null ? null : idOf(value));

function flagOf(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('This is not a choice of yes or no.');
  return value;
}

const HOWS: readonly AgentInsertHow[] = ['type', 'draft', 'copy'];

function howOf(value: unknown): AgentInsertHow {
  const how = HOWS.find((one) => one === value);
  if (!how) throw new Error('This is not a way to insert.');
  return how;
}

function startable(deps: AgentAskDeps, id: unknown): AgentProfile {
  const profile = deps.store.get(idOf(id));
  if (!profile) throw new Error('There is no such agent.');
  if (profile.status !== 'active') throw new Error('This agent is archived.');
  if (!profile.approved) throw new Error('Approve this agent before its first session.');
  return profile;
}

function existing(deps: AgentAskDeps, sessionId: string | null): AskSession | null {
  if (sessionId === null) return null;
  const session = deps.session(sessionId);
  if (!session) throw new Error('This session is no longer there.');
  return session;
}

const canRead = (session: AskSession | null): boolean => !!session && session.cli !== 'terminal' && session.hasConversation;

function preview(deps: AgentAskDeps, request: unknown): AgentAskPreview {
  const { profileId, selection, fromSessionId } = fieldsOf(request);
  const profile = startable(deps, profileId);
  const from = existing(deps, idOrNull(fromSessionId));
  const { text, masked } = maskSecrets(textOf(selection, 'The selected text', ASK_SELECTION_MAX));
  return {
    selection: text,
    masked,
    provider: providerOf(profile.cli, profile.model),
    // Which provider an OpenCode session uses is not known here: nothing is said of it.
    fromProvider: from && (from.cli === 'claude' || from.cli === 'codex') ? providerOf(from.cli, '') : null,
    fromTitle: from?.title ?? '',
    canRead: canRead(from),
  };
}

/** The request of prepareAgentAsk, checked. */
function readAsk(deps: AgentAskDeps, request: unknown) {
  const { profileId, question, selection, fromSessionId, projectId, mayRead, readOnly, actionId } = fieldsOf(request);
  const profile = startable(deps, profileId);
  const asked = plainText(textOf(question, 'The question', ASK_QUESTION_MAX)).trim();
  if (!asked) throw new Error('Write your question.');
  const fromId = idOrNull(fromSessionId);
  const from = existing(deps, fromId);
  const project = idOrNull(projectId);
  if (project !== null && !deps.projectExists(project)) throw new Error('There is no such project.');
  if (actionId !== undefined) idOf(actionId);
  const reads = flagOf(mayRead);
  if (reads && !canRead(from)) throw new Error('This session has no conversation the agent can read yet.');
  return { profile, question: asked, selection: textOf(selection, 'The selected text', ASK_SELECTION_MAX), fromId, from, reads, readOnly: flagOf(readOnly) };
}

/** A session's title as it is quoted in the first message. */
const titleInPrompt = (title: string): string => maskSecrets(title).text.replace(/['\n]/g, ' ');

/** The title to tell of a session the agent gets nothing of, neither its reading nor a text; else null. */
function unreadTitleOf(session: AskSession | null, reading: { sessionId: string } | null, quote: string): string | null {
  return session && !reading && !quote.trim() ? titleInPrompt(session.title) : null;
}

/** The session the agent may read, with the copy it can fall back on. */
async function readableFrom(deps: AgentAskDeps, sessionId: string, title: string) {
  const copy = await deps.writeCopy(sessionId);
  if ('error' in copy) throw new Error(copy.error);
  return { sessionId, title: titleInPrompt(title), path: copy.path };
}

async function prepare(deps: AgentAskDeps, request: unknown): Promise<AgentAskReady> {
  const ask = readAsk(deps, request);
  const question = maskSecrets(ask.question);
  const quote = maskSecrets(ask.selection);
  const fileUsed = quote.text.length > ASK_INLINE_MAX;
  const from = ask.reads && ask.from && ask.fromId ? await readableFrom(deps, ask.fromId, ask.from.title) : null;
  const initialPrompt = askPrompt({
    question: question.text,
    quote: fileUsed ? '' : quote.text.trim(),
    quoteFile: fileUsed ? deps.files.write(deps.randomId(), quoteFileText(quote.text)) : null,
    envelope: envelopeId(quote.text, () => deps.randomId().slice(0, 8)),
    from,
    unreadTitle: unreadTitleOf(ask.from, from, quote.text),
  });
  if (from) keepReading(initialPrompt, { profileId: ask.profile.id, sessionId: from.sessionId });
  return {
    options: {
      agentProfileId: ask.profile.id,
      agentHow: 'asked',
      runtime: ask.profile.cli,
      initialPrompt,
      agentReadOnly: ask.readOnly,
      // Where the answer goes back to, also when the agent may not read that session.
      ...(ask.fromId && { agentFromSessionId: ask.fromId }),
      // What gives it the reading of that one session (manage/read-scope.ts, app/handoff-wiring.ts).
      ...(from && { continueFrom: from.sessionId }),
    },
    masked: question.masked + quote.masked,
    provider: providerOf(ask.profile.cli, ask.profile.model),
    fileUsed,
  };
}

const takesText = (session: AskSession | null): boolean => !!session && session.cli !== 'terminal' && session.cli !== 'opencode';

function originOf(deps: AgentAskDeps, sessionId: unknown): AgentAskOrigin | null {
  const link = deps.store.links.linkOf(idOf(sessionId));
  if (!link || link.how !== 'asked' || !link.fromSessionId) return null;
  const session = deps.session(link.fromSessionId);
  if (!session) return null;
  return { sessionId: link.fromSessionId, title: session.title, canInsert: takesText(session) };
}

/** Puts `text` in the prompt of `sessionId`: typed as a paste with no Enter, or left to the window for its Chat. */
function put(deps: AgentAskDeps, sessionId: string, text: string, how: AgentInsertHow): { ok: true; text: string } {
  if (how === 'type') deps.type(sessionId, paste(text));
  return { ok: true, text };
}

async function insertAnswer(deps: AgentAskDeps, sessionId: unknown, way: unknown): Promise<{ ok: true; text: string }> {
  const id = idOf(sessionId);
  const how = howOf(way);
  const origin = originOf(deps, id);
  if (!origin) throw new Error('This session was not asked from another one.');
  if (deps.isAtWork(id)) throw new Error('The agent is still answering.');
  const text = plainText(await deps.lastAnswer(id)).trim();
  if (!text) throw new Error('There is no answer yet.');
  if (how === 'copy') return { ok: true, text };
  if (!origin.canInsert) throw new Error('With OpenCode and shells the answer can only be copied.');
  // Read at the last moment: what was true when the button was drawn may not be any more.
  if (!deps.isReady(origin.sessionId)) throw new Error(`“${origin.title}” is working, waits for your answer or is not running. Try again when it is idle, or copy the answer.`);
  return put(deps, origin.sessionId, text, how);
}

function insertRequest(deps: AgentAskDeps, sessionId: unknown, profileId: unknown, way: unknown): { ok: true; text: string } {
  const id = idOf(sessionId);
  const how = howOf(way);
  const profile = startable(deps, profileId);
  if (!profile.callable) throw new Error('Other sessions cannot ask this agent. Turn it on in its Settings.');
  if (existing(deps, id)?.cli === 'terminal') throw new Error('A shell cannot ask an agent.');
  if (how === 'type' && !deps.isReady(id)) throw new Error('This session is working, waits for your answer or is not running. Try again when it is idle.');
  return put(deps, id, `Ask the agent "${profile.slug}" with the Axiboard tool ask_agent: `, how);
}

/** A handler that answers what was thrown. */
const answering =
  (run: (...args: unknown[]) => unknown) =>
  async (_event: unknown, ...args: unknown[]): Promise<unknown> => {
    try {
      return await run(...args);
    } catch (err) {
      return { error: messageOf(err) };
    }
  };

export function registerAsk(ipcMain: Pick<IpcMainLike, 'handle'>, deps: AgentAskDeps): void {
  ipcMain.handle(
    'preview-agent-ask',
    answering((request) => preview(deps, request)),
  );
  ipcMain.handle(
    'prepare-agent-ask',
    answering((request) => prepare(deps, request)),
  );
  ipcMain.handle(
    'get-agent-ask-origin',
    answering((sessionId) => originOf(deps, sessionId)),
  );
  ipcMain.handle(
    'insert-agent-answer',
    answering((sessionId, how) => insertAnswer(deps, sessionId, how)),
  );
  ipcMain.handle(
    'insert-agent-request',
    answering((sessionId, profileId, how) => insertRequest(deps, sessionId, profileId, how)),
  );
}
