// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sources the widgets on screen need, as React reads them (source-store.ts says when each is asked for).
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SourceName } from '../../../../shared/src/overview/sources';
import type { WidgetInput } from '../../../../shared/src/overview/widget';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { sourcesOf } from './source-store';

const MINUTE = 60_000;

/** Every answer this window has of the project, while it keeps up to date the ones in `names`: those of what the caller has on screen. */
export function useSources(projectId: string, names: readonly SourceName[]): WidgetInput['sources'] {
  const [store] = useState(() => sourcesOf(projectId));
  const [viewer] = useState(() => Symbol('viewer'));
  const answers = useSyncExternalStore(store.subscribe, store.answers, store.answers);
  useEffect(() => {
    const onVisibility = (): void => { if (document.visibilityState === 'visible') store.back(); };
    document.addEventListener('visibilitychange', onVisibility);
    const timer = setInterval(() => store.tick(), MINUTE);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(timer);
      store.leave(viewer);
    };
  }, [store, viewer]);
  useEffect(() => { store.show(viewer, names); }, [store, viewer, names]);
  useIpcEvent(optionalApi()?.onOverviewSourceChanged, (changed, sources) => { if (changed === null || changed === projectId) store.changed(sources); });
  return answers;
}

/** Reads these sources of a project again now; it ends when their answers are on screen. */
export async function readSourcesAgain(projectId: string, names: readonly SourceName[]): Promise<void> {
  await sourcesOf(projectId).readAgain(names);
}
