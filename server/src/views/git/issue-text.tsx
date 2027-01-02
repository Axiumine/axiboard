// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A commit's subject with its web addresses as links, as in its body, and with the issues it names as links, by its
// repository's Issue Linking, as the desktop draws it. The History says each repository's linking.
import { issueParts, type IssueLinking } from '@axiboard/shared/git-forge-links';
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { createContext, useContext, type ReactNode } from 'react';
import { plainText } from '../../ui/plain-text';
import { linked } from './message-text';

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
  // The web addresses first: the pattern of an issue must not cut one in two.
  return linked(plainText(text), (words, piece) =>
    issueParts(words, linking).map((part, at) =>
      part.url === undefined ? (
        part.text
      ) : (
        <a key={`${piece}.${at}`} href={plainText(part.url)}>
          {part.text}
        </a>
      ),
    ),
  );
}
