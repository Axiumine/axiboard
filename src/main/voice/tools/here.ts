// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the voice does in front of the user, with no yes: it finds a thing by
// its name, opens a screen, shows a card, writes a draft that nobody sends.
// Nothing is changed and nobody goes to work: the user goes on from there.

import type { AppCommand } from '../../../common/shortcuts/app-commands';
import type { CommandId } from '../../../common/shortcuts/commands';
import { keysOf } from '../../../common/unknown-values';
import type { AppCommandAnswer } from '../../app/app-commands';
import type { PutDone } from '../../listening/in-session';
import { shortName } from '../../manage/confirm-text';
import { refuse } from '../../session-control-messages';
import { CHANGES, choice, READS, schema, text, type Tool } from '../../tool-schema';
import { OwnWords } from '../answers';
import type { Kind } from '../grammar';
import type { VoiceTool } from './kit';
import { MOST, type Named } from './named';
import { projectArgument, sessionArgument } from './reads';

export interface HereDeps {
  named: Named;
  commands: { run(command: AppCommand): Promise<AppCommandAnswer> };
  /** Where the user writes to a session: its Chat, or its prompt. */
  putInSession: (sessionId: string, text: string) => Promise<PutDone>;
}

/** The screens a model may open, as it knows them. app-commands.ts says again which of them are harmless. */
const SCREENS = {
  'session-overview': 'Session Overview', 'previous-session': 'Previous session', 'next-session': 'Next session', 'chat-terminal': 'Switch Chat and Terminal', messages: 'View messages',
  'project-overview': 'Project Overview', 'project-sessions': 'Project Sessions', 'project-plan': 'Project Plan', 'project-todos': 'Project Todos', 'project-files': 'Project Files', 'project-git': 'Project Git',
  'new-untitled-file': 'New untitled file', 'new-project': 'New project', 'new-schedule': 'New scheduled task', 'command-palette': 'Command palette', 'toggle-sidebar': 'Show or hide the sidebar',
  'tab-sessions': 'Go to Sessions', 'tab-projects': 'Go to Projects', 'tab-plans': 'Go to Plans', 'tab-files': 'Go to Files', 'tab-stats': 'Go to Stats',
  search: 'Search the sidebar', notifications: 'Notifications', 'task-manager': 'Task Manager', settings: 'Settings', back: 'Back to the previous screen',
} as const satisfies Partial<Record<CommandId, string>>;
type Screen = keyof typeof SCREENS;

const KINDS = ['project', 'session', 'file', 'phase', 'todo'] as const satisfies readonly Kind[];
const LINES = 12;
const WHICH = Object.entries(SCREENS).map(([id, label]) => `${id} (${label})`).join(', ');

const TOOLS = {
  find: {
    name: 'find',
    description: 'Find a file, a phase, a todo, a project or a session by its name, even if it is not exact, when the user wants to find it or to go to it. The user sees what is found. It opens and changes nothing. For words said in a conversation use search_sessions.',
    inputSchema: schema({ query: text('The name as the user said it.', { minLength: 1, maxLength: 200 }), kind: choice('Only this kind.', [...KINDS]), project: projectArgument() }, ['query']),
    annotations: READS,
  },
  screen: {
    name: 'run_app_command',
    description: `Go to a screen of Axiboard, or show or hide one, only when the user asks to see, open, hide or go to it: ${WHICH}.`,
    inputSchema: schema({ command: choice('Which.', keysOf(SCREENS)) }, ['command']),
    annotations: READS,
  },
  card: {
    name: 'show_card',
    description: 'Show the user some lines in the voice window: for a list, or when they ask to see it written.',
    inputSchema: schema({
      title: text('A short title.', { minLength: 1, maxLength: 120 }),
      lines: { type: 'array', description: 'The lines.', items: { type: 'string', minLength: 1, maxLength: 300 }, minItems: 1, maxItems: LINES },
    }, ['title', 'lines']),
    annotations: READS,
  },
  draft: {
    name: 'put_draft',
    description: 'Write a text where the user writes to a session, without sending it: for "write down", "prepare", "draft". The user reads it and sends it.',
    inputSchema: schema({ text: text('The text, in the user\'s words.', { minLength: 1, maxLength: 5000 }), session: sessionArgument() }, ['text']),
    annotations: CHANGES,
  },
  improve: {
    name: 'improve_draft',
    description: 'Have the user\'s draft rewritten more clearly: the text they are writing to the session in front, not sent yet. You do not need to see it. It opens the window that does it: nothing leaves the computer until the user presses Improve there.',
    inputSchema: schema({}),
    annotations: READS,
  },
} satisfies Record<string, Tool>;

const NO_PLACE = 'It could not be shown now: there is nothing here to do it on, or something is open that waits for an answer.';

export function hereTools({ named, commands, putInSession }: HereDeps): VoiceTool[] {
  async function show(id: CommandId): Promise<void> {
    const answer = await commands.run({ kind: 'command', id });
    if (answer.outcome !== 'done') refuse(answer.outcome === 'refused' ? answer.why : NO_PLACE);
  }

  return [
    { tool: TOOLS.find, prepare: async ({ query, kind, project: given }: { query: string; kind?: Kind; project?: string }, conversation) => {
      const project = given === undefined ? await named.projectInFront() : (await named.project({ given, conversation, withChosen: project => ({ query, kind, project }) })).id;
      return { action: 'find', shown: { action: 'Find', name: query }, act: async () => {
        const things = (await named.things(query, kind ? [kind] : KINDS, project)).slice(0, MOST);
        return { answer: conversation.found(things), outcome: things.length > 0 ? '' : `Nothing is called "${query}".`, things };
      } };
    } },
    { tool: TOOLS.screen, prepare: ({ command }: { command: Screen }) => ({ action: 'open', shown: { action: SCREENS[command] }, act: async () => {
      await show(command);
      return { answer: OwnWords.of({ screen: 'open' }), outcome: 'Done.' };
    } }) },
    { tool: TOOLS.improve, prepare: () => ({ action: 'open', shown: { action: 'Improve the draft' }, act: async () => {
      await show('improve-prompt');
      return { answer: OwnWords.of({ window: 'open' }), outcome: 'Press Improve in its window: the text then goes to the CLI that rewrites it.' };
    } }) },
    { tool: TOOLS.card, prepare: ({ title, lines }: { title: string; lines: string[] }) => ({ action: 'open', shown: { action: 'Show' }, act: () => Promise.resolve({
      answer: OwnWords.of({ card: 'shown' }), outcome: 'It is here below.',
      // What the model writes may be what others wrote: as a name, on one line, with nothing hidden in it.
      card: { title: shortName(title), isChoice: false, rows: lines.map(line => ({ text: '', name: shortName(line) })) },
    }) }) },
    { tool: TOOLS.draft, prepare: async (args: { text: string; session?: string }, conversation) => {
      const { id, name } = await named.session({ given: args.session, conversation, withChosen: session => ({ ...args, session }) });
      return { action: 'put_draft', shown: { action: 'Write a draft in', name }, act: async () => {
        const put = await putInSession(id, args.text);
        if (!put.ok) refuse(put.error);
        return { answer: OwnWords.of({ draft: 'written, not sent' }), outcome: 'The draft is there. Nothing was sent.' };
      } };
    } },
  ];
}
