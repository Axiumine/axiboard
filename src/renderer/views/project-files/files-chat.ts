// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Chats: a file added to a running chat, or a new one started with it.
import type { WindowApi } from '../../../common/ipc/types';
import { chatMentionFor } from '../files-common/chat';
import { FICONS } from '../files-common/icons';
import type { FilesProject as Project } from '../files-common/paths';
import { projectEntryPath } from '../viewer/file-actions';
import { env } from './files-env';
import type { SessionRow } from './files-env';
import type { DirEntry, MenuItemSpec } from './files-tab-state';

/** The project's CLI sessions that are running, the most recent first. */
export function runningChatsOf(project: Project): SessionRow[] {
  const live = env.activePtyIds ?? new Set<string>();
  const time = (s: SessionRow): number => env.sessionEventTime(s) || Date.parse(String(s.modified || 0)) || 0;
  return env
    .projectSessionsAll(project)
    .filter((s) => live.has(s.sessionId) && s.type !== 'terminal')
    .sort((a, b) => time(b) - time(a));
}

export function addFileToChat(session: SessionRow, filePath: string): void {
  window.api.sendInput(session.sessionId, chatMentionFor(session.runtime, session.projectPath, filePath));
  env.openSession(session);
}

interface Prefill {
  text: string;
  timer: ReturnType<typeof setTimeout>;
  deadline: number;
}

// A new chat gets the mention once its CLI has drawn itself and gone quiet,
// so the text lands in the prompt rather than in the startup output.
export const chatPrefills = new Map<string, Prefill>(); // sessionId → { text, timer, deadline }
let chatPrefillListening = false;

function onChatOutput(sessionId: string): void {
  const waiting = chatPrefills.get(sessionId);
  if (!waiting) return;
  clearTimeout(waiting.timer);
  waiting.timer = setTimeout(
    () => {
      sendChatPrefill(sessionId);
    },
    Date.now() > waiting.deadline ? 0 : 900,
  );
}

export function prefillChatWhenReady(sessionId: string, text: string): void {
  const api: Partial<WindowApi> = window.api;
  if (!chatPrefillListening && api.onTerminalData) {
    chatPrefillListening = true;
    api.onTerminalData(onChatOutput);
  }
  const deadline = Date.now() + 20000;
  chatPrefills.set(sessionId, {
    text,
    deadline,
    timer: setTimeout(() => {
      sendChatPrefill(sessionId);
    }, 20000),
  });
}

export function sendChatPrefill(sessionId: string): void {
  const waiting = chatPrefills.get(sessionId);
  if (!waiting) return;
  chatPrefills.delete(sessionId);
  clearTimeout(waiting.timer);
  window.api.sendInput(sessionId, waiting.text);
}

export async function addFileToNewChat(project: Project, filePath: string, runtime: string): Promise<void> {
  const target = env.launchTargetFor(project);
  const options = await env.resolveDefaultSessionOptions(target);
  options.runtime = runtime;
  const sessionId = await env.launchNewSession(target, options);
  if (sessionId) prefillChatWhenReady(sessionId, chatMentionFor(runtime, target.projectPath, filePath));
}

/** "Add to Chat": the one running chat, a choice of them, or none to add to. */
function toRunningChat(chats: SessionRow[], label: string, filePath: string): MenuItemSpec {
  if (!chats.length) return { label, icon: FICONS.chat(14), disabled: true, hint: 'no running chat' };
  const only = chats.length === 1 ? chats[0] : undefined;
  if (only)
    return {
      label,
      icon: FICONS.chat(14),
      hint: env.sessionTitle(only).slice(0, 28),
      onClick: () => {
        addFileToChat(only, filePath);
      },
    };
  return {
    label,
    icon: FICONS.chat(14),
    submenu: chats.map((s) => ({
      label: env.sessionTitle(s),
      icon: env.cliIcon(s, 13),
      onClick: () => {
        addFileToChat(s, filePath);
      },
    })),
  };
}

export function chatMenuItems(project: Project, root: string, entry: DirEntry): MenuItemSpec[] {
  const filePath = projectEntryPath(root, entry.relativePath);
  const kind = entry.type === 'directory' ? 'Folder' : 'File';
  return [
    toRunningChat(runningChatsOf(project), `Add ${kind} to Chat`, filePath),
    {
      label: `Add ${kind} to New Chat`,
      icon: env.PICONS.plus(14),
      submenu: env.LAUNCH_CLIS.map((cli) => ({ label: env.harnessLabel(cli), icon: env.harnessIcon(cli, 14, env.cliIconClass(cli)), onClick: () => addFileToNewChat(project, filePath, cli) })),
    },
  ];
}
