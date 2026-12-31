// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette's Start a session…: in the project the user is in, a second choice of the CLIs that are on (Settings ›
// CLIs & sessions), then of the model, and the session starts as a new one of the project starts, with that CLI and that model.
import { fieldsOf, isList } from '../../../common/unknown-values';
import { launchNewSession } from '../../app/shell/open-session';
import { resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { projectHelpers } from '../projects/helpers-island';
import type { PProject } from '../projects/types';
import type { PaletteCommand } from './palette-commands';

/** The models Claude Code's own field suggests (shared/src/session-config.ts). */
const CLAUDE_MODELS = ['fable', 'opus', 'sonnet'];
/** A model of a CLI, and the setting of the session it goes in. */
interface Model {
  id: string;
  label: string;
  setting: string;
}

async function start(project: PProject, runtime: string, model: Model | null): Promise<unknown> {
  const target = projectHelpers().launchTargetFor(project, null);
  const options = await resolveDefaultSessionOptions(target);
  return launchNewSession(target, { ...options, runtime, ...(model ? { [model.setting]: model.id } : {}) });
}

/** The models offered for a CLI: Claude's suggestions, Codex's catalog, none for the others (their default). */
async function modelsOf(runtime: string): Promise<Model[]> {
  if (runtime === 'claude') return CLAUDE_MODELS.map((id) => ({ id, label: id, setting: 'model' }));
  if (runtime !== 'codex') return [];
  const catalog = await window.api.getCodexModels();
  return (isList(catalog) ? catalog.map(fieldsOf) : []).filter((entry) => entry.visible !== false && typeof entry.slug === 'string').map((entry) => ({ id: String(entry.slug), label: typeof entry.label === 'string' ? entry.label : String(entry.slug), setting: 'codexModel' }));
}

function cliChoice(project: PProject, id: string, label: string): PaletteCommand {
  return {
    id: `session:start:${id}`,
    label,
    group: 'CLI',
    keys: '',
    transient: true,
    run: () => start(project, id, null),
    choices: async () =>
      (await modelsOf(id)).map((model) => ({
        id: `session:start:${id}:${model.id}`,
        label: model.label,
        group: 'Model',
        keys: '',
        transient: true,
        run: () => start(project, id, model),
      })),
  };
}

export function sessionCommands(project: PProject | null): PaletteCommand[] {
  if (!project) return [];
  return [
    {
      id: 'session:start',
      label: 'Start a session…',
      group: 'New',
      keys: '',
      run: () => undefined,
      choices: async () => {
        const harnesses = await window.api.getHarnesses();
        return (isList(harnesses) ? harnesses.map(fieldsOf) : []).filter((cli) => cli.enabled !== false && typeof cli.id === 'string').map((cli) => cliChoice(project, String(cli.id), typeof cli.label === 'string' ? cli.label : String(cli.id)));
      },
    },
  ];
}
