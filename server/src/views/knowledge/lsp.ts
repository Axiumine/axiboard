// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's language servers, as the Language servers section of the phone app's project settings.
import { APP_OFF, LOOKING, NONE_FOUND, serverHelp, splitServers } from '@axiboard/shared/language-servers-model';
import type { LanguageServerDto, LanguageServersAnswer } from '@axiboard/shared/remote/dto-lsp';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Row, Section } from './rows';

export interface LanguageServers {
  /** False while language servers are off for the whole app. */
  readonly appOn: boolean;
  readonly servers: LanguageServerDto[];
}

function listed(answer: LanguageServersAnswer): LanguageServerDto[] {
  if (!Array.isArray(answer)) throw new Error(answer.error);
  return answer;
}

/** The first look walks the project's folders, so it takes longer than a read. */
export async function readLanguageServers(link: Link, projectId: string): Promise<LanguageServers> {
  const [appOn, answer] = await Promise.all([link.request('get-language-servers'), link.request('lsp-project-servers', projectId)]);
  return { appOn, servers: listed(answer) };
}

export async function detectLanguages(link: Link, projectId: string): Promise<void> {
  listed(await link.request('lsp-detect', projectId));
}

export async function setServer(link: Link, projectId: string, server: { id: string; enabled: boolean }): Promise<void> {
  await act(link, 'set-project-lsp-server', projectId, server.id, server.enabled);
}

export async function switchOnLanguageServers(link: Link): Promise<void> {
  await act(link, 'set-language-servers', true);
}

/** A server's row: on or off in words; the command that installs it when the computer has none. */
export interface ServerRow extends Row {
  readonly enabled: boolean;
  readonly install: string | null;
}

export function serverRow(server: LanguageServerDto): ServerRow {
  const install = server.installed ? null : server.install;
  const help = serverHelp(server);
  return { id: server.id, title: `${server.label}: ${server.enabled ? 'On' : 'Off'}`, detail: install ? `${help} · install: ${install}` : help, enabled: server.enabled, install };
}

/** The servers of the project's languages, then the others when they are asked for. */
export function serverSections(read: LanguageServers, others: boolean): Section[] {
  const { found, rest } = splitServers(read.servers);
  const note = read.appOn ? {} : { note: APP_OFF };
  const sections: Section[] = [{ id: 'found', title: 'Language servers', ...note, rows: found.map(serverRow), empty: NONE_FOUND }];
  if (others && rest.length) sections.push({ id: 'rest', title: 'Other languages', rows: rest.map(serverRow) });
  return sections;
}

export { LOOKING };
