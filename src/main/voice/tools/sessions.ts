// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools for a session that is open: a message to it, after a yes to all of
// it, and only while it can take one, looked at again when it is sent; and its
// stop, which takes the user's click.

import { asOneLine } from '../../../common/one-line';
import type { ConfirmationDetail } from '../../../common/ipc/confirmations-api';
import { quoted, visible } from '../../manage/confirm-text';
import type { SentNow, WithSendNow } from '../../send-now';
import type { SessionControl } from '../../session-control';
import { refuse } from '../../session-control-messages';
import { MAKES_OTHERS_ACT, schema, STOPS, text, type Tool } from '../../tool-schema';
import { OwnWords } from '../answers';
import type { VoiceConversation } from '../conversation';
import type { Prepared, VoiceTool } from './kit';
import type { Named, NamedThing } from './named';
import { sessionArgument } from './reads';

export interface SessionToolsDeps {
  named: Named;
  /** The name of the project a session is in, and its id. */
  projectOf: (sessionId: string) => { id: string; name: string } | null;
  core: Pick<SessionControl['shared'], 'live' | 'stop'>;
  delivery: WithSendNow;
}

const TOOLS = {
  send: {
    name: 'send_to_session',
    description: 'Send a message to an open session for the user, when they want to tell or ask that session something. The user is asked first.',
    inputSchema: schema({ text: text('The message, in the user\'s words.', { minLength: 1, maxLength: 5000 }), session: sessionArgument() }, ['text']),
    annotations: MAKES_OTHERS_ACT,
  },
  stop: {
    name: 'stop_session',
    description: 'Stop an open session. The user is asked first, on the screen.',
    inputSchema: schema({ session: sessionArgument() }),
    annotations: STOPS,
  },
} satisfies Record<string, Tool>;

const NOT_SENT: Readonly<Record<Exclude<SentNow, 'sent'>, string>> = {
  'not-ready': 'Not sent: the session is at work, waits for an answer or is not running.',
  'has-draft': 'Not sent: there is a draft in its terminal, which it would join.',
  'left-there': 'Not sent: the session asked something meanwhile. The message is in its prompt, as a draft.',
  failed: 'It could not be sent.',
};
/** What a CLI takes for a command of its own at the start of a line: Claude Code runs what follows a "!". */
const IS_COMMAND = /^[/!#@$]/;

export function sessionTools({ named, projectOf, core, delivery }: SessionToolsDeps): VoiceTool[] {
  const session = (args: { session?: string }, conversation: VoiceConversation): Promise<NamedThing> => (
    named.session({ given: args.session, conversation, withChosen: ref => ({ ...args, session: ref }) }));
  /** Which session it is, for the question. */
  function whichOne({ id, name }: NamedThing): { projectId?: string; details: ConfirmationDetail[] } {
    const project = projectOf(id);
    return { ...(project && { projectId: project.id }), details: [{ label: 'Session', value: quoted(name) }, ...(project ? [{ label: 'Project', value: quoted(project.name) }] : [])] };
  }

  async function send(args: { text: string; session?: string }, conversation: VoiceConversation): Promise<Prepared> {
    const message = asOneLine(args.text);
    if (!message || IS_COMMAND.test(message)) refuse('Not sent: a message that begins with a sign is a command to the session. It has to be typed there.');
    const to = await session(args, conversation);
    const why = delivery.canSendNow(core.live.currentId(to.id));
    if (why) refuse(NOT_SENT[why]);
    const { details, ...where } = whichOne(to);
    return {
      action: 'send_to_session', shown: { action: 'Write to the session', name: to.name },
      asking: { title: 'Send a message to a session', ...where, details: [...details, { label: 'Message', value: visible(message) }] },
      act: async () => {
        const sent = await delivery.sendNow(core.live.currentId(to.id), message);
        if (sent !== 'sent') refuse(NOT_SENT[sent]);
        return { answer: OwnWords.of({ message: 'sent' }), outcome: 'The message was sent.' };
      },
    };
  }

  async function stop(args: { session?: string }, conversation: VoiceConversation): Promise<Prepared> {
    const one = await session(args, conversation);
    if (!core.live.isRunning(core.live.currentId(one.id))) refuse('That session is not running.');
    return {
      action: 'stop_session', shown: { action: 'Stop the session', name: one.name }, asking: { title: 'Stop a session', ...whichOne(one) },
      act: async () => {
        await core.stop(core.live.currentId(one.id));
        return { answer: OwnWords.of({ session: 'stopped' }), outcome: 'The session was stopped.' };
      },
    };
  }

  return [{ tool: TOOLS.send, prepare: send }, { tool: TOOLS.stop, prepare: stop }];
}
