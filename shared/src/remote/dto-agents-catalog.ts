// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The texts of the catalog's skills and of the files a skill brings (the desktop's src/main/agents/catalog-ipc.ts). The
// catalog itself is in ../agent-catalog.ts.

import type { CatalogSkill } from '../agent-catalog';

/** A skill of the catalog with the text of its SKILL.md. */
export interface CatalogSkillText extends CatalogSkill {
  body: string;
}

export interface AgentText {
  text: string;
}
