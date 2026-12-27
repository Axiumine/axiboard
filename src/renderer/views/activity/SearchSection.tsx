// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Search in the actions: by text, by tool, by agent, only the errors; the newest first, a hundred at a time. What is typed waits a moment
// before it is asked, so typing is never held up. A signal that was pressed is a filter as the others are, named over the list until it
// is taken away. A result is a way into the timeline of its session, and into the conversation where it happened.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { signalName, toolLabel } from '../../../../shared/src/activity-text';
import type { ActivityAction, ActivitySession, ActivityTool } from '../../../../shared/src/activity-types';
import { ActionList } from './ActionList';
import { AgentFilter } from './AgentFilter';
import { NO_FILTER, isFiltering, searchOf } from './filter';
import type { ActionFilter } from './filter';
import { openConversation } from './openers';
import { sessionLink } from './session-link';
import { useActionPages } from './use-action-pages';
import { useWantedSearch } from './wanted-signal';

/** How long typing must rest before the search is asked. */
export const SEARCH_DEBOUNCE_MS = 300;

export interface SearchSectionProps {
  projectId: string;
  tools: readonly ActivityTool[];
  sessions: readonly ActivitySession[];
  filter: ActionFilter;
  onFilter: (filter: ActionFilter) => void;
  /** The period's start: the search stays within what the tab shows. */
  since: string | undefined;
  onOpenSession: (sessionId: string) => void;
  round: number;
}

/** The text field: what is typed is kept at once and handed over after a pause; a text set from outside (a signal) replaces it. */
function SearchText({ value, onChange }: Readonly<{ value: string; onChange: (text: string) => void }>): ReactElement {
  const [typed, setTyped] = useState(value);
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => setTyped(value), [value]);
  useEffect(() => {
    if (typed === value) return undefined;
    const timer = setTimeout(() => latest.current(typed), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typed, value]);
  return <input type="search" className="ws-input ac-search-text" placeholder="Search the commands, files and addresses" aria-label="Search the actions" spellCheck={false} value={typed} onChange={(event) => setTyped(event.currentTarget.value)} />;
}

function SearchBar({ tools, filter, onFilter }: Readonly<Pick<SearchSectionProps, 'tools' | 'filter' | 'onFilter'>>): ReactElement {
  const names = tools.some((one) => one.tool === filter.tool) || filter.tool === '' ? tools.map((one) => one.tool) : [filter.tool, ...tools.map((one) => one.tool)];
  return (
    <div className="ac-search-bar">
      <SearchText value={filter.text} onChange={(text) => onFilter({ ...filter, text })} />
      <select className="ws-select ac-search-tool" aria-label="Tool" value={filter.tool} onChange={(event) => onFilter({ ...filter, tool: event.currentTarget.value })}>
        <option value="">Any tool</option>
        {names.map((name) => (
          <option key={name} value={name}>
            {toolLabel(name)}
          </option>
        ))}
      </select>
      <label className="ws-check">
        <input type="checkbox" checked={filter.onlyErrors} onChange={(event) => onFilter({ ...filter, onlyErrors: event.currentTarget.checked })} />
        Only errors
      </label>
      {isFiltering(filter) ? (
        <button type="button" className="ws-ghost ws-ghost--sm" onClick={() => onFilter(NO_FILTER)}>
          Clear
        </button>
      ) : null}
    </div>
  );
}

export function SearchSection({ projectId, tools, sessions, filter, onFilter, since, onOpenSession, round }: Readonly<SearchSectionProps>): ReactElement {
  const pages = useActionPages(projectId, searchOf(filter, since === undefined ? {} : { since }), round);
  useWantedSearch(projectId, !pages.loading);
  const titleOf = (sessionId: string): string => sessions.find((one) => one.sessionId === sessionId)?.title ?? pages.titles[sessionId] ?? `Session ${sessionId.slice(0, 8)}`;
  const sessionOf = ({ sessionId }: ActivityAction) => sessionLink({ sessionId, title: titleOf(sessionId) }, sessions, onOpenSession);
  return (
    <section className="ac-section" id="ac-search">
      <h3 className="ac-h">Actions</h3>
      <div className="ac-card ac-search">
        <SearchBar tools={tools} filter={filter} onFilter={onFilter} />
        {filter.signal ? (
          <div className="ac-search-signal">
            <span className="ac-search-signal-name" title={signalName(filter.signal)}>
              Signal: {signalName(filter.signal)}
            </span>
            <button type="button" className="ws-ghost ws-ghost--sm" onClick={() => onFilter({ ...filter, signal: null })}>
              Show every action
            </button>
          </div>
        ) : null}
        <AgentFilter agents={pages.agents} value={filter.agent} onChange={(agent) => onFilter({ ...filter, agent })} />
        <ActionList pages={pages} sessionOf={sessionOf} onShow={({ sessionId, callId, at }) => openConversation(sessionId, titleOf(sessionId), { id: callId, at })} empty={isFiltering(filter) ? 'No action matches.' : 'No action in this period.'} />
      </div>
    </section>
  );
}
