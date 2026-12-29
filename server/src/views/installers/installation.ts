// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of the installation: the parts, one check each, and what each row says while the answers come.
import { copyText, notChecked, partStateText, summaryOfParts, type InstallationPart, type InstallationRow } from '@axiboard/shared/installation';
import type { Choice } from '../../ui/contract';
import type { Link } from '../../link/link';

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
  const answer = await link.request('get-installation-parts');
  if (Array.isArray(answer)) return answer;
  throw new Error(answer.error);
}

async function checkPart(link: Link, id: string): Promise<InstallationRow> {
  const answer = await link.request('check-installation-part', id);
  if ('error' in answer) throw new Error(answer.error);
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
export async function checkAll(link: Link, parts: readonly InstallationPart[], tell: (answer: PartAnswer) => void): Promise<void> {
  await Promise.all(
    parts.map(async ({ id }) => {
      try {
        tell({ id, row: await checkPart(link, id) });
      } catch (error) {
        tell({ id, problem: error instanceof Error ? error.message : String(error) });
      }
    }),
  );
}

export const installationHead = ({ parts, problem }: InstallationNow): string => (problem === null ? summaryOfParts(parts) : notChecked(problem));

export function installationRows({ parts }: InstallationNow): Choice[] {
  return parts.map(({ part, row, isWaiting }) => {
    const copy = row ? copyText(row) : '';
    return { id: part.id, title: part.label, detail: [partStateText(row, isWaiting), copy].filter(Boolean).join(' · ') };
  });
}
