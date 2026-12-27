// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One closed line on the page of an open pull request (GitLab: merge request): how many other open ones change the
// same files, and, opened, which ones and which files. It reads by itself, after the page, and draws nothing while
// there is nothing to say (none shared, the switch off, a failure: main logs it).
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import type { Overlap, Overlaps } from '../../../common/pr-overlap';

export type OverlapAsk = { forge: 'github' | 'gitlab'; remote: string | null | undefined; number: number };

const NONE: Overlaps = { ok: true, items: [], incomplete: false };

const WORDS = { github: { noun: 'pull request', sign: '#' }, gitlab: { noun: 'merge request', sign: '!' } };

/** What was last drawn and whether it was open: a page painted again shows it at once, as it was left. */
const drawn = new Map<string, { found: Overlaps; open: boolean }>();

// Switched off, nothing drawn before may show again: it is dropped, on the pages in sight too. `dropped` counts the
// times, so an answer of before is told apart.
let dropped = 0;
const drop = (): number => dropped;
const pages = new Set<() => void>();
const followed = new WeakSet<object>();

/** Follows the switch, once for each bridge and for as long as the window lives: it may change with no page in sight. */
function followSwitch(): void {
  if (followed.has(window.api) || typeof window.api.onGlobalSettingsChanged !== 'function') return;
  followed.add(window.api);
  window.api.onGlobalSettingsChanged(({ settings }) => {
    if (settings?.overlappingPulls !== false) return;
    drawn.clear();
    dropped += 1;
    pages.forEach((paint) => {
      paint();
    });
  });
}

function watchDrops(paint: () => void): () => void {
  pages.add(paint);
  return () => {
    pages.delete(paint);
  };
}

async function read(projectId: string, folder: string, ask: OverlapAsk): Promise<Overlaps> {
  try {
    const answer = await window.api.getOverlappingPulls(projectId, folder, ask);
    return answer && 'items' in answer ? answer : NONE;
  } catch {
    return NONE;
  }
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

function headline(count: number, noun: string): string {
  const open = plural(count, `open ${noun}`);
  return `${open} ${count === 1 ? 'changes' : 'change'} the same files`;
}

function Item({ item, sign }: Readonly<{ item: Overlap; sign: string }>): ReactElement {
  const name = `${sign}${item.number} ${item.title}`;
  return (
    <div className="pr-overlap-item">
      <button
        type="button"
        className="pr-link-btn"
        onClick={() => {
          void window.api.openExternal(item.url);
        }}
      >
        {name}
      </button>
      <span className="pr-muted">{` · ${plural(item.files.length, 'shared file')}`}</span>
      <ul>
        {item.files.map((path) => (
          <li key={path}>{path}</li>
        ))}
      </ul>
    </div>
  );
}

export function PullOverlap({ projectId, folder, ask }: Readonly<{ projectId: string; folder: string; ask: OverlapAsk }>): ReactElement | null {
  const { forge, remote, number } = ask;
  const key = [projectId, folder, forge, remote, number].join('\n');
  const [answered, setAnswered] = useState<{ key: string; at: number; found: Overlaps } | null>(null);
  const drops = useSyncExternalStore(watchDrops, drop, drop);
  useEffect(() => {
    followSwitch();
    let on = true;
    void read(projectId, folder, { forge, remote, number }).then((found) => {
      drawn.set(key, { found, open: drawn.get(key)?.open ?? false });
      if (on) setAnswered({ key, at: dropped, found });
    });
    return () => {
      on = false;
    };
  }, [key, projectId, folder, forge, remote, number]);
  const found = answered?.key === key && answered.at === drops ? answered.found : drawn.get(key)?.found;
  if (!found?.items.length) return null;
  const { noun, sign } = WORDS[forge];
  const count = found.items.length;
  return (
    <details
      className="pr-status pr-overlap"
      open={drawn.get(key)?.open}
      onToggle={(e) => {
        drawn.set(key, { found, open: e.currentTarget.open });
      }}
    >
      <summary>{headline(count, noun)}</summary>
      {found.items.map((item) => (
        <Item key={item.number} item={item} sign={sign} />
      ))}
      {found.incomplete ? <div className="pr-muted">{`Not every open ${noun} and file was compared.`}</div> : null}
    </details>
  );
}
