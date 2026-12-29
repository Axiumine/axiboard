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

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isDocument = (value: unknown): value is LicenceDocument => isRecord(value) && typeof value['id'] === 'string' && typeof value['title'] === 'string' && (value['kind'] === 'text' || value['kind'] === 'page') && typeof value['available'] === 'boolean';

const textAnswer = (value: unknown): { text: string } | { error: string } => {
  if (isRecord(value) && typeof value['text'] === 'string') return { text: value['text'] };
  return { error: isRecord(value) && typeof value['error'] === 'string' ? value['error'] : 'This document cannot be read.' };
};

/** The engine's licence documents. */
export function licenceDocuments(link: Link): LicenceDocuments {
  return {
    list: async () => {
      const listed = await link.computer('license-documents-list');
      return Array.isArray(listed) ? listed.filter(isDocument) : [];
    },
    read: async (id) => textAnswer(await link.computer('license-documents-read', id)),
  };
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
