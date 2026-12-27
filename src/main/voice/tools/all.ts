// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every tool of the voice's model, put together with the app.

import type { ExternalSources } from '../../external/client-view';
import { shortName } from '../../manage/confirm-text';
import type { WithSendNow } from '../../send-now';
import { refuse } from '../../session-control-messages';
import type { Found } from '../conversation';
import type { Finder } from '../find';
import type { VoiceSessions } from '../voice-sessions';
import { hereTools, type HereDeps } from './here';
import type { VoiceTool } from './kit';
import { Named, type NamedDeps } from './named';
import { noteTool } from './note';
import { planTools } from './plan';
import { readFileTool } from './read-file';
import { recorder } from './record';
import { readTools } from './reads';
import { sessionTools, type SessionToolsDeps } from './sessions';
import { startTool } from './start';
import { watchTool } from './watch';

export interface VoiceToolsDeps extends Pick<HereDeps, 'commands' | 'putInSession'>, Pick<SessionToolsDeps, 'inTheWay'>, Pick<NamedDeps, 'inFront'> {
  sources: ExternalSources;
  finder: Pick<Finder, 'find' | 'projects'>;
  sessions: Pick<VoiceSessions, 'withTask' | 'empty'>;
  delivery: WithSendNow;
}

export function createVoiceTools(deps: VoiceToolsDeps): VoiceTool[] {
  const { sources, finder, inFront } = deps;
  const { host, core } = sources;
  const { db, projects } = host;
  const projectWith = (id: string) => projects.listProjects().find((project) => project.id === id) ?? refuse('That project is not there any more.');
  const projectOf = (sessionId: string) => core.placeOf(sessionId, db.getCachedSessionInfo(sessionId)?.projectPath).project ?? null;
  const titleOf = (id: string): string => db.getMeta(id)?.name ?? db.getCachedSessionInfo(id)?.aiTitle ?? 'the session in front';
  const nameOf = ({ kind, id }: Found): string => shortName(kind === 'project' ? projectWith(id).name : titleOf(id));
  const rootOf = (id: string): string => projectWith(id).root;
  const foldersOf = (id: string | null): string[] => (id === null ? projects.listProjects().flatMap((project) => foldersOf(project.id)) : [rootOf(id), ...projects.listProjectFolders(id).map(({ path }) => path)]);
  const record = recorder(() => host.app.changes(), projectOf);
  const named = new Named({ finder, inFront, nameOf });
  return [
    ...hereTools({ ...deps, named, record }),
    ...readTools({ sources, named }),
    ...planTools({ named, plans: host.plans, changes: () => host.app.changes() }),
    readFileTool({ named, foldersOf }),
    startTool({ ...deps, named }),
    ...sessionTools({ ...deps, named, core, projectOf, record }),
    watchTool({ named, live: core.live, notify: host.notify, log: host.log, record }),
    noteTool({ named, rootOf, record }),
  ];
}
