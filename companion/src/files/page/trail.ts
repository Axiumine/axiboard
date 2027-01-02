// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the user went from an HTML file: its pages, one after the other, and back.
import { useState } from 'react';
import { Alert } from 'react-native';

import { request } from '@/store/connection';
import { isPage } from './assets';

/** What a page kept in its storage, which goes on with the next one. */
export type Stores = { local: Record<string, string>; session: Record<string, string> };
export type Stop = { path: string; hash: string; html: string };

const NO_STORES: Stores = { local: {}, session: {} };

async function readPage(root: string, path: string): Promise<string | null> {
  const file = await request('read-project-file', [root, path]).catch(() => null);
  return file?.ok && typeof file.content === 'string' ? file.content : null;
}

export function useTrail({ root, path, html }: { root: string | null; path: string; html: string }) {
  const [stops, setStops] = useState<Stop[]>([]);
  // 0 is the file itself, which is read again when it changes.
  const [at, setAt] = useState(0);
  const [stores, setStores] = useState(NO_STORES);
  const stop: Stop = at ? stops[at - 1]! : { path, hash: '', html };

  /** Another page of the project; a path that names a folder is its index. */
  const go = async (to: string, hash: string, kept?: Stores) => {
    if (!root) return;
    const page = to === '' || to.endsWith('/') ? `${to}index.html` : to;
    const found = isPage(page) ? await readPage(root, page) : null;
    if (found === null) {
      Alert.alert('That page cannot be shown', `${page} is not a page of this project.`);
      return;
    }
    if (kept) setStores(kept);
    setStops((now) => [...now.slice(0, at), { path: page, hash, html: found }]);
    setAt(at + 1);
  };
  return { stop, at, stores, go, back: at > 0 ? () => setAt(at - 1) : null, forward: at < stops.length ? () => setAt(at + 1) : null, home: at > 0 ? () => setAt(0) : null };
}
