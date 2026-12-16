// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's own repository on GitHub: the one the app links to and asks a star for.

export const REPOSITORY = { owner: 'Axiumine', name: 'axiboard' } as const;

export const REPOSITORY_URL = `https://github.com/${REPOSITORY.owner}/${REPOSITORY.name}`;

/** The page of a release, with its notes and its files: that of `version`, or the latest one's. */
export const releasePage = (version?: string): string => `${REPOSITORY_URL}/releases/` + (version ? `tag/v${version}` : 'latest');

/**
 * What GitHub says of the repository and the account in use (src/main/github-star.ts): starred or not, no account to
 * ask about, or no answer.
 */
export type GithubStar = 'starred' | 'not-starred' | 'no-account' | 'error';
