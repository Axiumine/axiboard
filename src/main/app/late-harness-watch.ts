// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A CLI whose database (OpenCode) or sessions folder (Codex) is not there when the watchers start, as before its first
// run, is looked for until it is: harness-watchers.ts watches only what exists. Then the watchers start again and what
// the CLI already wrote is read, since no event comes for it.

import type { HarnessWatchersDeps, WatchedHarness } from './harness-watchers';
import { attempt } from './steps';

/** How often a missing CLI is looked for. */
const LOOK_MS = 5000;

type LateHarness = WatchedHarness & { available(): boolean };

/** What the watchers already get, and two things more. */
type LateHarnessDeps = Pick<HarnessWatchersDeps, 'harnessEnabled' | 'hasPendingLaunches' | 'resolvePendingLaunches' | 'pendingLaunchTags' | 'sessionCache' | 'refreshFolder' | 'refreshHarnessTitles' | 'notifyRendererProjectsChanged' | 'log' | 'setTimeout' | 'clearTimeout'> & {
  allHarnesses: () => LateHarness[];
  emit: (channel: string) => void;
};

interface Watchers {
  startHarnessWatchers: () => void;
  stopHarnessWatchers: () => void;
}

/** The sessions written before the CLI was watched: a launch that waits for its id gets it, and the lists show them. */
function catchUp(deps: LateHarnessDeps, harness: LateHarness): void {
  const folders = deps.sessionCache.changedFolders(harness);
  if (deps.hasPendingLaunches()) {
    if (harness.watchPaths) deps.resolvePendingLaunches(deps.pendingLaunchTags(harness), harness.id);
    else {
      const { folderPrefix } = harness;
      deps.resolvePendingLaunches(folders.flatMap((folder) => harness.listTranscripts(harness.folderPath(folder.slice(String(folderPrefix).length)))));
    }
  }
  for (const folder of folders) deps.refreshFolder(folder);
  deps.refreshHarnessTitles(harness);
}

/** The watchers `create` makes, which also come to watch a CLI that appears later. `get` is read at each use. */
export function watchLateHarnesses<D>(create: (get: () => D) => Watchers, get: () => D & LateHarnessDeps): Watchers {
  const watchers = create(get);
  let timer: unknown = null;

  function waitFor(missing: LateHarness[]): void {
    if (!missing.length) return;
    timer = get().setTimeout(() => {
      let still = missing;
      attempt(get().log, 'harness-watch', 'the look for a new CLI', () => {
        still = look(missing);
      });
      waitFor(still);
    }, LOOK_MS);
  }

  /** Starts to watch those that are there now; answers those that are not. */
  function look(missing: LateHarness[]): LateHarness[] {
    const born = missing.filter((harness) => harness.available());
    if (!born.length) return missing;
    const deps = get();
    watchers.stopHarnessWatchers();
    watchers.startHarnessWatchers();
    for (const harness of born) catchUp(deps, harness);
    deps.notifyRendererProjectsChanged('sessions');
    deps.emit('harnesses-changed');
    return missing.filter((harness) => !born.includes(harness));
  }

  return {
    startHarnessWatchers(): void {
      watchers.startHarnessWatchers();
      const { allHarnesses, harnessEnabled } = get();
      waitFor(allHarnesses().filter((harness) => harness.folderPrefix && harnessEnabled(harness.id) && !harness.available()));
    },
    stopHarnessWatchers(): void {
      if (timer) get().clearTimeout(timer);
      timer = null;
      watchers.stopHarnessWatchers();
    },
  };
}
