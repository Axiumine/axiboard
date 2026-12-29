// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The codebase-memory-mcp the engine runs and its own settings, managed as on the phone: install or update it, choose
// among the programs found, start it again, set it up for the agents.
import { binaryText, commitKnowledgeField, downloadStep, knowledgeControl, knowledgeFields, programLabel } from '@axiboard/shared/knowledge-config-model';
import type { KnowledgeCommit } from '@axiboard/shared/knowledge-config-model';
import type { KnowledgeBinary, KnowledgeConfig } from '@axiboard/shared/remote/dto-review';
import type { Choice } from '../../ui/contract';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';

export const readBinary = async (link: Link): Promise<KnowledgeBinary> => (await act(link, 'get-knowledge-binary')).binary;

export const readConfig = (link: Link): Promise<KnowledgeConfig> => act(link, 'get-knowledge-config');

/** Saves one of CBM's settings; answers CBM's settings as read after it, null when they were not sent. */
export async function saveConfig(link: Link, key: string, value: string): Promise<Record<string, string> | null> {
  const answer = await act(link, 'set-knowledge-config', key, value);
  return answer.values ?? null;
}

export async function download(link: Link): Promise<void> {
  await act(link, 'knowledge-download-binary');
}

export async function restart(link: Link): Promise<void> {
  await act(link, 'knowledge-restart');
}

/** The programs found, to choose from; the one in use is marked. */
export async function programChoices(link: Link): Promise<Choice[]> {
  const { programs } = await act(link, 'list-knowledge-programs');
  return programs.map((program) => ({ id: program.path, title: programLabel(program), detail: program.path }));
}

/** Runs another program; an empty path is the default again. */
export async function chooseProgram(link: Link, path: string): Promise<void> {
  await act(link, 'use-knowledge-program', path);
}

/** What the installer would change in the agents' own settings. Its output is shown even when it ends with an error. */
export async function agentsPreview(link: Link): Promise<string> {
  const { output, error } = await link.request('knowledge-install-agents', { dryRun: true });
  if (error && !output) throw new Error(error);
  return output || 'Nothing to change.';
}

export async function agentsInstall(link: Link): Promise<void> {
  await act(link, 'knowledge-install-agents', { dryRun: false });
}

export type ProgramAction = 'download' | 'choose' | 'default' | 'restart' | 'agents';

/** The actions on the program, in the phone's order and words. */
export function programActions(bin: KnowledgeBinary): (Choice & { readonly id: ProgramAction })[] {
  const found = bin.found;
  const list: (Choice & { readonly id: ProgramAction })[] = [];
  if (!downloadStep(bin.download) && bin.canDownload && !found?.ok) {
    list.push({ id: 'download', title: `${found ? 'Update to' : 'Download and install'} ${bin.pinned}`, detail: `Checked against the release's checksums and installed into ${bin.installDir}` });
  }
  list.push({ id: 'choose', title: 'Choose the program…' });
  if (found?.source === 'settings') list.push({ id: 'default', title: 'Use the default' });
  if (found?.ok) list.push({ id: 'restart', title: 'Restart' }, { id: 'agents', title: 'Set up for your agents…' });
  return list;
}

/** The program in words, line by line: what it is, its path, the download under way or why it failed, the releases. */
export function programLines(bin: KnowledgeBinary): string[] {
  const text = binaryText(bin);
  const summary = [text.summary, text.problem, text.newer].filter(Boolean).join(' · ');
  const releases = bin.releasePage ? `Releases: ${bin.releasePage}` : null;
  return [summary, text.path, downloadStep(bin.download), bin.download?.error, releases].filter((line): line is string => !!line);
}

export const CONFIG_NOTE = "codebase-memory-mcp's own settings: every CBM process reads them, your agents' sessions too. Each one saves as it changes; the watcher ones apply when CBM's daemon next starts.";

/** One of CBM's settings as a row. */
export interface ConfigRow extends Choice {
  readonly control: 'switch' | 'chips' | 'field';
  readonly value: string;
  /** What chips offer. */
  readonly options: readonly string[];
}

export function configRows(config: KnowledgeConfig): ConfigRow[] {
  return knowledgeFields(config.keys).map((field) => {
    const kind = config.keys[field.key];
    const value = config.values[field.key] ?? '';
    const shown = value || (kind === 'limit' ? 'off' : '');
    return { id: field.key, title: `${field.label}: ${shown}`, detail: field.help, control: knowledgeControl(kind), value, options: Array.isArray(kind) ? (kind as readonly string[]) : [] };
  });
}

/** Ends the edit of a row: a switch or a choice saves what was picked, a count or a limit what was typed. */
export function commitConfig(link: Link, config: KnowledgeConfig, key: string, raw: string): Promise<KnowledgeCommit> {
  return commitKnowledgeField({ key, kind: config.keys[key], raw, saved: config.values[key] }, (name, value) => saveConfig(link, name, value));
}
