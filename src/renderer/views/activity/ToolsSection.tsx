// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools used most, with how often they failed, and the commands that come back: two lists side by side. A row filters the
// search below by its tool or command.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { formatSize, percent, times, toolLabel } from '../../../../shared/src/activity-text';
import type { ActivityCommand, ActivityTool } from '../../../../shared/src/activity-types';

/** How many rows a list shows before "Show all". */
export const TOP = 8;

function Rows<T>({ rows, empty, label }: Readonly<{ rows: readonly T[]; empty: string; label: (row: T) => ReactElement }>): ReactElement {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return <div className="ac-note">{empty}</div>;
  return (
    <>
      <ul className="ac-rows">{(all ? rows : rows.slice(0, TOP)).map(label)}</ul>
      {rows.length > TOP ? (
        <button type="button" className="ws-ghost ws-ghost--sm ac-more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      ) : null}
    </>
  );
}

export interface ToolsSectionProps {
  tools: readonly ActivityTool[];
  /** Whether the project keeps the size of what the tools gave back. */
  showOutput: boolean;
  commands: readonly ActivityCommand[];
  onTool: (tool: string) => void;
  onCommand: (command: string) => void;
}

function MostUsed({ tools, showOutput, onTool }: Readonly<Pick<ToolsSectionProps, 'tools' | 'showOutput' | 'onTool'>>): ReactElement {
  const most = Math.max(...tools.map((one) => one.count), 1);
  return (
    <section className="ac-section" id="ac-tools">
      <h3 className="ac-h">Tools most used</h3>
      <div className="ac-card">
        <Rows
          rows={tools}
          empty="No tool was used in this period."
          label={(one) => (
            <li key={one.tool}>
              <button type="button" className="ac-row" title={`Show the actions of ${one.tool}`} onClick={() => onTool(one.tool)}>
                <span className="ac-row-name">{toolLabel(one.tool)}</span>
                <span className="ac-row-bar" aria-hidden="true">
                  <span style={{ width: `${(one.count / most) * 100}%` }}></span>
                </span>
                <span className="ac-row-num">{one.count.toLocaleString('en-US')}</span>
                {showOutput ? (
                  <span className="ac-row-num ac-row-output" title="Output: what its calls gave back">
                    {one.outputChars === undefined ? '\u2014' : formatSize(one.outputChars)}
                  </span>
                ) : null}
                <span className={`ac-row-num${one.errors > 0 ? ' is-error' : ''}`} title="Calls that failed">
                  {percent(one.errors, one.count)}
                </span>
              </button>
            </li>
          )}
        />
      </div>
    </section>
  );
}

function ComingBack({ commands, onCommand }: Readonly<Pick<ToolsSectionProps, 'commands' | 'onCommand'>>): ReactElement {
  return (
    <section className="ac-section" id="ac-commands">
      <h3 className="ac-h">Commands that come back</h3>
      <div className="ac-card">
        <Rows
          rows={commands}
          empty="No command was run more than once."
          label={(one) => (
            <li key={one.target}>
              <button type="button" className="ac-row" title={`${one.target}\nShow its actions`} onClick={() => onCommand(one.target)}>
                <span className="ac-row-name mono">{one.target}</span>
                <span className="ac-row-num">{times(one.count, 'time')}</span>
                <span className="ac-row-num" title="In how many sessions">
                  {times(one.sessions, 'session')}
                </span>
                <span className={`ac-row-num${one.errors > 0 ? ' is-error' : ''}`} title="Runs that failed">
                  {percent(one.errors, one.count)}
                </span>
              </button>
            </li>
          )}
        />
      </div>
    </section>
  );
}

export function ToolsSection({ tools, showOutput, commands, onTool, onCommand }: Readonly<ToolsSectionProps>): ReactElement {
  return (
    <div className="ac-pair">
      <MostUsed tools={tools} showOutput={showOutput} onTool={onTool} />
      <ComingBack commands={commands} onCommand={onCommand} />
    </div>
  );
}
