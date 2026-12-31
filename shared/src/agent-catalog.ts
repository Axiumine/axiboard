// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The catalog of ready agents that comes with the app (templates/agent-catalog): what a list and a page show of one
// before it is anybody's. An agent of it becomes a profile, with its skills, when the user calls it or changes it.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.

import type { AgentSkillFile } from './agent-knowledge';
import type { AgentColor, AgentIcon } from './agent-profile';

interface CatalogArea {
  id: string;
  name: string;
}

/** An agent as the list shows it. */
interface CatalogAgentRow {
  id: string;
  name: string;
  role: string;
  /** The id of its area. */
  area: string;
  icon: AgentIcon;
  color: AgentColor;
  /** The names of the skills it comes with. */
  skills: string[];
}

/** A skill of the catalog, without its texts. */
interface CatalogSkill {
  name: string;
  description: string;
  /** The page it was taken from, at the commit that was read; '' for one written for Axiboard. */
  source: string;
  license: string;
  files: AgentSkillFile[];
}

/** An agent as its page shows it. */
interface CatalogAgent extends CatalogAgentRow {
  instructions: string;
  skillDetails: CatalogSkill[];
  /** The page its instructions were taken from; '' for one written for Axiboard. */
  source: string;
  license: string;
}

interface AgentCatalogList {
  areas: CatalogArea[];
  agents: CatalogAgentRow[];
}

/** An agent of the catalog that is no profile yet, where a profile's id is expected: `catalog:financial-analyst`. */
const CATALOG_PREFIX = 'catalog:';

const catalogRef = (id: string): string => `${CATALOG_PREFIX}${id}`;

/** The catalog's id in such a reference, or null for the id of a profile. */
const catalogIdOf = (ref: string): string | null => (ref.startsWith(CATALOG_PREFIX) ? ref.slice(CATALOG_PREFIX.length) : null);

export type { CatalogArea, CatalogAgentRow, CatalogSkill, CatalogAgent, AgentCatalogList };

export { CATALOG_PREFIX, catalogRef, catalogIdOf };
