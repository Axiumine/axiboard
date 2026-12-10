// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's installation: installKnowledgeIsland() registers the views this folder draws (the Lens;
// the other views register themselves with registerKnowledgeView) and listens to the main process's
// knowledge-changed events, as the legacy file did when it loaded. (The names the legacy pages called, which the
// tests still drive the page by, are testing/page-names/views/knowledge/island.ts.)
import { KnowledgeAdr } from './adr';
import { KnowledgeCompare } from './compare';
import { KnowledgeCoverage } from './coverage';
import { knOpenSymbolPanel } from './explore-state';
import { KnowledgeImpact } from './impact';
import { KnowledgeQuery } from './query';
import { KnowledgeSearch } from './search';
import { KnowledgeTrace } from './trace';
import './KnowledgeTab';
import { KnowledgeLens } from './lens';
import { registerKnowledgeView } from './registry';
import { knSubscribeChanges, setKnSymbolPanel } from './state';

export function installKnowledgeIsland(): void {
  // In the order the legacy files loaded: the explore views, the analysis views, the Lens.
  registerKnowledgeView('search', KnowledgeSearch);
  registerKnowledgeView('trace', KnowledgeTrace);
  registerKnowledgeView('impact', KnowledgeImpact);
  registerKnowledgeView('query', KnowledgeQuery);
  registerKnowledgeView('adr', KnowledgeAdr);
  registerKnowledgeView('coverage', KnowledgeCoverage);
  registerKnowledgeView('compare', KnowledgeCompare);
  registerKnowledgeView('lens', KnowledgeLens);
  setKnSymbolPanel(knOpenSymbolPanel);
  knSubscribeChanges();
}
