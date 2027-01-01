// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { CatalogView } from '../agent-setup/catalog-view';
import { ChangesView } from './changes-view';
import { HandoffView } from './handoff-view';
import { InterfaceView } from './interface-view';
import { SessionsView } from './list-view';
import { SessionFront } from './session-front';
import { SessionHeader } from './session-header';
import { NewSessionView } from './new-view';
import { BriefView, NoteView } from './note-view';
import { ProjectsView } from './projects-view';
import { SquadView } from './squad-view';
import { StartView } from './start-view';
import { SessionPage } from './stopped-bar';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'sessions.projects', title: 'Projects', scope: 'app', component: ProjectsView, needs: 'get-project-tree' },
  { id: 'sessions.list', title: 'Sessions', scope: 'app', component: SessionsView, needs: 'get-projects', front: SessionFront },
  { id: 'sessions.project', title: 'Sessions', scope: 'project', component: SessionsView, needs: 'get-projects' },
  { id: 'sessions.chat', title: 'Chat', scope: 'session', component: SessionPage, header: SessionHeader, needs: 'read-session-entries' },
  // The catalog of a session that is in no project: 'agent-setup.catalog' is a tab of a project.
  { id: 'sessions.commands', title: 'Commands', scope: 'session', component: CatalogView, needs: 'get-command-catalog', hidden: true },
  { id: 'sessions.interface', title: 'Shown interface', scope: 'session', component: InterfaceView, hidden: true },
  { id: 'sessions.changes', title: 'Changes it made', scope: 'session', component: ChangesView, needs: 'get-session-changes' },
  { id: 'sessions.handoff', title: 'Continue in…', scope: 'session', component: HandoffView, needs: 'continue-session' },
  { id: 'sessions.new', title: 'New session', titleAt: ({ focusOn }) => (focusOn?.['resume'] ? 'Resume' : 'New session'), scope: 'app', component: NewSessionView, needs: 'launch-session' },
  { id: 'sessions.squad', title: 'New squad', scope: 'project', component: SquadView, needs: 'start-squad' },
  { id: 'sessions.note', title: 'Note', scope: 'project', component: NoteView, needs: 'read-project-file' },
  { id: 'sessions.brief', title: 'Brief', scope: 'project', component: BriefView, needs: 'save-project-brief' },
  // The desktop's start page: the program opens on it when it kept no last place (ui/last-place.ts).
  { id: 'sessions.start', title: 'Start', scope: 'app', component: StartView, needs: 'get-projects' },
];
