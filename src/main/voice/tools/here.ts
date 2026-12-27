// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the voice does in front of the user, with no yes: it finds a thing by
// its name, opens a screen, shows a card, writes a draft that nobody sends.
// Nobody goes to work: the user goes on from there. They are asked only when
// they did not say it themselves (conversation.ts).

import type { AppCommand } from '../../../common/shortcuts/app-commands';
import type { CommandId } from '../../../common/shortcuts/commands';
import type { AppCommandAnswer } from '../../app/app-commands';
import type { PutDone } from '../../listening/in-session';
import { quoted, shortName, visible } from '../../manage/confirm-text';
import { refuse } from '../../session-control-messages';
import { CHANGES, choice, READS, schema, text, type Tool } from '../../tool-schema';
import { OwnWords } from '../answers';
import type { Kind } from '../grammar';
import type { VoiceTool } from './kit';
import { MOST, type Named } from './named';
import { projectArgument, sessionArgument } from './reads';
import type { NoteDone } from './record';
import { SCREEN_NAMES, SCREENS, type Screen } from './screens';
import { typedText } from './typed-text';

export interface HereDeps {
  named: Named;
  commands: { run(command: AppCommand): Promise<AppCommandAnswer> };
  /** Where the user writes to a session: its Chat, or its prompt. */
  putInSession: (sessionId: string, text: string) => Promise<PutDone>;
  record: NoteDone;
}

/** The words by which a user asks for these. */
const IMPROVE = ['bozz', 'draft', 'prompt', 'scriv', 'scritt', 'writ', 'testo', 'text', 'messag'];
const DRAFT = ['bozz', 'draft', 'scriv', 'writ', 'prepar', 'mett', 'put', 'type'];

const KINDS = ['project', 'session', 'file', 'phase', 'todo'] as const satisfies readonly Kind[];
const LINES = 12;
const WHICH = SCREEN_NAMES.map((id) => `${id} (${SCREENS[id].label})`).join(', ');

const TOOLS = {
  find: {
    name: 'find',
    description: 'Find a file, a phase, a todo, a project or a session by its name, even if it is not exact, when the user wants to find it or to go to it. The user sees what is found. It opens and changes nothing. For words said in a conversation use search_messages.',
    inputSchema: schema({ query: text('The name as the user said it.', { minLength: 1, maxLength: 200 }), kind: choice('Only this kind.', [...KINDS]), project: projectArgument() }, ['query']),
    annotations: READS,
  },
  screen: {
    name: 'run_app_command',
    description: `Go to a screen of Axiboard, or show or hide one, only when the user asks to see, open, hide or go to it: ${WHICH}.`,
    inputSchema: schema({ command: choice('Which.', SCREEN_NAMES) }, ['command']),
    annotations: READS,
  },
  card: {
    name: 'show_card',
    description: 'Show the user some lines in the voice window: for a list, or when they ask to see it written.',
    inputSchema: schema(
      {
        title: text('A short title.', { minLength: 1, maxLength: 120 }),
        lines: { type: 'array', description: 'The lines.', items: { type: 'string', minLength: 1, maxLength: 300 }, minItems: 1, maxItems: LINES },
      },
      ['title', 'lines'],
    ),
    annotations: READS,
  },
  draft: {
    name: 'put_draft',
    description: 'Write a text where the user writes to a session, without sending it: for "write down", "prepare", "draft". The user reads it and sends it.',
    inputSchema: schema({ text: text("The text, in the user's words.", { minLength: 1, maxLength: 5000 }), session: sessionArgument() }, ['text']),
    annotations: CHANGES,
  },
  improve: {
    name: 'improve_draft',
    description: "Have the user's draft rewritten more clearly: the text they are writing to the session in front, not sent yet. You do not need to see it. It opens the window that does it: nothing leaves the computer until the user presses Improve there.",
    inputSchema: schema({}),
    annotations: READS,
  },
} satisfies Record<string, Tool>;

const NO_PLACE = 'It could not be shown now: there is nothing here to do it on, or something is open that waits for an answer.';

const opening = (screen: string) => ({ title: 'Open a screen', details: [{ label: 'Screen', value: screen }] });

/** Opens a screen of the app, or refuses with why it could not. */
type Show = (id: CommandId) => Promise<void>;

const showWith =
  (commands: HereDeps['commands']): Show =>
  async (id) => {
    const answer = await commands.run({ kind: 'command', id });
    if (answer.outcome !== 'done') refuse(answer.outcome === 'refused' ? answer.why : NO_PLACE);
  };

const findTool = (named: Named): VoiceTool => ({
  tool: TOOLS.find,
  prepare: async ({ query, kind, project: given }: { query: string; kind?: Kind; project?: string }, conversation) => {
    const project = given === undefined ? await named.projectInFront() : (await named.project({ given, conversation, withChosen: (project) => ({ query, kind, project }) })).id;
    return {
      action: 'find',
      shown: { action: 'Find', name: query },
      act: async () => {
        const things = (await named.things(query, kind ? [kind] : KINDS, project)).slice(0, MOST);
        return { answer: conversation.found(things), outcome: things.length > 0 ? '' : `Nothing is called "${query}".`, things };
      },
    };
  },
});

const screenTool = (show: Show): VoiceTool => ({
  tool: TOOLS.screen,
  prepare: ({ command }: { command: Screen }, conversation) => {
    const { label, said } = SCREENS[command];
    return {
      action: 'open',
      shown: { action: label },
      isAskedFor: conversation.isAskedFor({ action: said, to: null }),
      asking: opening(label),
      act: async () => {
        await show(command);
        return { answer: OwnWords.of({ screen: 'open' }), outcome: 'Done.' };
      },
    };
  },
});

const improveTool = (show: Show): VoiceTool => ({
  tool: TOOLS.improve,
  prepare: (_args, conversation) => ({
    action: 'open',
    shown: { action: 'Improve the draft' },
    isAskedFor: conversation.isAskedFor({ action: IMPROVE, to: null }),
    asking: opening('Improve prompt'),
    act: async () => {
      await show('improve-prompt');
      return { answer: OwnWords.of({ window: 'open' }), outcome: 'Press Improve in its window: the text then goes to the CLI that rewrites it.' };
    },
  }),
});

const CARD: VoiceTool = {
  tool: TOOLS.card,
  prepare: ({ title, lines }: { title: string; lines: string[] }) => ({
    action: 'show_card',
    shown: { action: 'Show' },
    act: () =>
      Promise.resolve({
        answer: OwnWords.of({ card: 'shown' }),
        outcome: 'It is here below.',
        // What the model writes may be what others wrote: as a name, on one line, with nothing hidden in it.
        card: { title: shortName(title), isChoice: false, rows: lines.map((line) => ({ text: '', name: shortName(line) })) },
      }),
  }),
};

const draftTool = ({ named, putInSession, record }: HereDeps): VoiceTool => ({
  tool: TOOLS.draft,
  prepare: async (args: { text: string; session?: string }, conversation) => {
    const draft = typedText(args.text);
    const { id, name, isElsewhere } = await named.session({ given: args.session, conversation, withChosen: (session) => ({ ...args, session }) });
    const isAskedFor = !isElsewhere && conversation.isAskedFor({ action: DRAFT, to: args.session, text: draft });
    const asking = {
      title: 'Write a draft in a session',
      details: [
        { label: 'Session', value: quoted(name) },
        { label: 'Draft', value: visible(draft) },
      ],
    };
    return {
      action: 'put_draft',
      shown: { action: 'Write a draft in', name },
      isAskedFor,
      asking,
      act: async () => {
        const put = await putInSession(id, draft);
        if (!put.ok) refuse(put.error);
        record({ op: 'put_draft', session: id });
        return { answer: OwnWords.of({ draft: 'written, not sent' }), outcome: 'The draft is there. Nothing was sent.' };
      },
    };
  },
});

export function hereTools(deps: HereDeps): VoiceTool[] {
  const show = showWith(deps.commands);
  return [findTool(deps.named), screenTool(show), improveTool(show), CARD, draftTool(deps)];
}
