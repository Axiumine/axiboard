// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Overview as the computer gives it to its own windows and to a phone (src/main/overview/ipc.ts,
// src/main/remote-overview.ts).

import type { OverviewLayout } from '../overview/types';

/** A layout with the revision to save it again from; 0 while nothing was saved. */
interface SavedLayout {
  layout: OverviewLayout;
  revision: number;
  /** A layout is saved there that cannot be read (damaged, or of a newer version): another is shown for it, and a save replaces it. */
  unreadable?: true;
}

/** What a project shows: its own layout, or the common one while it has none (`own` false, `revision` 0). */
interface OverviewLayoutDto extends SavedLayout {
  own: boolean;
  /** The layout of all the projects without their own. */
  common: SavedLayout;
}

/** `stale`: the layout changed since that revision. Nothing was saved; what is there now comes back, with its revision. */
type SaveOverviewLayoutAnswer = { ok: true; revision: number } | ({ stale: true } & SavedLayout) | { error: string };

type ResetOverviewLayoutAnswer = { ok: true } | { error: string };

/** `sinceAt` is when the user last saw the project before this visit, on any device; null during the first one. */
type SeeProjectAnswer = { sinceAt: string | null } | { error: string };

type ForgeName = 'github' | 'gitlab';

/** The remote the user chose for a repository of a project that has several on a service: its pull requests, issues and runs come from there. */
interface ChosenRemote {
  projectId: string;
  service: ForgeName;
  /** The repository's folder, as the project lists it. */
  path: string;
  remote: string;
}

type ChooseRemoteAnswer = { ok: true } | { error: string };

export type { SavedLayout, OverviewLayoutDto, SaveOverviewLayoutAnswer, ResetOverviewLayoutAnswer, SeeProjectAnswer, ForgeName, ChosenRemote, ChooseRemoteAnswer };
