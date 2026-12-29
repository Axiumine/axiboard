// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › About: the version, the source code and the licences of the app and of the software in it.
import { SOURCE_ADDRESS } from '@axiboard/shared/update-text';
import type { Link } from '../../link/link';
import type { Choice } from '../../ui/contract';
import type { SettingRow } from './rows';

/** A document of the licences, as the engine lists it (src/main/license-documents.ts). */
export interface LicenceDocument {
  readonly id: string;
  readonly title: string;
  /** 'page' is a web page, which a terminal does not show. */
  readonly kind: 'text' | 'page';
  readonly available: boolean;
}

/** Where the licences come from: only the computer has them. */
export interface LicenceDocuments {
  list(): Promise<readonly LicenceDocument[]>;
  read(id: string): Promise<{ text: string } | { error: string }>;
}

/**
 * The engine's licence documents. computer-methods.ts does not list their two channels yet: until it does, they are
 * called without their types here, and nowhere else.
 */
export function licenceDocuments(link: Link): LicenceDocuments {
  const engine = link as unknown as { computer(method: string, ...params: string[]): Promise<never> };
  return { list: () => engine.computer('license-documents-list'), read: (id) => engine.computer('license-documents-read', id) };
}

export const LICENCES_INTRO = 'The licence of Axiboard and of the software in it.';

export function aboutRows(version: string | null): SettingRow[] {
  const row = (id: string, title: string, rest: Pick<SettingRow, 'kind' | 'value' | 'help' | 'opens'>): SettingRow => ({ id, tab: 'about', section: 'About', title, ...rest });
  return [
    row('version', 'Axiboard', { kind: 'info', value: version ? `version ${version}` : 'unknown', help: '' }),
    row('source', 'Source code', { kind: 'info', value: SOURCE_ADDRESS, help: '' }),
    row('licenses', 'Licenses', { kind: 'open', value: '', help: 'The licence of the app and of the software in it', opens: 'settings.licences' }),
  ];
}

export function licenceChoices(documents: readonly LicenceDocument[]): Choice[] {
  return documents.filter(({ kind }) => kind === 'text').map(({ id, title, available }) => ({ id, title, disabled: !available }));
}

/** The whole text of a document, or why it cannot be shown. */
export async function licenceText(documents: LicenceDocuments, id: string): Promise<string> {
  const answer = await documents.read(id);
  return 'text' in answer ? answer.text : answer.error;
}
