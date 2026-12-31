// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A track's row on the Settings tab: its colour, its name (saved on Enter or when the field loses
// focus), where its sessions start, the CLI for new sessions, Done / Reopen and Delete.
import { useLayoutEffect, useRef } from 'react';
import type { Harness } from '../../../../shared/src/remote/dto-files';
import { useDraw, useDrawField, useDrawRef, useDrawState } from './draw';
import { flushSync } from 'react-dom';
import type { ReactElement, RefObject } from 'react';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { mountIsland } from '../../app/mount';
import { pathBasename } from '../projects/helpers';
import { DefaultAgentSelect, useDefaultAgent } from '../agent-profiles/DefaultAgentSelect';
import { CwdField } from './CwdField';
import { call } from './shell-page';
import type { ShellProject, ShellTrack } from './shell-state';
import { more } from './tabs-page';
import { alertOnTarget } from '../../ui/overlay-target';
import { usePainter } from '../../theme/react';

interface CliOption {
  id: string;
  label: string;
}

/** Change a track through main; false when main refused (the user has been told). */
async function patchTrack(track: ShellTrack, fields: Record<string, unknown>): Promise<boolean> {
  const result = await window.api.updateTrack(track.id, fields);
  if (result?.error) {
    alertOnTarget(result.error);
    return false;
  }
  more.loadProjects();
  return true;
}

/** The CLIs a new session of the track can use: "Ask each time", the enabled harnesses, and the track's own when it is neither. */
function cliOptions(track: ShellTrack, harnesses: Array<{ id: string; label: string }>): CliOption[] {
  const options: CliOption[] = [{ id: '', label: 'Ask each time' }, ...harnesses.map((h) => ({ id: h.id, label: h.label }))];
  if (track.cli && !options.some((o) => o.id === track.cli)) options.push({ id: track.cli, label: track.cli });
  return options;
}

const rowClass = (track: ShellTrack): string => 'ws-item ws-trow' + (track.status === 'done' ? ' done' : '');

/** The CLI the row's select shows, and the harnesses it offers: asked once per row and draw. */
function useCliChoice(track: ShellTrack, anchor: RefObject<HTMLSpanElement | null>) {
  const [harnesses, setHarnesses] = useDrawState<Array<{ id: string; label: string }>>(() => [{ id: 'claude', label: 'Claude' }]);
  const [cli, setCli] = useDrawState(track.cli || '');
  const asked = useDrawRef(false);
  const draw = useDraw();
  useLayoutEffect(() => {
    // Once per row and draw, even where React runs an effect twice (StrictMode in development).
    if (asked.current) return;
    asked.current = true;
    window.api
      .getHarnesses()
      .then((list: Harness[] | null | undefined) => {
        if (!anchor.current?.isConnected) return;
        flushSync(() => {
          setHarnesses((list || []).filter((h) => h.enabled));
          setCli(track.cli || '');
        });
      })
      .catch(() => {
        /* the CLI list is a hint */
      });
  }, [draw]); // eslint-disable-line react-hooks/exhaustive-deps -- asked once per draw of the row: what the answer is put into is that draw's own
  return { harnesses, cli, setCli };
}

interface CliSelectProps {
  track: ShellTrack;
  harnesses: Array<{ id: string; label: string }>;
  cli: string;
  onPick: (cli: string) => void;
}

/** The CLI for new sessions of the track, saved as it is picked. */
function CliSelect({ track, harnesses, cli, onPick }: Readonly<CliSelectProps>): ReactElement {
  return (
    <select
      className="ws-select ws-trow-cli"
      title="CLI for new sessions"
      value={cli}
      onChange={(e) => {
        onPick(e.currentTarget.value);
        void patchTrack(track, { cli: e.currentTarget.value || null });
      }}
    >
      {cliOptions(track, harnesses).map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** The default agent of the track; not there while no agent can start a session. */
function TrackAgent({ project, track }: Readonly<{ project: ShellProject; track: ShellTrack }>): ReactElement {
  const value = useDefaultAgent({ scope: 'track', projectId: project.id, scopeId: track.id });
  return <DefaultAgentSelect value={value} className="ws-select ws-trow-cli" none="Project’s agent" />;
}

/** Done / Reopen and Delete. */
function TrackButtons({ project, track }: Readonly<{ project: ShellProject; track: ShellTrack }>): ReactElement {
  return (
    <>
      <button type="button" className="ws-ghost ws-ghost--sm ws-trow-status" onClick={() => more.toggleTrackDone(project, track, (fields) => patchTrack(track, fields))}>
        {track.status === 'done' ? 'Reopen' : 'Done'}
      </button>
      <button type="button" className="ws-ghost ws-ghost--sm ws-trow-delete" title="Delete track" onClick={() => more.deleteTrackFlow(project, track)}>
        <Icon svg={PICONS.trash(13)} />
      </button>
    </>
  );
}

/** What a track row holds. */
export function TrackSettingsRowParts({ project, track }: Readonly<{ project: ShellProject; track: ShellTrack }>): ReactElement {
  const painter = usePainter();
  const colors = call.trackColors(project, track);
  const nameInput = useRef<HTMLInputElement | null>(null);
  const anchor = useRef<HTMLSpanElement | null>(null);
  const [nameAtDraw] = useDrawState(track.name);
  useDrawField(nameInput, 'value', nameAtDraw);
  const { harnesses, cli, setCli } = useCliChoice(track, anchor);
  const inherited = project.defaultCwd || project.root;
  return (
    <>
      <span className="ws-trow-dot" style={painter.style({ background: colors.fg })} ref={anchor}></span>
      <input
        type="text"
        className="ws-input ws-trow-name"
        defaultValue={nameAtDraw}
        spellCheck={false}
        title="Rename (Enter or click away to save)"
        ref={nameInput}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        onBlur={(e) => {
          const input = e.currentTarget;
          const name = input.value.trim();
          if (name && name !== track.name) void patchTrack(track, { name });
          else input.value = track.name;
        }}
      />
      <CwdField
        className="ws-trow-field"
        project={project}
        current={track.cwd}
        firstOptionLabel={`Project default (${pathBasename(inherited)})`}
        extraOptions={project.defaultCwd ? [{ value: project.root, label: `Project folder (${pathBasename(project.root)})` }] : []}
        onChange={(cwd) => {
          void patchTrack(track, { cwd });
        }}
      />
      <CliSelect track={track} harnesses={harnesses} cli={cli} onPick={setCli} />
      <TrackAgent project={project} track={track} />
      <TrackButtons project={project} track={track} />
    </>
  );
}

export function TrackSettingsRow(props: Readonly<{ project: ShellProject; track: ShellTrack }>): ReactElement {
  return (
    <div className={rowClass(props.track)}>
      <TrackSettingsRowParts {...props} />
    </div>
  );
}

/** The row as an element of its own (legacy buildTrackSettingsRow): the row is the root's container. */
export function buildTrackSettingsRow(project: ShellProject, track: ShellTrack): HTMLElement {
  const row = document.createElement('div');
  row.className = rowClass(track);
  mountIsland(row, <TrackSettingsRowParts project={project} track={track} />, { sync: true });
  return row;
}
