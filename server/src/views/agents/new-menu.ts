// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New agent", as the desktop's menu: blank, from the catalog, written by a model, imported, or from a template.
import { CATALOG_WORDS } from '@axiboard/shared/agents-catalog-list';
import { NEW_AGENT_WORDS } from '@axiboard/shared/agents-roster-list';
import type { Choice } from '../../ui/contract';
import { attempt } from '../../ui/attempt';
import { ask } from './data';
import { createAgent, type AgentDeps } from './list-actions';

const BLANK = 'blank';
const CATALOG = 'catalog';
const DESCRIBE = 'describe';
const PROJECT = 'project';
const IMPORT = 'import';

interface Template {
  readonly id: string;
  readonly name: string;
  readonly text: string;
}

function choicesOf({ link }: AgentDeps, templates: readonly Template[]): Choice[] {
  const asked = [
    { id: DESCRIBE, title: NEW_AGENT_WORDS.describe },
    { id: PROJECT, title: NEW_AGENT_WORDS.project },
  ];
  return [
    { id: BLANK, title: NEW_AGENT_WORDS.blank },
    { id: CATALOG, title: CATALOG_WORDS.fromCatalog },
    ...(link.has('prepare-agent-learn') ? asked : []),
    ...(link.has('read-agent-import') ? [{ id: IMPORT, title: NEW_AGENT_WORDS.import }] : []),
    ...templates.map(({ id, name, text }) => ({ id: `template:${id}`, title: name, detail: `${NEW_AGENT_WORDS.templates} · ${text}` })),
  ];
}

/** What a choice does but for making an agent here. */
function goes({ navigation }: AgentDeps, picked: string, showCatalog: () => void): boolean {
  if (picked === CATALOG) showCatalog();
  else if (picked === IMPORT) navigation.open('agents.import', {});
  else if (picked === DESCRIBE || picked === PROJECT) navigation.open('agents.learn', { focusOn: { mode: picked } });
  else return false;
  return true;
}

export async function newAgentMenu(deps: AgentDeps, showCatalog: () => void): Promise<void> {
  await attempt(deps.dialogs, async () => {
    // Without the ready ones a blank agent can still be made.
    const templates = await ask(deps.link, 'get-agent-templates').catch(() => []);
    const picked = await deps.dialogs.pick({ title: 'New agent', choices: choicesOf(deps, templates) });
    if (picked === null || goes(deps, picked, showCatalog)) return;
    await createAgent(deps, templates.find((one) => `template:${one.id}` === picked)?.id);
  });
}
