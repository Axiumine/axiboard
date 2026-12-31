// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One session or task of the Task Manager (ownerHtml and processesHtml in
// process-viewer.js): its name, badges, processes, CPU, RAM bar, uptime and
// buttons, and, opened, the processes of its tree.
import * as React from 'react';
import { legacy } from './legacy';
import { kindLabel, ownerKey, ownerTitle } from './controller';
import { CHEVRON } from './chevron';
import type { Snapshot } from './controller';
import type { Owner, ProcessUsage, TaskManagerHost } from './types';

const GB = 1024 ** 3;
const MAX_PROCESS_ROWS = 60;
const TASK_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>';

function ownerIcon(owner: Owner): string {
  const g = legacy();
  if (owner.kind === 'task') return TASK_ICON;
  if (owner.type === 'terminal') return g.ICONS.terminal(14);
  const runtime = owner.runtime || 'claude';
  if (g.LAUNCH_CLIS.includes(runtime)) return g.harnessIcon(runtime, 14, g.cliIconClass(runtime));
  return g.ICONS.terminal(14);
}

export function formatCpu(cpu: number | null | undefined): string {
  if (cpu === null || cpu === undefined) return '—';
  return `${cpu >= 10 ? Math.round(cpu) : cpu.toFixed(1)}%`;
}

function formatShare(data: ProcessUsage, bytes: number): string {
  if (!data.totalMemBytes) return '';
  const share = (bytes / data.totalMemBytes) * 100;
  const percent = `${share >= 10 ? Math.round(share) : share.toFixed(1)}%`;
  return `${percent} of RAM`;
}

export function formatUptime(startedAt: number | undefined): string {
  if (!startedAt) return '—';
  const minutes = Math.max(0, Math.floor((Date.now() - startedAt) / 60000));
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

function level(bytes: number): 'low' | 'mid' | 'high' {
  if (bytes >= 2 * GB) return 'high';
  if (bytes >= GB) return 'mid';
  return 'low';
}

/** The processes of an owner's tree, at most 60 rows. */
function Processes({ owner, ownerId, snap }: Readonly<{ owner: Owner; ownerId: string; snap: Snapshot }>) {
  const formatBytes = legacy().UsageChart.formatBytes;
  const shown = owner.processes.slice(0, MAX_PROCESS_ROWS);
  const hidden = owner.processes.slice(MAX_PROCESS_ROWS);
  const rows = shown.map((proc) => {
    const forcing = snap.killAsked.has(`${ownerId}#${proc.pid}`);
    const action =
      proc.depth === 0 ? (
        <span className="pm-proc-root" title="The session's own process: use Stop">
          root
        </span>
      ) : (
        <button className={`pm-btn pm-btn-small ${forcing ? 'pm-btn-danger' : 'pm-btn-ghost'}`} data-action="kill" data-key={ownerId} data-pid={proc.pid} title={forcing ? 'Still running: send SIGKILL' : 'End this process (SIGTERM)'}>
          {forcing ? 'Force kill' : 'Kill'}
        </button>
      );
    return (
      <div key={proc.pid} className="pm-proc">
        <span className="pm-proc-name" style={{ paddingLeft: `${Math.min(proc.depth, 8) * 14}px` }}>
          {proc.depth ? <span className="pm-proc-branch">└</span> : null}
          {proc.label || proc.name || '?'}
        </span>
        <span className="pm-proc-cmd" title={proc.command || ''}>
          {proc.command || ''}
        </span>
        <span className="pm-mono">{proc.pid}</span>
        <span className="pm-num">{formatCpu(proc.cpu)}</span>
        <span className="pm-num">{formatBytes(proc.rssBytes)}</span>
        <span className="pm-proc-action">{action}</span>
      </div>
    );
  });
  return (
    <div className="pm-procs">
      <div className="pm-proc pm-proc-head">
        <span>Process</span>
        <span>Command</span>
        <span>PID</span>
        <span className="pm-num">CPU</span>
        <span className="pm-num">RAM</span>
        <span></span>
      </div>
      {rows.length ? rows : <div className="pm-proc-empty">No process found for this PID.</div>}
      {hidden.length ? <div className="pm-proc-empty">{`…and ${hidden.length} more process${hidden.length === 1 ? '' : 'es'}, ${formatBytes(hidden.reduce((sum, proc) => sum + proc.rssBytes, 0))} in all.`}</div> : null}
    </div>
  );
}

function ownerBadges(owner: Owner, stopping: boolean | undefined): React.ReactElement[] {
  const badges: React.ReactElement[] = [];
  if (stopping)
    badges.push(
      <span key="stop" className="pm-badge pm-badge-stop">
        stopping…
      </span>,
    );
  else if (owner.busy)
    badges.push(
      <span key="busy" className="pm-badge pm-badge-busy">
        working
      </span>,
    );
  if (!owner.found)
    badges.push(
      <span key="nm" className="pm-badge">
        not measured
      </span>,
    );
  return badges;
}

/** Under the name: what it is, its folder and its PID. */
function ownerSub(owner: Owner): string {
  const sub = [kindLabel(owner)];
  if (owner.projectPath) sub.push(legacy().shortProjectPath(owner.projectPath));
  if (owner.pid) sub.push(`PID ${owner.pid}`);
  return sub.join(' · ');
}

function stopButton({ owner, ownerId, pending, stopping }: Readonly<{ owner: Owner; ownerId: string; pending: boolean; stopping: boolean | undefined }>): React.ReactElement {
  const what = owner.kind === 'task' ? 'task' : 'session';
  if (pending)
    return (
      <button className="pm-btn pm-btn-stop" disabled title="Ending every process in it">
        Stopping…
      </button>
    );
  if (stopping)
    return (
      <button className="pm-btn pm-btn-danger" data-action="force" data-key={ownerId} title="Still running: SIGKILL every process in it">
        Force kill
      </button>
    );
  return (
    <button className="pm-btn pm-btn-stop" data-action="stop" data-key={ownerId} title={`Stop this ${what}`}>
      Stop
    </button>
  );
}

/** The memory of an owner, with its bar against the largest one. */
function ramCell(rssBytes: number, maxBytes: number, share: string): React.ReactElement {
  const width = maxBytes ? Math.max(1.5, (rssBytes / maxBytes) * 100) : 0;
  return (
    <div className="pm-ram" title={share}>
      <div className="pm-ram-top">
        <span className="pm-ram-value">{legacy().UsageChart.formatBytes(rssBytes)}</span>
        <span className="pm-ram-share">{share}</span>
      </div>
      <div className="pm-bar">
        <span className={`pm-level-${level(rssBytes)}`} style={{ width: `${width.toFixed(2)}%` }}></span>
      </div>
    </div>
  );
}

export function OwnerRow({ owner, maxBytes, snap, data, host }: Readonly<{ owner: Owner; maxBytes: number; snap: Snapshot; data: ProcessUsage; host: TaskManagerHost }>): React.ReactElement {
  const key = ownerKey(owner);
  const open = snap.expanded.has(key);
  const pending = snap.stopInFlight.has(key);
  const stopping = pending || owner.stopRequested || snap.stopAsked.has(key);
  const title = ownerTitle(host, owner);
  const share = formatShare(data, owner.rssBytes);
  return (
    <div className={`pm-owner${open ? ' pm-open' : ''}`} data-key={key}>
      <div className="pm-row">
        <button className="pm-expand" data-action="toggle" data-key={key} title={`${open ? 'Hide' : 'Show'} processes`} aria-expanded={open} dangerouslySetInnerHTML={{ __html: CHEVRON }}></button>
        <div className="pm-name" data-action="toggle" data-key={key}>
          {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is the app's own SVG (ownerIcon) */}
          <span className="pm-icon" dangerouslySetInnerHTML={{ __html: ownerIcon(owner) }}></span>
          <div className="pm-name-text">
            <div className="pm-title">
              <span className="pm-title-text" title={title}>
                {title}
              </span>
              {ownerBadges(owner, stopping)}
            </div>
            <div className="pm-sub">{ownerSub(owner)}</div>
          </div>
        </div>
        <span className="pm-num" title="Processes in this tree">
          {owner.processCount}
        </span>
        <span className="pm-num">{formatCpu(owner.cpu)}</span>
        {ramCell(owner.rssBytes, maxBytes, share)}
        <span className="pm-uptime">{formatUptime(owner.startedAt)}</span>
        <div className="pm-actions">
          <button className="pm-btn pm-btn-ghost" data-action="open" data-key={key} title={`Show this ${owner.kind === 'task' ? "task's output" : 'session'}`}>
            Open
          </button>
          {stopButton({ owner, ownerId: key, pending, stopping })}
        </div>
      </div>
      {open ? <Processes owner={owner} ownerId={key} snap={snap} /> : null}
    </div>
  );
}
