// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each language add-on of a Lezer grammar (addons/lang-*.ts) exports as
// `support`: its languages, each built the first time it is asked for.
import type { LanguageSupport } from '@codemirror/language';

/** The `support(name)` of an add-on that has `languages`, by the name editor/languages.ts asks for; null for another name. */
function languageSupport(languages: Partial<Record<string, () => LanguageSupport>>): (name: string) => LanguageSupport | null {
  const made = new Map<string, LanguageSupport>();
  return (name) => {
    const cached = made.get(name);
    if (cached) return cached;
    const build = languages[name];
    if (!build) return null;
    const support = build();
    made.set(name, support);
    return support;
  };
}

export { languageSupport };
