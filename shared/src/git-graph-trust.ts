// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph settings a repository shares in a file committed at its root: what it would set, told before the user
// trusts it. Nothing of it is applied without that yes (src/main/git-graph-config.ts).
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.
import { isRecord } from './is-record';
import { textOf } from './text-of';

const EXTERNAL_CONFIG_FILENAME = '.axiboard-git-graph.json';
const EXTERNAL_CONFIG_FIELDS: readonly string[] = ['issueLinking', 'pullRequestProvider', 'customDisplayName'];

type TrustSummary = {
  customDisplayName?: string;
  issueLinking?: { regex?: string | null; url?: string | null } | null;
  pullRequestProvider?: { name?: string; kind?: string } | null;
};

/** The fields of the file's parsed JSON that would be applied; null when it sets none. */
function summarizeExternalConfig(parsed: unknown): Record<string, unknown> | null {
  if (!isRecord(parsed)) return null;
  const fields = EXTERNAL_CONFIG_FIELDS.filter((key) => key in parsed);
  if (!fields.length) return null;
  return Object.fromEntries(fields.map((key) => [key, parsed[key]]));
}

const fieldsOf = (value: unknown): Readonly<Record<string, unknown>> => (isRecord(value) ? value : {});

function issueLinkingLines(linking: unknown): string[] {
  const { regex, url } = fieldsOf(linking);
  if (!regex && !url) return [];
  return [`Issue Linking: ${textOf(regex || '(no regex)')} → ${textOf(url || '(no URL)')}`];
}

/** What trusting would set, a line for each. */
function trustLines(summary?: unknown): string[] {
  const { customDisplayName, issueLinking, pullRequestProvider } = fieldsOf(summary);
  const lines = customDisplayName ? [`Display name: ${textOf(customDisplayName)}`] : [];
  lines.push(...issueLinkingLines(issueLinking));
  if (pullRequestProvider) {
    const { name, kind } = fieldsOf(pullRequestProvider);
    lines.push(`Pull Request provider: ${textOf(name || kind || '(unnamed)')}`);
  }
  return lines;
}

export type { TrustSummary };

export { EXTERNAL_CONFIG_FILENAME, EXTERNAL_CONFIG_FIELDS, summarizeExternalConfig, trustLines };
