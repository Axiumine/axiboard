// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's name where it is named by itself, outside the lists: in an alert, in what waits for the user.

import type { OtherCli } from '../../shared/src/other-cli';
import { maskTokens } from './activity/redact';

/** What the app knows of a session's name: the user's, the one in its transcript, the one its terminal shows, or the one of the CLI the user added that it runs. */
export interface TitleSources {
  /** The app outside Axiboard whose id this is, which has no session. */
  client?: string | null;
  meta: { name?: string | null } | null | undefined;
  row: { aiTitle?: string | null; summary?: string | null } | null | undefined;
  live: { _cliTitle?: string | null; otherCli?: OtherCli } | null | undefined;
}

/** What its terminal says of it. */
const ofTerminal = (live: TitleSources['live']): string | undefined => live?._cliTitle || live?.otherCli?.name;

/** The name as the lists show it, on one short line; '' without one. */
export function sessionTitle({ client, meta, row, live }: TitleSources): string {
  const name = client || meta?.name || row?.aiTitle || row?.summary || ofTerminal(live) || '';
  // A first prompt can carry a token, and a title is shown in alerts, on a locked screen too.
  return maskTokens(name)
    .replace(/<\/?[a-zA-Z][^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

/** What a question of Axiboard's calls the session that asks: its name in the lists, which say "New session" while it has none. */
export const askerName = (sources: TitleSources): string => sessionTitle(sources) || 'New session';
