// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application: the version, the source code and the licences of the app and of the software in it.
import { SOURCE_ADDRESS } from '@axiboard/shared/update-text';
import type { Link } from '../../link/link';
import type { Choice } from '../../ui/contract';
import { isList, isRecord } from './guards';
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

const isDocument = (value: unknown): value is LicenceDocument => isRecord(value) && typeof value.id === 'string' && typeof value.title === 'string' && (value.kind === 'text' || value.kind === 'page') && typeof value.available === 'boolean';

function answerOf(value: unknown): { text: string } | { error: string } {
  if (isRecord(value) && typeof value.text === 'string') return { text: value.text };
  return { error: isRecord(value) && typeof value.error === 'string' ? value.error : 'This document cannot be read.' };
}

/** The engine's licence documents, by the two methods that only the computer has. */
export function licenceDocuments(link: Link): LicenceDocuments {
  return {
    list: async () => {
      const documents = await link.computer('license-documents-list');
      return isList(documents) ? documents.filter(isDocument) : [];
    },
    read: async (id) => answerOf(await link.computer('license-documents-read', id)),
  };
}

export const LICENCES_INTRO = 'The licence of Axiboard and of the software in it.';

const row = (id: string, title: string, rest: Pick<SettingRow, 'section' | 'kind' | 'value' | 'help' | 'opens'>): SettingRow => ({ id, tab: 'application', title, ...rest });

export const licenceRows = (): SettingRow[] => [row('licenses', 'Licenses', { section: 'About & licenses', kind: 'open', value: '', help: 'The licence of Axiboard and of the software it ships.', opens: 'settings.licences' })];

/** The version in use, where the engine says nothing of its updates. */
export const versionRow = (version: string | null | undefined): SettingRow => row('version', 'Version', { section: 'Updates', kind: 'info', value: version ? `v${version}` : 'unknown', help: '' });

export const sourceRow = (): SettingRow => row('source', 'Source code', { section: 'Updates', kind: 'info', value: SOURCE_ADDRESS, help: 'Axiboard on GitHub: the code, the releases and the issues.' });

export function licenceChoices(documents: readonly LicenceDocument[]): Choice[] {
  return documents.filter(({ kind }) => kind === 'text').map(({ id, title, available }) => ({ id, title, disabled: !available }));
}

/** The whole text of a document, or why it cannot be shown. */
export async function licenceText(documents: LicenceDocuments, id: string): Promise<string> {
  const answer = await documents.read(id);
  return 'text' in answer ? answer.text : answer.error;
}
