// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The model the user's own configuration of OpenCode names. OpenCode thinks
// without that configuration (cli-question.ts); left to itself it would choose
// another model, and with it another company.

import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as jsonc from 'jsonc-parser';
import { MODEL_NAME, PROVIDER_MODEL } from '../../../shared/src/settings-work';
import { fieldsOf } from '../../common/unknown-values';

async function namedIn(file: string): Promise<string> {
  const text = await readFile(file, 'utf8').catch(() => '');
  const { model } = fieldsOf(jsonc.parse(text, [], { allowTrailingComma: true }));
  return typeof model === 'string' && MODEL_NAME.test(model) && PROVIDER_MODEL.test(model) ? model : '';
}

/** `provider/model`, or '' where none is named; `env` is what OpenCode would be started with. The last file that names one wins, as in OpenCode. */
export async function opencodeModel(env: NodeJS.ProcessEnv): Promise<string> {
  const folder = join(env.XDG_CONFIG_HOME ?? join(env.HOME ?? env.USERPROFILE ?? homedir(), '.config'), 'opencode');
  const files = [join(folder, 'opencode.json'), join(folder, 'opencode.jsonc'), ...(env.OPENCODE_CONFIG ? [env.OPENCODE_CONFIG] : [])];
  return (await Promise.all(files.map(namedIn))).findLast(Boolean) ?? '';
}
