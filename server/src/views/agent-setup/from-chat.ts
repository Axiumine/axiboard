// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Commands and installers opened from a session's Chat: "/" in the chat opens them, and what is inserted goes back to
// the message box and not to the terminal, as on the desktop in Chat mode.
import type { ViewTarget } from '../../ui/contract';
import { chatDraft, useDrafts } from '../../ui/drafts';
import { useKeys, useShell } from '../../ui/hooks';

/** Writes into the message box what `add` makes of it, and goes back to the chat. */
export type IntoChat = (add: (draft: string) => string) => void;

/** The message box of the session the view was opened from the Chat of; null for any other. */
export function useChatInsert({ sessionId, projectId, focusOn }: ViewTarget): (chosen: string) => IntoChat | null {
  const drafts = useDrafts();
  const { navigation } = useShell();
  return (chosen) => {
    if (focusOn?.from !== 'chat' || chosen !== sessionId) return null;
    return (add) => {
      drafts.keep(chatDraft(chosen), add(drafts.read(chatDraft(chosen))));
      navigation.open('sessions.chat', { sessionId: chosen, ...(projectId ? { projectId } : {}) });
    };
  };
}

/** "/" while the chat is read: the commands of the session. */
export function useCommandsKey({ sessionId, projectId }: { readonly sessionId: string; readonly projectId: string | undefined }, live: boolean): void {
  const { link, navigation } = useShell();
  const view = projectId ? 'agent-setup.catalog' : 'sessions.commands';
  const open = (): void => navigation.open(view, { sessionId, ...(projectId ? { projectId } : {}), focusOn: { from: 'chat' } });
  useKeys(live && link.has('get-command-catalog'), [{ key: '/', label: 'commands', run: open }]);
}
