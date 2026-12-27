// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changes of a repository's settings on their way to the main process. Its
// answers carry the whole config, in the order they were asked for: one that
// left before a change must not undo it on screen (two ticks in a row in the
// Branches dropdown, and the first one's answer brought the second branch back).

type Patch = Record<string, unknown>;

/** The changes not answered yet, oldest first, by the repository's path. */
const underWay = new Map<string, Set<Patch>>();

/** Sends a change of the config of the repository at `path`, under way until its answer. */
export async function gitGraphSendPatch<T>(path: string, patch: Patch, send: () => Promise<T>): Promise<T> {
  const patches = underWay.get(path) ?? new Set<Patch>();
  underWay.set(path, patches.add(patch));
  try {
    return await send();
  } finally {
    patches.delete(patch);
  }
}

/** A config the main process answered with, and over it the changes it has not seen yet. */
export function gitGraphWithPatches<C extends object>(path: unknown, config: C): C {
  const patches = underWay.get(String(path));
  return patches?.size ? (Object.assign({}, config, ...patches) as C) : config;
}
