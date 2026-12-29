// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { GraphView } from './graph-view';
import { LanguagesView } from './languages-view';
import { ProgramView } from './program-view';
import { SymbolView } from './symbol-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'knowledge.graph', title: 'Node Knowledge', scope: 'project', component: GraphView, needs: 'get-knowledge-status' },
  { id: 'knowledge.symbol', title: 'Symbol', scope: 'project', component: SymbolView, needs: 'knowledge-query' },
  { id: 'knowledge.language-servers', title: 'Language servers', scope: 'project', component: LanguagesView, needs: 'lsp-project-servers' },
  { id: 'knowledge.program', title: 'codebase-memory-mcp', scope: 'app', component: ProgramView, needs: 'get-knowledge-binary' },
];
