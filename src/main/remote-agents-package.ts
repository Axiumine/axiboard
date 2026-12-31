// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Export and import of agents for a paired device. The window picks a folder or a file with a dialog of the computer; a
// device names one it chose with its folder list (any folder of the computer, as the dialog), or sends the text of a
// subagent file it has. The reads, the limits, the masks and the writes are the engine's (agents/agent-package-service.ts).

import fs from 'node:fs';
import path from 'node:path';
import { messageOf } from '../common/unknown-values';
import type { AgentPackages } from './agents/agent-package-service';
import { allow } from './remote-api';
import type { AgentExportScope } from '../../shared/src/remote/dto-agents-package';
import { isExportScope, isHash, isId, isImportPath, isImportText, isOptionalBool, isPath } from './remote-agents-checks';
import { folderAnswers } from './remote-folder-probe';
import { Refusal } from './session-control-messages';

type Packages = Pick<AgentPackages, 'readChosen' | 'readText' | 'shown' | 'save'>;

let bound: Packages | null = null;

/** Gives the methods the engine (app/agent-package-wiring.ts). */
export function bindRemoteAgentPackages(packages: Packages): void {
  bound = packages;
}

/** As the window's handlers answer: a refusal, or a failure, is `{ error }`. */
async function answered<T>(run: (packages: Packages) => T | Promise<T>): Promise<T | { error: string }> {
  try {
    if (!bound) throw new Refusal('The agents are not ready on this computer yet.');
    return await run(bound);
  } catch (err) {
    return { error: messageOf(err) };
  }
}

/** A folder is read on the main thread only once it answered off it. */
async function mustAnswer(folder: string): Promise<void> {
  if (!(await folderAnswers(folder))) throw new Refusal('This folder is not answering: is its drive or server connected?');
}

const readPath = (_client: unknown, { kind, path: chosen }: { kind: 'folder' | 'file'; path: string }) =>
  answered(async (packages) => {
    await mustAnswer(kind === 'folder' ? chosen : path.dirname(chosen));
    return packages.readChosen(kind, chosen);
  });

const readText = (_client: unknown, { name, text }: { name: string; text: string }) => answered((packages) => packages.readText(name, text));

const save = (_client: unknown, id: string, ...[scope, hash, folder]: [AgentExportScope, string, string]) =>
  answered(async (packages) => {
    await mustAnswer(folder);
    if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Refusal('Choose a folder that is there.');
    return { ok: true, folder: packages.save(folder, packages.shown(id, scope, hash)) };
  });

allow('preview-agent-export', [isId, isExportScope]);
allow('save-agent-export-to', [isId, isExportScope, isHash, isPath], { run: save });
allow('read-agent-import', [isImportPath], { run: readPath });
allow('read-agent-import-text', [isImportText], { run: readText });
allow('get-importable-subagents', [isId]);
allow('read-importable-subagent', [isPath]);
allow('import-agent', [isId, isOptionalBool]);
