// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { AskView } from './ask-view';
import { AgentsView } from './list-view';
import { AgentView } from './page-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'agents.list', title: 'Agents', scope: 'app', component: AgentsView, needs: 'get-agents' },
  { hidden: true, id: 'agents.page', title: 'Agent', scope: 'app', component: AgentView, needs: 'get-agents' },
  { hidden: true, id: 'agents.ask', title: 'Ask an agent', scope: 'app', component: AskView, needs: 'get-agents' },
];
