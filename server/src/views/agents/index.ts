// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { AgentsSettingsView } from './agents-settings-view';
import { AskView } from './ask-view';
import { BranchView } from './branch-view';
import { CatalogAgentView } from './catalog-view';
import { DuelStartView } from './duel-start-view';
import { DuelView } from './duel-view';
import { AgentExportView } from './export-view';
import { AgentImportView } from './import-view';
import { LearnFront } from './learn-front';
import { LearnView } from './learn-view';
import { RepositoryLookView } from './repository-look-view';
import { RepositoryShareView } from './repository-share-view';
import { AgentsView } from './list-view';
import { AgentView } from './page-view';
import { ReviewView } from './review-view';
import { SquadEditorView } from './squad-editor-view';
import { WhoView } from './who-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'agents.list', title: 'Agents', scope: 'app', component: AgentsView, needs: 'get-agents' },
  { hidden: true, id: 'agents.page', title: 'Agent', scope: 'app', component: AgentView, needs: 'get-agents' },
  { hidden: true, id: 'agents.ask', title: 'Ask an agent', scope: 'app', component: AskView, needs: 'get-agents' },
  { hidden: true, id: 'agents.branch', title: 'Branch checks', scope: 'session', component: BranchView, needs: 'get-branch-report' },
  { hidden: true, id: 'agents.review', title: 'Ask a review', scope: 'session', component: ReviewView, needs: 'preview-agent-review' },
  { hidden: true, id: 'agents.duel', title: 'Compare the two tries', scope: 'session', component: DuelView, needs: 'get-agent-duel' },
  { hidden: true, id: 'agents.duel-start', title: 'Try with two agents', scope: 'project', component: DuelStartView, needs: 'start-agent-duel' },
  { hidden: true, id: 'agents.who', title: 'Who changed it', scope: 'app', component: WhoView, needs: 'get-file-sessions' },
  { id: 'agents.settings', title: 'Agents & Squads', scope: 'app', component: AgentsSettingsView, needs: 'get-agents' },
  { hidden: true, id: 'agents.catalog', title: 'Ready agent', scope: 'app', component: CatalogAgentView, needs: 'get-catalog-agent' },
  { hidden: true, id: 'agents.squad', title: 'Squad', scope: 'app', component: SquadEditorView, needs: 'save-agent-squad' },
  { hidden: true, id: 'agents.export', title: 'Export agent', scope: 'app', component: AgentExportView, needs: 'preview-agent-export' },
  { hidden: true, id: 'agents.import', title: 'Import agent', scope: 'app', component: AgentImportView, needs: 'read-agent-import' },
  { hidden: true, id: 'agents.learn', title: 'Learn', scope: 'app', component: LearnView, needs: 'prepare-agent-learn', front: LearnFront },
  { hidden: true, id: 'agents.look', title: 'From a repository', scope: 'app', component: RepositoryLookView, needs: 'get-agents' },
  { hidden: true, id: 'agents.share', title: 'Share in a repository', scope: 'app', component: RepositoryShareView, needs: 'get-agents' },
];
