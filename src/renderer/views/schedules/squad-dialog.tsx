// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New squad…" in a project's menu: a ready-made squad of sessions
// (common/squad-presets.ts) for a goal, started where the project's or a
// track's sessions start (main.js start-squad, squad-launch.js). It looks like
// the schedule dialog and uses its styles. Typed twin of the former squad-dialog.js:
// the same functions and the same dialog (ids sq-*), in React.
//
// Beside the presets it offers the squads of agents (Settings › Agents & Squads): one of those starts one session, which
// leads the squad and starts its agents.
//
// It imports what it needs: the presets (common/squad-presets.ts), the CLIs
// (ui/utils.ts) and loadProjects (the app shell).
import { useEffect, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';
import { squadStartNote, type SquadRow, type SquadsState } from '../../../../shared/src/agent-squads';
import { narrowed } from '../../../common/narrow';
import * as SquadPresetsModule from '../../../common/squad-presets';
import { fieldsOf, isList, isRecord, present } from '../../../common/unknown-values';
import { loadProjects } from '../../app/shell/projects';
import { mountIsland, unmountIsland } from '../../app/mount';
import { alertOnTarget, appendToPageBody } from '../../ui/overlay-target';
import { LAUNCH_CLIS as DEFAULT_CLIS, escapeAttr, escapeHtml, harnessLabel } from '../../ui/utils';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { SquadModes } from './SquadModes';

interface SquadMember {
  name: string;
  role?: string;
  cli: string;
}

/** A project's tree node, as far as the dialog reads it. */
export interface SquadProject {
  id: string;
  name: string;
  tracks?: { id: string; name: string; status?: string }[] | null;
}

/** What start-squad gets from the dialog. */
export interface SquadRequest {
  projectId: string;
  trackId: string | null;
  presetId: string;
  goal: string;
  clis: Record<string, string>;
}

const isMember = (value: unknown): value is SquadMember => isRecord(value) && typeof value.name === 'string' && typeof value.cli === 'string';
const isPresets = (value: unknown): value is Record<string, SquadMember[]> => isRecord(value) && Object.values(value).every((members) => isList(members) && members.every(isMember));

/** common/squad-presets.ts's presets (a UMD module: its module.exports is the default export). */
const squadPresets = (): Record<string, SquadMember[]> => {
  const module: { default?: unknown; SQUAD_PRESETS?: unknown } = SquadPresetsModule;
  return narrowed(fieldsOf(module.default ?? module).SQUAD_PRESETS, isPresets, 'the squad presets');
};

const launchClis = (): readonly string[] => DEFAULT_CLIS;

/** A CLI for each member of a preset: its own, or the one in `chosen` for its name. */
export function squadMembersHtml(presetId: string, chosen: Record<string, string> = {}): string {
  return present(squadPresets()[presetId], 'squad preset')
    .map(({ name, cli }) => {
      const current = chosen[name] || cli;
      const options = launchClis()
        .map((id) => `<option value="${escapeAttr(id)}"${id === current ? ' selected' : ''}>${escapeHtml(harnessLabel(id))}</option>`)
        .join('');
      return `<label><span>${escapeHtml(name)}</span><select class="settings-select" data-member="${escapeAttr(name)}">${options}</select></label>`;
    })
    .join('');
}

/** The dialog's markup, as a string (the dialog itself is SquadDialog). */
export function squadDialogHtml(project: SquadProject): string {
  const presets = Object.entries(squadPresets())
    .map(([id, members]) => {
      const label = `${id}: ${members.map((one) => one.name).join(', ')}`;
      return `<option value="${escapeAttr(id)}">${escapeHtml(label)}</option>`;
    })
    .join('');
  const tracks = (project.tracks || [])
    .filter((track) => track.status !== 'done')
    .map((track) => `<option value="${escapeAttr(track.id)}">${escapeHtml(track.name)}</option>`)
    .join('');
  const field = (label: string, description: string, control: string, wide = false): string => `
    <div class="settings-field${wide ? ' settings-field-wide' : ''}">
      <div class="settings-field-info"><span class="settings-label">${label}</span><div class="settings-description">${description}</div></div>
      ${control}
    </div>`;
  return `
    <h3>New squad — ${escapeHtml(project.name)}</h3>
    ${field('Preset', 'The lead splits the goal and gives the others their tasks; the reviewer reviews them.', `<div class="settings-field-control"><select class="settings-select" id="sq-preset">${presets}</select></div>`)}
    ${field('Goal', 'What the squad must do. Every session gets it in its first prompt.', '<div class="settings-field-control"><textarea class="settings-input sd-prompt" id="sq-goal" rows="5" placeholder="What should the squad do?"></textarea></div>', true)}
    ${field('Track', "Its sessions land here and start where the track's sessions start", `<div class="settings-field-control"><select class="settings-select" id="sq-track"><option value="">General</option>${tracks}</select></div>`)}
    ${field('CLI', 'For each session of the squad', `<div class="settings-field-control sd-time-row" id="sq-members">${squadMembersHtml('pair')}</div>`, true)}
    <div class="sd-error" id="sq-error" hidden></div>
    <div class="new-session-actions">
      <span class="ws-flex"></span>
      <button type="button" class="new-session-cancel-btn">Cancel</button>
      <button type="button" class="new-session-start-btn">Start squad</button>
    </div>`;
}

/** What start-squad gets from the dialog's values. */
export function squadRequest(project: { id: string }, { presetId, goal, trackId, clis }: { presetId: string; goal: string; trackId?: string | null; clis: Record<string, string> }): SquadRequest {
  return { projectId: project.id, trackId: trackId || null, presetId, goal, clis };
}

/** One member's CLI choice: the options of every launchable CLI, `current` selected. */
function MemberSelect({ member, current }: Readonly<{ member: string; current: string }>): ReactElement {
  return (
    <select className="settings-select" data-member={member} defaultValue={current}>
      {launchClis().map((id) => (
        <option key={id} value={id}>
          {harnessLabel(id)}
        </option>
      ))}
    </select>
  );
}

/** The fields the dialog reads when the squad starts. */
interface SquadFields {
  goal: RefObject<HTMLTextAreaElement | null>;
  track: RefObject<HTMLSelectElement | null>;
  members: RefObject<HTMLDivElement | null>;
}

/** The CLI each member's select holds. */
const chosenClis = (members: HTMLDivElement | null): Record<string, string> => Object.fromEntries([...present(members, 'members').querySelectorAll<HTMLSelectElement>('select[data-member]')].map((select) => [String(select.dataset.member), select.value]));

/** What the start of a squad changes in the dialog. */
interface StartUi {
  presetId: string;
  busy: { current: boolean };
  setBusy(busy: boolean): void;
  setError(error: string): void;
  close(): void;
}

async function startFrom(project: SquadProject, fields: SquadFields, ui: StartUi): Promise<void> {
  if (ui.busy.current) return;
  const goal = present(fields.goal.current, 'goal').value;
  if (!goal.trim()) {
    ui.setError('Write the goal of the squad.');
    return;
  }
  ui.busy.current = true;
  ui.setBusy(true);
  const result = await window.api.startSquad(
    squadRequest(project, {
      presetId: ui.presetId,
      goal,
      trackId: present(fields.track.current, 'track').value,
      clis: chosenClis(fields.members.current),
    }),
  );
  // Sessions that started keep running: the dialog closes, and says what did not start.
  if (result?.sessions?.length || !result?.error) {
    ui.close();
    void loadProjects();
    if (result?.error) alertOnTarget(result.error);
    return;
  }
  ui.busy.current = false;
  ui.setBusy(false);
  ui.setError(result.error);
}

/** The dialog's fields, state, start and keys. */
function useSquadDialog(project: SquadProject, presetId: string, onClose: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const closed = useRef(false);
  const goalRef = useRef<HTMLTextAreaElement>(null);
  const trackRef = useRef<HTMLSelectElement>(null);
  const membersRef = useRef<HTMLDivElement>(null);

  const close = (): void => {
    if (closed.current) return;
    closed.current = true;
    stopKeys.current?.();
    onClose();
  };
  const start = (): Promise<void> => startFrom(project, { goal: goalRef, track: trackRef, members: membersRef }, { presetId, busy: busyRef, setBusy, setError, close });

  const startRef = useRef(start);
  startRef.current = start;
  const closeRef = useRef(close);
  closeRef.current = close;
  // Stops the key listener (on this document and the sidebar window's).
  const stopKeys = useRef<(() => void) | null>(null);
  const keyHandler = useRef((e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeRef.current();
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void startRef.current();
  });

  useEffect(() => {
    const handler = keyHandler.current;
    stopKeys.current = listenOnBothWindows('document', 'keydown', handler);
    const timer = setTimeout(() => goalRef.current?.focus(), 0);
    return () => {
      stopKeys.current?.();
      clearTimeout(timer);
    };
  }, []);

  return { error, busy, goalRef, trackRef, membersRef, start, close };
}

/** What the dialog offers beside the presets: the squads of agents that can start, and the CLI that leads one. */
interface AgentSquadsOffered {
  squads: SquadRow[];
  leadCli: string;
}

const NONE_OFFERED: AgentSquadsOffered = { squads: [], leadCli: 'claude' };

const isState = (value: unknown): value is SquadsState => isRecord(value) && isList(value.squads);

/** They come a moment after the dialog; without them it has the presets. */
function useAgentSquads(): AgentSquadsOffered {
  const [offered, setOffered] = useState(NONE_OFFERED);
  useEffect(() => {
    let isOpen = true;
    void window.api.getAgentSquads().then((state: unknown) => {
      if (isOpen && isState(state)) setOffered({ squads: state.squads.filter(({ problem }) => problem === ''), leadCli: state.leadCli });
    });
    return () => {
      isOpen = false;
    };
  }, []);
  return offered;
}

/** Which squad: its lead and the others. */
function presetRow(presets: Record<string, SquadMember[]>, squads: readonly SquadRow[], presetId: string, onPick: (presetId: string) => void): ReactElement {
  const squad = squads.find(({ id }) => id === presetId);
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">Preset</span>
        <div className="settings-description">{squad ? squadStartNote(squad) : 'The lead splits the goal and gives the others their tasks; the reviewer reviews them.'}</div>
      </div>
      <div className="settings-field-control">
        <select className="settings-select" id="sq-preset" value={presetId} onChange={(e) => onPick(e.target.value)}>
          {Object.entries(presets).map(([id, list]) => (
            <option key={id} value={id}>{`${id}: ${list.map((one) => one.name).join(', ')}`}</option>
          ))}
          {squads.length > 0 && (
            <optgroup label="Squads of agents">
              {squads.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
    </div>
  );
}

/** The goal of the squad and the track it goes in. */
function goalRows(project: SquadProject, goalRef: SquadFields['goal'], trackRef: SquadFields['track'], onTrack: (trackId: string) => void): ReactElement {
  return (
    <>
      <div className="settings-field settings-field-wide">
        <div className="settings-field-info">
          <span className="settings-label">Goal</span>
          <div className="settings-description">What the squad must do. Every session gets it in its first prompt.</div>
        </div>
        <div className="settings-field-control">
          <textarea ref={goalRef} className="settings-input sd-prompt" id="sq-goal" rows={5} placeholder="What should the squad do?"></textarea>
        </div>
      </div>
      <div className="settings-field">
        <div className="settings-field-info">
          <span className="settings-label">Track</span>
          <div className="settings-description">Its sessions land here and start where the track's sessions start</div>
        </div>
        <div className="settings-field-control">
          <select ref={trackRef} className="settings-select" id="sq-track" onChange={(e) => onTrack(e.target.value)}>
            <option value="">General</option>
            {(project.tracks || [])
              .filter((track) => track.status !== 'done')
              .map((track) => (
                <option key={track.id} value={track.id}>
                  {track.name}
                </option>
              ))}
          </select>
        </div>
      </div>
    </>
  );
}

/** The CLI of each session of the squad: the one chosen for its name, else the preset's. */
function membersRow({ list, presetId, members, membersRef, onChange }: { list: SquadMember[]; presetId: string; members: Record<string, string>; membersRef: SquadFields['members']; onChange: () => void }): ReactElement {
  return (
    <div className="settings-field settings-field-wide">
      <div className="settings-field-info">
        <span className="settings-label">CLI</span>
        <div className="settings-description">For each session of the squad</div>
      </div>
      <div ref={membersRef} className="settings-field-control sd-time-row" id="sq-members" onChange={onChange}>
        {list.map(({ name, cli }) => (
          <label key={`${presetId}/${name}/${cli}`}>
            <span>{name}</span>
            <MemberSelect member={name} current={members[name] || cli} />
          </label>
        ))}
      </div>
    </div>
  );
}

function SquadDialog({ project, firstId, onClose }: Readonly<{ project: SquadProject; firstId: string; onClose: () => void }>): ReactElement {
  const presets = squadPresets();
  const { squads, leadCli } = useAgentSquads();
  const [presetId, setPresetId] = useState(firstId);
  const [members, setMembers] = useState<Record<string, string>>({});
  const [trackId, setTrackId] = useState('');
  const d = useSquadDialog(project, presetId, onClose);

  const list = presets[presetId] ?? [{ name: 'lead', cli: leadCli }];
  const keepMembers = (): void => setMembers(chosenClis(d.membersRef.current));
  // A member of the next preset with the same name keeps the CLI chosen for it.
  const pickPreset = (next: string): void => {
    keepMembers();
    setPresetId(next);
  };

  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog schedule-dialog" role="dialog" aria-modal="true">
        <h3>New squad — {project.name}</h3>
        {presetRow(presets, squads, presetId, pickPreset)}
        {goalRows(project, d.goalRef, d.trackRef, setTrackId)}
        {membersRow({ list, presetId, members, membersRef: d.membersRef, onChange: keepMembers })}
        <SquadModes projectId={project.id} trackId={trackId} clis={list.map(({ name, cli }) => members[name] || cli)} />
        <div className="sd-error" id="sq-error" hidden={d.error === null}>
          {d.error ?? ''}
        </div>
        <div className="new-session-actions">
          <span className="ws-flex"></span>
          <button type="button" className="new-session-cancel-btn" onClick={d.close}>
            Cancel
          </button>
          <button
            type="button"
            className="new-session-start-btn"
            disabled={d.busy}
            onClick={() => {
              void d.start();
            }}
          >
            Start squad
          </button>
        </div>
      </div>
    </div>
  );
}

/** Open the dialog in the page's body, as legacy does, on a preset or a squad of agents; it removes itself when it closes. */
export function showSquadDialog(project: SquadProject, firstId = 'pair'): void {
  const container = document.createElement('div');
  // A container with no class: it stays in this page's body and brings nothing forward.
  appendToPageBody(container);
  const onClose = (): void => {
    unmountIsland(container);
    container.remove();
  };
  mountIsland(container, <SquadDialog project={project} firstId={firstId} onClose={onClose} />, { sync: true });
}
