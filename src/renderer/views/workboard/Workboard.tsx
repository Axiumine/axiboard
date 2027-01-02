// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Workboard: its boards and its tables, one at a time, with the switch between them. It asks everything of its
// hosts, so that the page of a paired device shows the same.
import { useCallback, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { Board } from './board';
import { Tables } from './data/Tables';
import type { TablesHost } from './data/host';
import type { WorkboardHost } from './host';

const PARTS = [
  { id: 'canvas', label: 'Canvas' },
  { id: 'tables', label: 'Tables' },
] as const;
type Part = (typeof PARTS)[number]['id'];

const keyOf = (projectId: string): string => `workboard.part.${projectId}`;
const isPart = (value: unknown): value is Part => PARTS.some(({ id }) => id === value);

/** The part that is shown, as it was left on this device. */
function usePart(projectId: string): [Part, (part: Part) => void] {
  const [part, setPart] = useState<Part>(() => {
    const kept = localStorage.getItem(keyOf(projectId));
    return isPart(kept) ? kept : 'canvas';
  });
  const show = useCallback(
    (next: Part) => {
      localStorage.setItem(keyOf(projectId), next);
      setPart(next);
    },
    [projectId],
  );
  return [part, show];
}

/** The arrows go from one to the other, as in any row of tabs. */
function besideOf(part: Part, { key }: KeyboardEvent): Part | null {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[key];
  const at = PARTS.findIndex(({ id }) => id === part);
  return step === undefined ? null : (PARTS[(at + step + PARTS.length) % PARTS.length]?.id ?? null);
}

function Switch({ part, onShow }: Readonly<{ part: Part; onShow: (part: Part) => void }>): ReactElement {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const next = besideOf(part, event);
    if (!next) return;
    event.preventDefault();
    onShow(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-part="${next}"]`)?.focus();
  };
  return (
    <div className="wb-parts" role="tablist" aria-label="Workboard" tabIndex={-1} onKeyDown={onKeyDown}>
      {PARTS.map(({ id, label }) => (
        <button key={id} type="button" role="tab" data-part={id} aria-selected={id === part} tabIndex={id === part ? 0 : -1} className={id === part ? 'on' : undefined} onClick={() => onShow(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

interface Props {
  host: WorkboardHost;
  tables: TablesHost;
  projectId: string;
}

export function Workboard({ host, tables, projectId }: Readonly<Props>): ReactElement {
  const [part, show] = usePart(projectId);
  return (
    <div className="wb-tab-root">
      <Switch part={part} onShow={show} />
      {part === 'canvas' ? <Board host={host} projectId={projectId} /> : <Tables host={tables} projectId={projectId} />}
    </div>
  );
}
