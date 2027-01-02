// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { textMatcher, textSearchOf } from '@axiboard/shared/list-search';
import type { Folder, Project, Session } from '@axiboard/shared/remote/dto';

import { demoSession, ROOTS } from '../sample/projects';
import type { Answers, DemoContext } from '../types';
import type { DemoWorld } from '../world';
import { submit } from './terminal';

// Projects, their sessions and what runs, from the demo's world.

const listed = (world: DemoWorld, archived: unknown) => world.sessions.filter((s) => archived || !s.archived);

function folders(world: DemoWorld, archived: unknown): Folder[] {
  const byPath = new Map<string, Session[]>();
  for (const session of listed(world, archived)) byPath.set(session.projectPath, [...(byPath.get(session.projectPath) ?? []), session]);
  return [...byPath].map(([projectPath, sessions]) => ({ folder: projectPath.replaceAll('/', '-'), projectPath, sessions }));
}

const tree = (world: DemoWorld, archived: unknown): { projects: Project[] } => ({
  projects: world.projects.map((p) => ({ ...p, sessions: listed(world, archived).filter((s) => s.projectId === p.id) })),
});

const states = (world: DemoWorld) =>
  Object.entries(world.running).map(([sessionId, run]) => ({
    sessionId,
    busy: run.busy,
    attention: run.attention,
    exited: false,
    starting: false,
    context: run.tokens ? { tokens: run.tokens, window: null } : null,
  }));

const find = (world: DemoWorld, id: string) => world.sessions.find((s) => s.sessionId === id);

/** Changes one session and tells the lists; false for a session that is not there. */
function change({ world, emit }: DemoContext, id: string, run: (session: Session) => void): boolean {
  const session = find(world, id);
  if (!session) return false;
  run(session);
  emit('projects-changed', 'sessions');
  return true;
}

/** Resume, fork or a new one: the session that runs now. */
function launch(context: DemoContext, [spec]: any[]): { sessionId: string } {
  const { world, emit } = context;
  const known = find(world, spec.sessionId);
  const sessionId = known && spec.mode !== 'fork' ? known.sessionId : `demo-new-${++world.seq}`;
  if (!find(world, sessionId)) {
    const projectId = known?.projectId ?? spec.projectId ?? 'trail';
    const path = known?.projectPath ?? spec.projectPath ?? ROOTS.trail;
    const terminal = spec.runtime === 'terminal' ? { type: 'terminal' } : {};
    world.sessions.unshift(demoSession({ id: sessionId, name: known ? `${known.name} (fork)` : 'New demo session', projectId, path, prompt: spec.initialPrompt ?? '', minutes: 0, runtime: spec.runtime, ...terminal }, Date.now()));
    world.transcripts[sessionId] = [...(world.transcripts[known?.sessionId ?? ''] ?? [])];
  }
  world.running[sessionId] = { busy: false, attention: false, tokens: 0 };
  emit('projects-changed', 'sessions');
  if (spec.initialPrompt) submit(context, sessionId, spec.initialPrompt);
  return { sessionId };
}

function read(world: DemoWorld, id: string, from = 0) {
  const entries = world.transcripts[id] ?? [];
  return { entries: entries.slice(from), cursor: entries.length, earlier: 0 };
}

function viewing({ world, emit }: DemoContext, [id]: any[]) {
  if (world.ready.delete(id)) emit('session-notices-changed', { ready: [...world.ready], attention: [] });
  return true;
}

function preview(world: DemoWorld, id: string): string {
  const last = world.transcripts[id]?.at(-1)?.message.content;
  if (typeof last === 'string') return last;
  return Array.isArray(last) ? String(last[0]?.text ?? '') : '';
}

export const SESSIONS: Answers = {
  'get-projects': ({ world }, [archived]) => folders(world, archived),
  'get-project-tree': ({ world }, [archived]) => tree(world, archived),
  'get-session-states': ({ world }) => states(world),
  'get-active-sessions': ({ world }) => Object.keys(world.running),
  'get-session-notices': ({ world }) => ({ ready: [...world.ready], attention: [] }),
  'get-session-previews': ({ world }, [ids]) => Object.fromEntries((ids as string[]).map((id) => [id, preview(world, id)])),
  'get-session-alerts': () => [],
  'list-pending-diffs': () => [],
  'get-confirmations': () => [],
  'get-voice-thinkers': () => [],
  'get-screen-questions': () => ({ can: 'nothing', questions: [] }),
  'set-viewing': viewing,
  'read-session-tail': ({ world }, [id]) => read(world, id),
  'read-session-entries': ({ world }, [id, cursor]) => read(world, id, cursor ?? 0),
  'launch-session': launch,
  'search-session-ids': ({ world }, [query]) =>
    world.sessions
      .map((s) => s.sessionId)
      .filter((id) =>
        JSON.stringify(world.transcripts[id] ?? [])
          .toLowerCase()
          .includes(String(query).toLowerCase()),
      ),
  'find-sessions': ({ world }, [query, options]) => {
    const { matches, error } = textMatcher(String(query), textSearchOf(options));
    if (error !== null) return { error };
    return { ids: world.sessions.filter((s) => matches(s.name || s.aiTitle || s.summary) || matches(JSON.stringify(world.transcripts[s.sessionId] ?? []))).map((s) => s.sessionId) };
  },
  'stop-session': ({ world, emit }, [id]) => {
    delete world.running[id];
    emit('process-exited', id);
    return { ok: true };
  },
  'toggle-star': (context, [id]) => ({ ok: change(context, id, (s) => (s.starred = s.starred ? 0 : 1)) }),
  'rename-session': (context, [id, name]) => ({ ok: change(context, id, (s) => (s.name = name || s.name)) }),
  'archive-session': (context, [id, archived]) => ({ ok: change(context, id, (s) => (s.archived = archived)) }),
  'get-effective-settings': () => ({}),
  'get-harnesses': () => [
    { id: 'claude', label: 'Claude Code', enabled: true },
    { id: 'codex', label: 'Codex', enabled: true },
  ],
};
