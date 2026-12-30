// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings search's results as React, mounted into .settings-search-results
// (search.ts): the same markup settingsSearchResultsHtml writes as text, the
// words of the query marked, `data-index` running over both groups.
import * as SettingsModel from '../../../../shared/src/settings-model';
import { mountIsland } from '../../app/mount';

export type SearchEntry = { title: string; description: string; where: string };
export type SearchLists = Record<string, SearchEntry[] | undefined>;

function Marked({ text, query }: Readonly<{ text: string; query: string }>) {
  return <>{SettingsModel.searchParts(text, query).map((p, i) => (p.match ? <mark key={i}>{p.text}</mark> : p.text))}</>;
}

export function SettingsSearchResults({ lists, query }: Readonly<{ lists: SearchLists; query: string }>) {
  let index = 0;
  return (
    <>
      {SettingsModel.SEARCH_GROUPS.map(({ key, label }) => {
        const entries = lists[key] || [];
        if (!entries.length) return null;
        return [
          <div key={`${key}-title`} className="settings-section-title">
            {label}
          </div>,
          <div key={`${key}-group`} className="settings-search-group">
            {entries.map((e) => {
              const at = index++;
              return (
                <button key={at} type="button" className="settings-search-result" data-index={at}>
                  <span className="settings-search-where">{e.where}</span>
                  <span className="settings-label">
                    <Marked text={e.title} query={query} />
                  </span>
                  <span className="settings-description">
                    <Marked text={e.description} query={query} />
                  </span>
                </button>
              );
            })}
          </div>,
        ];
      })}
    </>
  );
}

/** Draw the results into `el` now (callers move the focus right after). */
export function mountSettingsSearchResults(el: Element, lists: SearchLists, query: string): void {
  mountIsland(el, <SettingsSearchResults lists={lists} query={query} />, { sync: true });
}
