// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One change to GitHub or GitLab, as the Issues views and the merge requests view of the GitLab tab make it.

/** What a change's answer says: whether it worked, why not, and a line to show when it did. */
interface ChangeAnswer {
  ok?: boolean;
  error?: string;
  message?: unknown;
}

/** Where the line over the view is set, and the data of the list shown (read again when its `loadedAt` is 0). */
interface ChangeView {
  host: 'GitHub' | 'GitLab';
  notice: (notice: { kind: 'busy' | 'ok' | 'error'; text: string } | null) => void;
  data: { loadedAt: number };
}

/** A line over the view says what is going on and how it ended; the list is read again when it is shown. */
export async function sendChange<A extends ChangeAnswer>(view: ChangeView, send: () => Promise<A>): Promise<A> {
  view.notice({ kind: 'busy', text: 'Saving…' });
  const answer = await send();
  if (!answer.ok) {
    view.notice({ kind: 'error', text: answer.error || `${view.host} did not take the change.` });
    return answer;
  }
  view.notice(typeof answer.message === 'string' && answer.message ? { kind: 'ok', text: answer.message } : null);
  view.data.loadedAt = 0;
  return answer;
}
