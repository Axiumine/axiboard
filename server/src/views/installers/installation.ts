// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation: the parts, one check each, and what each row says while the answers come.
import { copyText, notChecked, partStateText, summaryOfParts, type InstallationPart, type InstallationRow } from '@axiboard/shared/installation';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import { messageOf } from '../../ui/hooks';
import type { ListRow } from '../../ui/list';

export interface PartNow {
  readonly part: InstallationPart;
  /** What the computer said of it last. */
  readonly row: InstallationRow | undefined;
  readonly isWaiting: boolean;
}

export interface InstallationNow {
  readonly parts: readonly PartNow[];
  readonly problem: string | null;
}

export type PartAnswer = { readonly id: string; readonly row: InstallationRow } | { readonly id: string; readonly problem: string };

export async function readParts(link: Link): Promise<InstallationPart[]> {
  const answer = await act(link, 'get-installation-parts');
  if (!Array.isArray(answer)) throw new Error('This computer cannot check itself.');
  return answer;
}

async function checkPart(link: Link, id: string): Promise<InstallationRow> {
  const answer = await act(link, 'check-installation-part', id);
  if (!('state' in answer)) throw new Error('This part cannot be checked.');
  return answer;
}

/** Every part being asked again; what was said of each stays until its new answer. */
export function startChecking(parts: readonly InstallationPart[], before: InstallationNow | null): InstallationNow {
  const rows = new Map(before?.parts.map(({ part, row }) => [part.id, row]));
  return { parts: parts.map((part) => ({ part, row: rows.get(part.id), isWaiting: true })), problem: null };
}

export function withAnswer(now: InstallationNow, answer: PartAnswer): InstallationNow {
  const parts = now.parts.map((one) => (one.part.id === answer.id ? { part: one.part, row: 'row' in answer ? answer.row : one.row, isWaiting: false } : one));
  return { parts, problem: 'problem' in answer ? answer.problem : now.problem };
}

/** Asks for every part at once (the computer checks a few at a time) and tells each answer as it comes. */
export function checkAll(link: Link, parts: readonly InstallationPart[], tell: (answer: PartAnswer) => void): void {
  for (const { id } of parts) {
    checkPart(link, id).then(
      (row) => tell({ id, row }),
      (error: unknown) => tell({ id, problem: messageOf(error) }),
    );
  }
}

export const installationHead = ({ parts, problem }: InstallationNow): string => (problem === null ? summaryOfParts(parts) : notChecked(problem));

/** How a part reads in the list: its state in words and which copy it is. */
export function installationRow({ part, row, isWaiting }: PartNow): ListRow {
  const copy = row ? copyText(row) : '';
  return { title: part.label, detail: [partStateText(row, isWaiting), copy].filter(Boolean).join(' · ') };
}
