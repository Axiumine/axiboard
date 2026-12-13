// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plan text view of the Plan tab: the plan's own text (what plan.md held) in the app's editor,
// read with get-plan-text and saved with save-plan-text from the revision it was read at. When
// someone saved the text in between (a session, another window), nothing is overwritten: the two
// texts are shown side by side, with Keep mine (saved again on the new revision) and Take theirs.
// The same side-by-side view compares a plan.md a session wrote after the move with the text.
import { useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { CodeEditor } from '../../editor/CodeEditor';
import type { EditorHandle } from '../../editor/CodeEditor';
import { MergeView } from '../../editor/MergeView';
import { editorAvailable } from '../../editor/factories';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { own } from './tabs-calls';
import type { PlanTabState, PlanTextState } from './plan-model';
import type { ShellProject } from './shell-state';

interface TextAnswer {
  ok?: boolean;
  error?: string;
  body?: string;
  revision?: number;
  readOnly?: boolean;
  straggler?: { file: string; at: string; body: string } | null;
}

/** Read the plan's text and show it in the Plan tab (`comparing`: beside the plan.md a session wrote after the move). */
export async function openPlanText(project: ShellProject, state: PlanTabState, redraw: () => void, { comparing = false }: { comparing?: boolean } = {}): Promise<void> {
  let result: TextAnswer | null | undefined;
  try { result = await window.api.getPlanText(project.id) as TextAnswer; } catch (err) { result = { error: (err as Error).message }; }
  if (!result?.ok) { alertOnTarget(result?.error || 'Could not read the plan'); return; }
  state.text = {
    body: typeof result.body === 'string' ? result.body : '',
    revision: Number(result.revision) || 0,
    readOnly: !!result.readOnly,
    straggler: result.straggler ?? null,
    generation: (state.text?.generation ?? 0) + 1,
    status: '',
    conflict: null,
    comparing: comparing && !!result.straggler,
  };
  state.view = 'text';
  redraw();
}

/** Back to the phases, read again. */
async function closePlanText(project: ShellProject, state: PlanTabState): Promise<void> {
  state.text = null;
  state.view = 'phases';
  await own.reloadPlanAndRender(project, state);
}

interface ViewProps {
  project: ShellProject;
  state: PlanTabState;
  redraw(): void;
}

/** Two texts side by side, read only: the editor's diff, or two plain blocks without the editor. */
function SideBySide({ original, modified, id }: { original: string; modified: string; id: string }): ReactElement {
  if (editorAvailable()) return <MergeView key={id} original={original} modified={modified} layout="split" filename="plan.md" className="ws-plan-merge" />;
  return (
    <div className="ws-plan-merge ws-plan-merge--plain">
      <pre className="ws-plan-side ws-plan-side--theirs">{original}</pre>
      <pre className="ws-plan-side ws-plan-side--mine">{modified}</pre>
    </div>
  );
}

export function PlanTextView({ project, state, redraw }: ViewProps): ReactElement {
  const text = state.text as PlanTextState;
  const editor = useRef<EditorHandle | null>(null);
  const area = useRef<HTMLTextAreaElement | null>(null);
  // Typed since the last save: the "Saved" note goes.
  const [edited, setEdited] = useState(false);
  const current = (): string => (editor.current ? editor.current.text() : (area.current?.value ?? text.body));
  const update = (next: Partial<PlanTextState>): void => { state.text = { ...(state.text as PlanTextState), ...next }; redraw(); };

  const save = async (body: string, base: number): Promise<void> => {
    let result: { ok?: boolean; conflict?: boolean; revision?: number; body?: string; error?: string } | null | undefined;
    try { result = await window.api.savePlanText(project.id, body, base) as typeof result; } catch (err) { result = { error: (err as Error).message }; }
    if (result?.ok) {
      const fresh = !!(state.text as PlanTextState).conflict;
      setEdited(false);
      update({ body, revision: Number(result.revision) || base, status: 'Saved', conflict: null, generation: text.generation + (fresh ? 1 : 0) });
      await own.loadProjectPlan(project);
      return;
    }
    if (result?.conflict) {
      update({ conflict: { mine: body, theirs: typeof result.body === 'string' ? result.body : '', revision: Number(result.revision) || base } });
      return;
    }
    alertOnTarget(result?.error || 'Could not save the plan');
  };
  const leave = (): void => {
    if (!text.readOnly && !text.conflict && current() !== text.body && !confirmOnTarget('The plan text has changes that are not saved. Leave it anyway?')) return;
    void closePlanText(project, state);
  };

  const conflict = text.conflict;
  const comparing = text.comparing && text.straggler;
  return (
    <div className="ws-card ws-plan-card ws-plan-text">
      <div className="ws-card-h">
        <span className="ws-card-title">Plan text</span>
        <span className="ws-card-meta" id="plan-text-status">{text.readOnly ? 'read only' : (conflict ? 'changed meanwhile' : (edited ? '' : text.status))}</span>
        <span className="ws-flex"></span>
        {!text.readOnly && !conflict && !comparing ? (
          <button type="button" className="ws-ghost ws-ghost--sm" id="plan-text-save" title="Save the text (Cmd/Ctrl+S in the editor)" onClick={() => { void save(current(), text.revision); }}>Save</button>
        ) : null}
        <button type="button" className="ws-ghost ws-ghost--sm" id="plan-text-close" title="Back to the phases" onClick={leave}>Phases</button>
      </div>
      {conflict ? (
        <>
          <div className="ws-plan-banner ws-plan-banner--warn" id="plan-text-conflict">
            <span className="ws-plan-banner-text">The plan text was saved by someone else while you edited it. Left: the saved text. Right: yours.</span>
            <button type="button" className="ws-ghost ws-ghost--sm" id="plan-conflict-mine" onClick={() => { void save(conflict.mine, conflict.revision); }}>Keep mine</button>
            <button type="button" className="ws-ghost ws-ghost--sm" id="plan-conflict-theirs" onClick={() => update({ body: conflict.theirs, revision: conflict.revision, conflict: null, status: '', generation: text.generation + 1 })}>Take theirs</button>
          </div>
          <SideBySide id={`conflict-${conflict.revision}`} original={conflict.theirs} modified={conflict.mine} />
        </>
      ) : comparing ? (
        <>
          <div className="ws-plan-banner" id="plan-text-compare">
            <span className="ws-plan-banner-text">{`Left: the plan's text. Right: the ${text.straggler!.file} a session wrote after the move. Use it or discard it with the buttons above the tab.`}</span>
            <button type="button" className="ws-ghost ws-ghost--sm ws-ghost--muted" id="plan-compare-close" onClick={() => update({ comparing: false })}>Close</button>
          </div>
          <SideBySide id={`straggler-${text.straggler!.at}`} original={text.body} modified={text.straggler!.body} />
        </>
      ) : editorAvailable() ? (
        <CodeEditor
          key={`${project.id}:${text.generation}`}
          ref={editor}
          className="ws-plan-editor"
          doc={text.body}
          filename="plan.md"
          language="markdown"
          wrap
          readOnly={text.readOnly}
          statusBar={false}
          onChange={() => { if (!edited) setEdited(true); }}
          onSave={() => { if (!text.readOnly) void save(current(), (state.text as PlanTextState).revision); }}
        />
      ) : (
        <textarea
          key={`${project.id}:${text.generation}`}
          ref={area}
          className="ws-plan-editor ws-plan-textarea"
          defaultValue={text.body}
          readOnly={text.readOnly}
          spellCheck={false}
          onChange={() => { if (!edited) setEdited(true); }}
        />
      )}
    </div>
  );
}
