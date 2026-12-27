// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// watch: tells the user, once, when a session has finished its work or needs
// them. It lasts as long as the app is open, and a day at most.

import type { SessionStateName } from '../../session-control-live';
import type { SessionControl } from '../../session-control';
import { quoted } from '../../manage/confirm-text';
import { refuse } from '../../session-control-messages';
import type { SentNotification } from '../../notification-center-types';
import { CHANGES, schema, type Tool } from '../../tool-schema';
import { OwnWords } from '../answers';
import type { VoiceTool } from './kit';
import type { Named } from './named';
import { sessionArgument } from './reads';
import type { NoteDone } from './record';

export interface WatchDeps {
  named: Named;
  live: Pick<SessionControl['shared']['live'], 'stateOf' | 'waitFor'>;
  notify: (sessionId: string, sent: SentNotification) => unknown;
  log: { error(...args: unknown[]): void };
  record: NoteDone;
}

const TOOL: Tool = {
  name: 'watch',
  description: 'Notify the user, once, when a session is done or when it needs them: for "tell me when", "let me know if". Nothing else changes.',
  inputSchema: schema({ session: sessionArgument() }),
  annotations: CHANGES,
};

const DAY_SECONDS = 24 * 60 * 60;
/** What there is to say at once of one that does not work now. */
const NOW: Partial<Record<SessionStateName, string>> = {
  waiting: 'It waits for you now.',
  idle: 'It is not working now: it has finished.',
  exited: 'It is not running any more.',
  closed: 'It is not running.',
};
const THEN: Partial<Record<SessionStateName, string>> = { waiting: 'It waits for you.', idle: 'It has finished.' };

/** The words by which a user asks for it. */
const SAID = ['avvis', 'avvert', 'dimm', 'dirm', 'sapere', 'notific', 'quando', 'tell me', 'let me', 'notif', 'ping', 'when', 'alert', 'warn', 'watch'];

export function watchTool({ named, live, notify, log, record }: WatchDeps): VoiceTool {
  const watched = new Set<string>();

  async function follow(id: string): Promise<void> {
    try {
      const ended = await live.waitFor([id], { until: 'idle', seconds: DAY_SECONDS });
      const over = ended?.done.at(0);
      const body = over ? (THEN[over.state] ?? 'It is not running any more.') : 'It still works after a day: it is not watched any more.';
      notify(over?.sessionId ?? id, { kind: 'agent', title: 'The session you asked about', body });
    } catch (err) {
      log.error('[voice] could not watch a session', err);
    } finally {
      watched.delete(id);
    }
  }

  return {
    tool: TOOL,
    prepare: async (args: { session?: string }, conversation) => {
      const { id, name, isElsewhere } = await named.session({ given: args.session, conversation, withChosen: (session) => ({ ...args, session }) });
      const isAskedFor = !isElsewhere && conversation.isAskedFor({ action: SAID, to: args.session });
      const asking = { title: 'Tell you when a session is done', details: [{ label: 'Session', value: quoted(name) }] };
      return {
        action: 'watch',
        shown: { action: 'Watch the session', name },
        isAskedFor,
        asking,
        act: () => {
          const now = NOW[live.stateOf(id)];
          if (now) refuse(now);
          if (!watched.has(id)) {
            watched.add(id);
            record({ op: 'watch', session: id });
            void follow(id);
          }
          return Promise.resolve({ answer: OwnWords.of({ watch: 'on' }), outcome: 'You will be told when it is done, or when it needs you.' });
        },
      };
    },
  };
}
