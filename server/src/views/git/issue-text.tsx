// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A commit's subject with the issues it names as links, by its repository's Issue Linking, as the desktop draws it. The
// History says each repository's linking; anywhere else a subject is plain.
import { issueParts, type IssueLinking } from '@axiboard/shared/git-links';
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { createContext, useContext, type ReactNode } from 'react';
import { plainText } from '../../ui/plain-text';

type Configs = Readonly<Record<string, RepoConfig>>;

const NONE: Configs = {};

/** The settings of the repositories shown, by folder. */
export const IssueLinks = createContext<Configs>(NONE);

export function linkingOf(config: RepoConfig | undefined): IssueLinking | null {
  const saved = config?.issueLinking;
  return saved ? { regex: saved.regex, url: saved.url } : null;
}

/** Inside a <text>: the words, and a link for each issue. */
export function IssueText({ folder, text }: Readonly<{ folder: string; text: string }>): ReactNode {
  const linking = linkingOf(useContext(IssueLinks)[folder]);
  return issueParts(plainText(text), linking).map((part, at) =>
    part.url === undefined ? (
      part.text
    ) : (
      <a key={at} href={plainText(part.url)}>
        {part.text}
      </a>
    ),
  );
}
