// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An author's avatar in the Git Graph (D2b): the component of render.ts's
// gitGraphAvatarHtml. The rows and the details draw one per author before its
// URL is known (a placeholder with the initial); when the URL arrives
// (gitGraphQueueAvatarFetch puts it in state.avatarCache and calls
// gitGraphAvatarArrived), every avatar of that email on screen redraws itself,
// as the legacy tab swapped each placeholder's outerHTML in place.
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

/** What an avatar reads: the tab state's cache of URLs by lower-cased email. */
export interface GgAvatarSource {
  avatarCache?: Map<string, unknown> | null;
}

const listeners = new Map<string, Set<() => void>>();

function subscribe(key: string, listener: () => void): () => void {
  let set = listeners.get(key);
  if (!set) { set = new Set(); listeners.set(key, set); }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (!set.size) listeners.delete(key);
  };
}

/** The avatars of `email` on screen redraw with what the cache now holds, before this returns. */
export function gitGraphAvatarArrived(email: string): void {
  const set = listeners.get((email || '').trim().toLowerCase());
  if (!set || !set.size) return;
  flushSync(() => { for (const listener of [...set]) listener(); });
}

function cachedUrl(source: GgAvatarSource | null | undefined, key: string): string | null {
  const cache = source && source.avatarCache;
  return cache && cache.has(key) ? (cache.get(key) as string | null) : null;
}

/**
 * `<img class="gg-avatar">` once the URL is known, else the placeholder with
 * the initial. `url` is what the caller knew when drawing; `source` (the tab
 * state) is where a URL that arrives later is read.
 */
export function GitGraphAvatar({ email, url, size = 16, source }: { email: string | null | undefined; url?: string | null; size?: number; source?: GgAvatarSource | null }) {
  const key = (email || '').trim().toLowerCase();
  const read = () => cachedUrl(source, key);
  const live = useSyncExternalStore((listener) => subscribe(key, listener), read, read);
  const src = live || url || null;
  if (src) return <img className="gg-avatar" data-gg-avatar-email={key} src={src} width={size} height={size} alt="" />;
  const initial = (email || '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <span
      className="gg-avatar gg-avatar-placeholder"
      data-gg-avatar-email={key}
      style={{ width: `${size}px`, height: `${size}px`, lineHeight: `${size}px`, fontSize: `${Math.max(8, size - 6)}px` }}
    >{initial}</span>
  );
}
