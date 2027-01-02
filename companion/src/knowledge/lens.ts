// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { LensOpened, LensRequest } from '@axiboard/shared/remote/dto-lens';
import { act } from '@/projects/queries';
import { request } from '@/store/connection';

// The Lens of the computer, drawn here (src/main/remote-lens.ts says how it gets here): its page asks the app for each thing
// it needs, and the app asks the computer. What comes back is handed to the page in the pieces it comes in, as it is.

/** A large graph is laid out when it is asked for, and the computer waits two minutes for it. */
const ANSWER_MS = 150_000;

export const openLens = (projectId: string, folder: string, workspace: string): Promise<LensOpened> => act<LensOpened>('open-lens', [projectId, folder, workspace]);

/** What the page asks for (companion/scripts/lens-page). */
export interface LensAsk extends LensRequest {
  id: number;
}

/** A call into the page. */
export type Tell = (call: string) => void;

const call = (name: 'piece' | 'done' | 'fail', ...values: (string | number)[]): string => `window.axLens.${name}(${values.map((value) => JSON.stringify(value)).join(', ')});true;`;

async function ask(sent: LensRequest, reopen: () => Promise<unknown>) {
  const first = await request('ask-lens', [sent], { timeoutMs: ANSWER_MS });
  if (!('error' in first) || !first.isClosed) return first;
  // The connection was lost and came back: the computer has forgotten which Lens was open.
  await reopen();
  return request('ask-lens', [sent], { timeoutMs: ANSWER_MS });
}

/** Brings the page what it asked for, or tells it why not. `reopen` opens the Lens again after the connection was lost. */
export async function bringAnswer({ id, method, path, body }: LensAsk, tell: Tell, reopen: () => Promise<unknown>): Promise<void> {
  try {
    const answer = await ask({ method, path, body }, reopen);
    if ('error' in answer) throw new Error(answer.error);
    tell(call('piece', id, answer.base64));
    // Each piece says where the next begins: how much it holds of the whole.
    let read = bytesIn(answer.base64);
    while (answer.id !== null && read < answer.size) {
      const piece = await request('read-lens-piece', [answer.id, read], { timeoutMs: ANSWER_MS });
      if ('error' in piece) throw new Error(piece.error);
      tell(call('piece', id, piece.base64));
      read += bytesIn(piece.base64);
    }
    tell(call('done', id, answer.status, answer.type));
  } catch (err) {
    tell(call('fail', id, err instanceof Error ? err.message : String(err)));
  }
}

/** How many bytes a base64 text holds. */
const bytesIn = (base64: string): number => (base64.length / 4) * 3 - (/=*$/.exec(base64)?.[0].length ?? 0);

/** What the page of the Lens reads of its address: the project, when the folder has one, and the view. */
export const searchOf = ({ project, workspace }: LensOpened): string => (project === null ? '?' : `?project=${encodeURIComponent(project)}&workspace=${encodeURIComponent(workspace)}`);
