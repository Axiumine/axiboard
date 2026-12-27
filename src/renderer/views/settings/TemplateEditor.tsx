// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The window of Settings where a prompt of the app is written the user's own
// way (the improver's, the installers'): the app's Markdown editor (wrapped,
// never re-created), or a textarea where it is not loaded, with what its
// placeholders stand for under it (the children).
import * as React from 'react';
import { editor, editorAvailable } from '../../editor/factories';
import { OverlayPortal } from '../../ui/overlay-target';
import { listenOnBothWindows } from '../sidebar/owner-document';

export interface TemplateEditorProps {
  /** Its name: "Improver prompt". */
  title: string;
  /** What is in it when it opens, and what Reset to default puts there. */
  text: string;
  usual: string;
  max: number;
  /** Saves the prompt, null for the default one; why not, or null when it did. */
  save: (text: string | null) => Promise<string | null>;
  onClose: () => void;
  children: React.ReactNode;
}

interface Written {
  text(): string;
  setText(text: string): void;
  focus(): void;
}

/** The editor in `host`, or the textarea already there. */
function editorIn(host: HTMLElement, text: string): Written {
  const area = host.querySelector('textarea');
  if (area) {
    area.value = text;
    return {
      text: () => area.value,
      setText: (next) => {
        area.value = next;
      },
      focus: () => {
        area.focus();
      },
    };
  }
  const view = editor.createCodeEditor(host, { doc: text, language: 'markdown', wrap: true });
  return {
    text: () => editor.getText(view),
    setText: (next) => {
      editor.setText(view, next);
    },
    focus: () => {
      (view as { focus(): void }).focus();
    },
  };
}

/** Escape closes and the editor's own Save saves, wherever the dialog's window is. */
function useCloseAndSave(host: HTMLElement, onClose: () => void, submit: () => Promise<void>): void {
  // Bound again at each draw, so that they save and close as the last one does.
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        event.preventDefault();
        onClose();
      }
    };
    const onSave = (event: Event): void => {
      event.stopPropagation();
      void submit();
    };
    const stopKeys = listenOnBothWindows('document', 'keydown', onKey, { capture: true });
    host.addEventListener('cm-save', onSave);
    return () => {
      stopKeys();
      host.removeEventListener('cm-save', onSave);
    };
  });
}

/** The row of the dialog's buttons. */
function Actions({ onReset, onCancel, onSave }: Readonly<{ onReset: () => void; onCancel: () => void; onSave: () => void }>): React.ReactElement {
  return (
    <div className="add-project-actions">
      <button type="button" className="add-project-cancel-btn" data-act="default" onClick={onReset}>
        Reset to default
      </button>
      <span className="pi-spacer"></span>
      <button type="button" className="add-project-cancel-btn" data-act="cancel" onClick={onCancel}>
        Cancel
      </button>
      <button type="button" className="add-project-add-btn" data-act="save" onClick={onSave}>
        Save
      </button>
    </div>
  );
}

/** The buttons, once there is an element to write in; with Escape and the editor's own Save. */
function Buttons({ host, title, text, usual, max, save, onClose }: Readonly<Omit<TemplateEditorProps, 'children'> & { host: HTMLElement }>): React.ReactElement {
  const [written] = React.useState(() => editorIn(host, text));
  const [error, setError] = React.useState<string | null>(null);
  const submit = async (): Promise<void> => {
    const now = written.text();
    if (!now.trim()) setError(`The ${title.toLowerCase()} is empty: Reset to default to start again.`);
    else if (now.length > max) setError(`Longer than ${max} characters.`);
    else {
      const wrong = await save(now === usual ? null : now);
      if (wrong) setError(wrong);
      else onClose();
    }
  };
  React.useEffect(() => {
    written.focus();
  }, [written]);
  useCloseAndSave(host, onClose, submit);
  return (
    <>
      <div className="gg-dialog-error" role="alert" hidden={error === null}>
        {error}
      </div>
      <Actions
        onReset={() => {
          written.setText(usual);
        }}
        onCancel={onClose}
        onSave={() => {
          void submit();
        }}
      />
    </>
  );
}

export function TemplateEditor({ children, ...editing }: Readonly<TemplateEditorProps>): React.ReactElement {
  const [host, setHost] = React.useState<HTMLDivElement | null>(null);
  return (
    <OverlayPortal kind="dialog">
      <div className="add-project-overlay gg-dialog-overlay" data-react-owned="">
        <div className="add-project-dialog gg-dialog pi-dialog pi-template-dialog" role="dialog" aria-modal="true" aria-label={editing.title}>
          <h3>{editing.title}</h3>
          <div className="gg-dialog-body">
            <div className="pi-template-host" ref={setHost}>
              {editorAvailable() ? null : <textarea className="gg-field-input pi-text"></textarea>}
            </div>
            <div className="pi-placeholders">{children}</div>
          </div>
          {host ? <Buttons host={host} {...editing} /> : null}
        </div>
      </div>
    </OverlayPortal>
  );
}
