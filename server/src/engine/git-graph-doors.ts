// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Two of the window's channels of the History, as a terminal can use them. An author's picture is given with its bytes:
// the window reads it from a preview address, which nothing here serves. The question that confirms a GitLab host has
// been asked by the interface already, so the handler's dialog is confirmed, for that host alone.
import { isRecord } from '@axiboard/shared/is-record';
import { agreeing } from '../electron/dialog';
import type { Desktop } from './desktop.cjs';

type Handler = NonNullable<ReturnType<Desktop['getHandler']>>;

/** The answer with the picture its address serves, if it serves one. */
async function withPicture(serve: Desktop['previewAsset'], answer: unknown): Promise<unknown> {
  if (!isRecord(answer) || typeof answer['url'] !== 'string') return answer;
  const asset = await serve(new Request(answer['url']));
  return asset.ok ? { ...answer, picture: Buffer.from(await asset.arrayBuffer()).toString('base64') } : answer;
}

const pictured = (handler: Handler, serve: Desktop['previewAsset']): Handler => ({
  kind: handler.kind,
  fn: async (event, ...args) => withPicture(serve, await handler.fn(event, ...args)),
});

/** The parameters are the project, the folder and the host. */
const confirmed = (handler: Handler): Handler => ({
  kind: handler.kind,
  fn: (event, ...args) => agreeing(String(args[2]), () => handler.fn(event, ...args)),
});

/** The engine's handlers, those two as the terminal takes them. */
export function gitGraphDoors({ getHandler, previewAsset }: Pick<Desktop, 'getHandler' | 'previewAsset'>): Desktop['getHandler'] {
  return (channel) => {
    const handler = getHandler(channel);
    if (!handler) return handler;
    if (channel === 'get-git-graph-avatar-url') return pictured(handler, previewAsset);
    return channel === 'confirm-git-graph-avatars-gitlab-host' ? confirmed(handler) : handler;
  };
}
