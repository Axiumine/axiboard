// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The focus asked for a session's Chat box that is not drawn yet: the box takes it when it is.
let wanted = '';

export function wantChatFocus(sessionId: string): void {
  wanted = sessionId;
}

/** True once, for the session the focus was asked for. */
export function takeChatFocus(sessionId: string): boolean {
  if (wanted !== sessionId) return false;
  wanted = '';
  return true;
}
