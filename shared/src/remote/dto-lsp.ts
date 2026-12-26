// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's language servers, as the computer answers a paired device.

/** One server: whether it is installed on the computer and on for the project, and what was found of its languages. */
export interface LanguageServerDto {
  id: string;
  label: string;
  languages: string[];
  command: string;
  path?: string | null;
  install: string;
  installed: boolean;
  enabled: boolean;
  runsProjectCode?: boolean;
  weight?: string;
  found?: { extensions?: Record<string, number> } | null;
}

export type LanguageServersAnswer = LanguageServerDto[] | { error: string };
