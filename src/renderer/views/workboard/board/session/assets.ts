// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// assets.ts — the pictures of a board, read once each through the host.
import type { WorkboardHost } from '../../host';

export class Assets {
  readonly #read = new Map<string, Promise<string | null>>();
  readonly #host: WorkboardHost;
  readonly #projectId: string;

  constructor(host: WorkboardHost, projectId: string) {
    this.#host = host;
    this.#projectId = projectId;
  }

  /** The picture as an address to show, or null when it cannot be read. */
  get(path: string): Promise<string | null> {
    let found = this.#read.get(path);
    if (!found) {
      found = this.#host.readAsset(this.#projectId, path).then(
        (answer) => ('error' in answer ? null : `data:${answer.mimeType};base64,${answer.base64}`),
        () => null,
      );
      this.#read.set(path, found);
    }
    return found;
  }
}
