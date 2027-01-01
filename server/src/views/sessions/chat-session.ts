// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the chat knows of its session: whether it runs, works or waits, its CLI and folders, and the Chat's switches of
// Settings, Features.
import type { Project, Session } from '@axiboard/shared/remote/dto';
import { projectOf } from '@axiboard/shared/session-places';
import { cliLabel } from '@axiboard/shared/session-rows';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { useLoaded } from '../../ui/hooks';
import { useLiveSessions } from '../../ui/live-sessions';
import { useSession } from './session-front';

/** On unless the user turned it off. */
function useFeatures(): (key: string) => boolean {
  const read = useLoaded('chat-features', (link) => (link.has('get-global-settings') ? link.request('get-global-settings') : Promise.resolve(null)), ['global-settings-changed']);
  const values = fieldsOf(fieldsOf(read.data)['values']);
  return (key) => values[key] !== false;
}

/** The session's folder first, then its project's. One of an attached folder is in both lists: each folder once. */
function foldersOf(session: Session | undefined, projects: readonly Project[]): string[] {
  const owner = session && projectOf(session, projects);
  const project = projects.find((one) => one.id === owner?.id);
  const attached = project ? [project.root, ...project.folders.map((folder) => folder.path)] : [];
  return [...new Set([session?.projectPath, ...attached])].filter((folder): folder is string => !!folder);
}

export function useChatSession(sessionId: string) {
  const store = useLiveSessions();
  const isOn = useFeatures();
  const { session } = useSession(store, sessionId);
  const live = store.live[sessionId];
  const running = !!live && !live.exited;
  const waits = running && (live.attention || store.notices.attention.has(sessionId));
  const busy = running && live.busy;
  return {
    live,
    running,
    // A plain terminal has no conversation: a message would run as a command of its shell.
    writable: running && session?.type !== 'terminal',
    busy,
    waits,
    cli: cliLabel(session ?? {}),
    kind: session ?? {},
    folders: foldersOf(session, store.projects),
    suggestions: isOn('commandSuggestions'),
    attachments: isOn('chatAttachments'),
    prompts: isOn('promptNavigation'),
    questions: isOn('questionCards'),
    coloured: isOn('chatSyntaxHighlighting'),
  };
}
