// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge-config-model.ts — Node Knowledge's settings, on the phone and in the terminal: which codebase-memory-mcp the
// computer runs, in words, and CBM's own settings, each saved as it changes.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { KNOWLEDGE_CONFIG_FIELDS, KNOWLEDGE_SOURCE_LABELS } from './settings-model';
import type { KnowledgeBinary, KnowledgeKeyKind, KnowledgeProgram } from './remote/dto-review';
import type { KnowledgeConfigField } from './settings-model';

/** The end of a field's edit: `values` are CBM's settings as the computer read them after the save. */
type KnowledgeCommit = { saved: boolean; error: string | null; values?: Record<string, string> };

type SaveSetting = (key: string, value: string) => Promise<Record<string, string> | null>;

type Edit = { key: string; kind: KnowledgeKeyKind | undefined; raw: string; saved: string | undefined };

/** What the steps of a download are called. */
const PROGRAM_STEPS: Readonly<Record<string, string>> = { download: 'Downloading…', verify: 'Checking the download…', install: 'Installing…' };

/** The step a download is at; null when none runs. */
function downloadStep(download: KnowledgeBinary['download']): string | null {
  return download && !download.error ? PROGRAM_STEPS[download.step] || 'Working…' : null;
}

/** A program found on the computer, as a choice. */
function programLabel(p: KnowledgeProgram): string {
  return `${p.inUse ? '✓ ' : ''}${p.version} · ${KNOWLEDGE_SOURCE_LABELS[p.source] || p.source}${p.ok ? '' : ' · too old'}`;
}

/** A switch for a boolean, chips for a list of values, a text field for the rest (limits, counts). */
function knowledgeControl(kind: KnowledgeKeyKind | undefined): 'switch' | 'chips' | 'field' {
  if (kind === 'bool') return 'switch';
  if (Array.isArray(kind)) return 'chips';
  return 'field';
}

/** The catalog's fields the computer lists, in the catalog's order (the Lens is not in the catalog). */
function knowledgeFields(keys: Record<string, KnowledgeKeyKind>): KnowledgeConfigField[] {
  return KNOWLEDGE_CONFIG_FIELDS.filter((f) => f.key in keys);
}

/**
 * The status as the desktop words it, in its order: version and where it comes from, `problem` when it is too old,
 * `newer` when a newer one is out, and the path below. Without a program, the sentence about downloading it.
 */
function binaryText(bin: KnowledgeBinary): { summary: string; problem: string | null; newer: string | null; path: string | null } {
  const found = bin.found;
  if (!found) {
    return { summary: `Not found. The Node Knowledge tab can download ${bin.pinned || ''} into ${bin.installDir || ''}.`, problem: null, newer: null, path: null };
  }
  const source = KNOWLEDGE_SOURCE_LABELS[found.source] || '';
  return {
    summary: `${found.version}, ${source}`,
    problem: found.ok ? null : `too old: ${bin.minimum} or later`,
    newer: bin.updateAvailable ? `${bin.latest} is out` : null,
    path: found.path,
  };
}

/** Why nothing is to be saved: unchanged (a limit that is not listed is off), or empty; null when the value is to be sent. */
function notSent({ key, kind, saved }: Edit, value: string): KnowledgeCommit | null {
  const limit = kind === 'limit';
  const before = (saved ?? '').trim();
  if (value === before || (limit && (value || 'off') === (before || 'off'))) return { saved: false, error: null };
  return value ? null : { saved: false, error: `${key} takes a whole number${limit ? ' or off' : ''}` };
}

/**
 * What ending the edit of a count or limit field does: nothing when it is unchanged, the computer's refusal text
 * (knowledge.js, cleanConfigValue) for an empty value, which is never sent, and otherwise the save. `error` is why it was
 * not saved; the field then shows the saved value again.
 */
async function commitKnowledgeField(edit: Edit, save: SaveSetting): Promise<KnowledgeCommit> {
  const value = edit.raw.trim();
  const refused = notSent(edit, value);
  if (refused) return refused;
  try {
    const values = await save(edit.key, value);
    return { saved: true, error: null, ...(values ? { values } : {}) };
  } catch (err) {
    return { saved: false, error: (err instanceof Error && err.message) || 'Not saved' };
  }
}

/**
 * What a count or limit field shows once its edit is done: nothing new (null) while it is being typed in again; else the
 * value the computer read back after the save, which may not be the one typed (a count past CBM's int is capped, 007 is
 * 7, a limit turned off is not listed); else `inForce`.
 */
function knowledgeTextAfterSave(key: string, result: KnowledgeCommit, inForce: string, editing: boolean): string | null {
  if (editing) return null;
  if (result.saved && result.values) return result.values[key] ?? '';
  return inForce;
}

export { PROGRAM_STEPS, downloadStep, programLabel, knowledgeControl, knowledgeFields, binaryText, commitKnowledgeField, knowledgeTextAfterSave };
export type { KnowledgeCommit, SaveSetting, Edit };
