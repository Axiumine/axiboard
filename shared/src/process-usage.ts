// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager: how much RAM each session and task on the computer uses, as the desktop's More → Task Manager
// measures it (get-process-usage), and the words the phone app and Axiboard Server say about it. Pure functions, so a
// screen only draws.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Session } from './remote/dto';
import type { Disk, MemoryMeasure, OwnedProcess, Owner, OwnerRef, ProcessUsage, TaskRun } from './remote/dto-actions';
import { cleanDisplayName, runtimeLabel, shortProjectPath } from './session-rows';
import { diskLevel as diskFill, formatBytes, formatDisk, formatPercent, memoryLevel, memoryTotals } from './usage-chart';

type Sessions = ReadonlyMap<string, Session>;
type OwnerName = Pick<Owner, 'kind' | 'id' | 'projectPath' | 'label'>;

/** A question before something is ended, and the word of the button that does it. */
type Question = { title: string; text: string; yes: string };

/** A shell busy starting up can briefly hold hundreds of processes: the rest are said in one line. */
const MAX_PROCESS_ROWS = 40;

/** How often the screen reads again, as the desktop's viewer does. */
function refreshInterval(platform: string | undefined): number {
  return platform === 'win32' ? 6000 : 3000;
}

function ownerKey(owner: OwnerName): string {
  return owner.kind === 'task' ? `task:${String(owner.projectPath)}|${String(owner.label)}` : `session:${owner.id}`;
}

/** What a "Force kill" of one process is remembered by. */
function killKey(owner: OwnerName, pid: number): string {
  return `${ownerKey(owner)}#${String(pid)}`;
}

function ownerRef(owner: OwnerName): OwnerRef {
  return owner.kind === 'task' ? { kind: 'task', projectPath: owner.projectPath || '', label: owner.label || '' } : { kind: 'session', id: owner.id };
}

/** "Claude", "Codex", "OpenCode", "Terminal" or "Task". */
function kindLabel(owner: Pick<Owner, 'kind' | 'type' | 'runtime'>): string {
  if (owner.kind === 'task') return 'Task';
  if (owner.type === 'terminal') return 'Terminal';
  return runtimeLabel(owner.runtime);
}

/** The session's name as the session list shows it, the task's label, or what it is. */
function ownerTitle(owner: Pick<Owner, 'kind' | 'id' | 'type' | 'runtime' | 'label'>, sessions: Sessions): string {
  if (owner.kind === 'task') return owner.label || 'Task';
  const session = sessions.get(owner.id);
  const name = session ? cleanDisplayName(session.name || session.aiTitle || session.summary) : '';
  if (name) return name;
  if (owner.type === 'terminal') return 'Terminal';
  return `${kindLabel(owner)} session`;
}

/** "Claude · contributions/axiboard · PID 4242". */
function ownerSubtitle(owner: Pick<Owner, 'kind' | 'type' | 'runtime' | 'projectPath' | 'pid'>): string {
  const parts = [kindLabel(owner)];
  if (owner.projectPath) parts.push(shortProjectPath(owner.projectPath));
  if (owner.pid) parts.push(`PID ${String(owner.pid)}`);
  return parts.join(' · ');
}

function formatCpu(cpu: number | null | undefined): string {
  if (cpu === null || cpu === undefined) return '—';
  return `${cpu >= 10 ? String(Math.round(cpu)) : cpu.toFixed(1)}%`;
}

/** "12% of RAM", or '' when the installed memory is unknown. */
function formatShare(bytes: number, totalMemBytes: number): string {
  if (!totalMemBytes) return '';
  const share = (bytes / totalMemBytes) * 100;
  return `${share >= 10 ? String(Math.round(share)) : share.toFixed(1)}% of RAM`;
}

/** "<1m", "42m", "3h 05m", "2d 4h"; "—" when unknown. */
function formatUptime(startedAt: number | null | undefined, now: number): string {
  if (!startedAt) return '—';
  const minutes = Math.max(0, Math.floor((now - startedAt) / 60000));
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${String(minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)}h ${String(minutes % 60).padStart(2, '0')}m`;
  return `${String(Math.floor(hours / 24))}d ${String(hours % 24)}h`;
}

/** "1 process", "3 processes". */
function processCountText(count: number): string {
  return `${String(count)} process${count === 1 ? '' : 'es'}`;
}

/** What stands for the processes past the ones listed. */
function hiddenProcessesText(hidden: readonly Pick<OwnedProcess, 'rssBytes'>[]): string {
  const bytes = hidden.reduce((sum, proc) => sum + proc.rssBytes, 0);
  return `…and ${String(hidden.length)} more process${hidden.length === 1 ? '' : 'es'}, ${formatBytes(bytes)} in all.`;
}

/**
 * The figures above the list, as the desktop shows them: the memory installed, the memory in use on the whole computer,
 * and what Axiboard uses with all its sessions and tasks (the app, its terminal host, every session and task). Shares
 * are of the installed memory, 0 to 1. `used` is null from a desktop too old to say.
 */
function memorySummary(usage: Pick<ProcessUsage, 'owners' | 'totalMemBytes' | 'usedMemBytes' | 'app' | 'axiboard'>) {
  const totals = memoryTotals(usage);
  const { installed, used, ours } = totals;
  const share = (bytes: number) => (installed ? Math.min(1, bytes / installed) : 0);
  const running = [`${String(totals.sessions)} session${totals.sessions === 1 ? '' : 's'}`];
  if (totals.tasks) running.push(`${String(totals.tasks)} task${totals.tasks === 1 ? '' : 's'}`);
  return {
    installed,
    used,
    free: totals.free,
    usedShare: used === null ? 0 : share(used),
    ours,
    oursShare: share(ours),
    appBytes: totals.appBytes,
    ownersBytes: totals.ownersBytes,
    processCount: totals.processes,
    running: running.join(', '),
  };
}

/** The line under the memory figures: what each part takes. */
function memoryHint(usage: Pick<ProcessUsage, 'owners' | 'totalMemBytes' | 'usedMemBytes' | 'app' | 'axiboard'>): string {
  const summary = memorySummary(usage);
  const free = summary.free === null ? [] : [`${formatBytes(summary.free)} free`];
  return [`app ${formatBytes(summary.appBytes)}`, `${summary.running} ${formatBytes(summary.ownersBytes)}`, processCountText(summary.processCount), ...free, `app CPU ${formatCpu(usage.app.cpu)}`].join(' · ');
}

/** The line under the list: what the numbers are. */
function measureNote(measure: MemoryMeasure | undefined): string {
  if (measure === 'footprint') {
    return 'Memory is each process’s footprint, as Activity Monitor shows it (memory the system compressed included), summed over a session’s whole process tree: the CLI, its MCP servers and anything it started. In use is Activity Monitor’s Memory Used: app memory, wired and compressed. The app counts its window, helpers and terminal host (herdr-core).';
  }
  if (measure === 'working-set') {
    return 'Memory is the working set of each session’s whole process tree: the CLI, its MCP servers and anything it started. Memory shared between processes can be counted more than once. In use is everything but the available memory.';
  }
  return 'Memory is the resident memory (RSS) of each session’s whole process tree: the CLI, its MCP servers and anything it started. Memory shared between processes can be counted more than once.';
}

/** Every note under the list. */
function usageNotes(usage: Pick<ProcessUsage, 'platform' | 'memoryMeasure'> | undefined): string[] {
  const notes = [measureNote(usage?.memoryMeasure)];
  if (usage?.platform === 'win32') notes.push('CPU is not measured on Windows, and a WSL session only shows its Windows-side process.');
  return notes;
}

/** A row's bar, relative to the heaviest row; never thinner than a sliver. */
function barShare(bytes: number, maxBytes: number): number {
  return maxBytes ? Math.max(0.015, Math.min(1, bytes / maxBytes)) : 0;
}

/** Every session id in the session lists, for titles. */
function sessionsById(folders: readonly { sessions: Session[] }[] | undefined): Map<string, Session> {
  const map = new Map<string, Session>();
  for (const folder of folders || []) for (const session of folder.sessions) map.set(session.sessionId, session);
  return map;
}

function stopQuestion(owner: Pick<Owner, 'kind' | 'rssBytes' | 'processCount'>, title: string): Question {
  const what = owner.kind === 'task' ? 'task' : 'session';
  return {
    title: `Stop this ${what}?`,
    text: `“${title}” uses ${formatBytes(owner.rssBytes)} across ${processCountText(owner.processCount)}. All of them are ended, including any started in the background.`,
    yes: 'Stop',
  };
}

function forceStopQuestion(title: string): Question {
  return { title: 'Force kill?', text: `Every process of “${title}” gets SIGKILL right away: anything unsaved in them is lost.`, yes: 'Force kill' };
}

/** `force`: it was asked to end and is still there. */
function killQuestion(owner: Pick<Owner, 'kind'>, proc: Pick<OwnedProcess, 'label' | 'name' | 'pid' | 'rssBytes'>, force: boolean): Question {
  const named = `“${proc.label || proc.name}” (PID ${String(proc.pid)})`;
  if (force) return { title: 'Still running', text: `${named} is still running. Send SIGKILL?`, yes: 'Force kill' };
  const keeps = owner.kind === 'task' ? 'task' : 'session';
  return { title: 'End this process?', text: `${named} uses ${formatBytes(proc.rssBytes)}. The ${keeps} keeps running; only this process ends.`, yes: 'Kill' };
}

/** "just now", "12 min ago", "2 h ago". */
function agoText(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${String(minutes)} min ago`;
  return `${String(Math.round(minutes / 60))} h ago`;
}

// Colours, cursor moves and window titles are what a terminal draws, not text. No pattern holds the control characters
// themselves: the text is cut at each escape, and what follows it is looked at.
const ESC = '\u001b';
const BEL = '\u0007';
const DEL = '\u007f';
const CSI = /^\[[0-?]*[ -/]*[@-~]/;
const SHORT_ESCAPE = /^[@-Z\\-_]/;

/** What is left of a piece that followed an escape; `next` is the piece after the following escape. */
function afterEscape(piece: string, next: string | undefined): string {
  // A window title: it ends with a bell, or with an escape and a backslash.
  if (piece.startsWith(']')) {
    const end = piece.indexOf(BEL);
    if (end >= 0) return piece.slice(end + 1);
    if (next?.startsWith('\\')) return '';
  }
  return piece.replace(CSI.test(piece) ? CSI : SHORT_ESCAPE, '');
}

const isText = (char: string): boolean => char === '\t' || (char >= ' ' && char !== DEL);

/** The last thing a line showed: the carriage returns that end it leave empty parts. */
function shownLine(line: string): string {
  const last = line.split('\r').filter(Boolean).slice(-1).join('');
  return Array.from(last).filter(isText).join('');
}

/**
 * A task's terminal output as plain text: no escape sequences, and a line a progress bar redrew with \r shows only its
 * last state. Only the last `maxChars` are kept.
 */
function plainOutput(raw: string | null | undefined, maxChars = 60000): string {
  const text = raw ?? '';
  const tail = text.length > maxChars ? text.slice(-maxChars) : text;
  const pieces = tail.split(ESC);
  const unescaped = pieces.map((piece, i) => (i ? afterEscape(piece, pieces[i + 1]) : piece)).join('');
  return unescaped.split('\n').map(shownLine).join('\n');
}

/** "running", "stopping…", "exited 0", "exited 1", "killed (SIGTERM)", "failed: …". */
function runStateLabel(run: Pick<TaskRun, 'running' | 'stopRequested' | 'exitCode' | 'signal' | 'error' | 'state'>): string {
  if (run.running) return run.stopRequested ? 'stopping…' : 'running';
  if (run.error) return `failed: ${run.error}`;
  if (run.signal) return `killed (${run.signal})`;
  if (typeof run.exitCode === 'number') return `exited ${String(run.exitCode)}`;
  return run.state || 'not running';
}

export {
  MAX_PROCESS_ROWS,
  agoText,
  barShare,
  diskFill,
  forceStopQuestion,
  formatBytes,
  formatCpu,
  formatDisk,
  formatPercent,
  formatShare,
  formatUptime,
  hiddenProcessesText,
  killKey,
  killQuestion,
  kindLabel,
  measureNote,
  memoryHint,
  memoryLevel,
  memorySummary,
  ownerKey,
  ownerRef,
  ownerSubtitle,
  ownerTitle,
  plainOutput,
  processCountText,
  refreshInterval,
  runStateLabel,
  sessionsById,
  stopQuestion,
  usageNotes,
};
export type { Disk, MemoryMeasure, OwnedProcess, Owner, OwnerRef, ProcessUsage, Question, TaskRun };
