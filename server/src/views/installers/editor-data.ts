// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Adding and editing an installer, which only the computer may do (src/main/installers/ipc.ts, 'save-installer').
import type { Link } from '../../link/link';
import type { FormValues } from '../../ui/form-model';

/** What the computer is given of an entry (src/common/installers/model.ts, which checks it). */
export interface InstallerInput {
  readonly url: string;
  readonly description: string;
  readonly category: string;
}

declare module '../../link/computer-methods' {
  interface ComputerMethods {
    'save-installer': (id: string | null, fields: InstallerInput) => unknown;
  }
}

export const inputOf = (values: FormValues): InstallerInput => ({ url: String(values['url']), description: String(values['description']), category: String(values['category']) });

/** Why the computer did not take it, from its answer; null when it did. */
function refusalOf(answer: unknown): string | null {
  if (typeof answer !== 'object' || answer === null || !('error' in answer)) return null;
  return String(answer.error);
}

/** Saves a new entry (`id` null) or a change of one. */
export async function saveInstaller(link: Link, id: string | null, fields: InstallerInput): Promise<void> {
  const why = refusalOf(await link.computer('save-installer', id, fields));
  if (why !== null) throw new Error(why);
}
