// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Export…: every file of the folder that will be saved, and what was taken out of it, before anything is written.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { PACKAGE_WORDS, exportTitle, exportedText, removedLines } from '../../../../shared/src/agents-learn-package';
import type { AgentExportPreview } from '../../../common/ipc/agents-package-api';
import { present } from '../../../common/present';
import { textIn } from '../../../common/unknown-values';
import { FormDialog } from '../../ui/FormDialog';
import { alertOnTarget } from '../../ui/overlay-target';
import { openInBody } from '../dialogs/open-in-body';
import { PackageFiles, PackageLines } from './package-parts';

interface Read {
  preview: AgentExportPreview | null;
  error: string;
}

/** The preview, made again when the choice of the memory changes. */
function usePreview(id: string, includeMemory: boolean): Read {
  const [read, setRead] = useState<Read>({ preview: null, error: '' });
  useEffect(() => {
    let isCurrent = true;
    setRead({ preview: null, error: '' });
    void window.api
      .previewAgentExport(id, includeMemory)
      .then((answer) => {
        if (isCurrent) setRead('error' in answer ? { preview: null, error: answer.error } : { preview: answer, error: '' });
      })
      .catch((error: unknown) => {
        if (isCurrent) setRead({ preview: null, error: textIn(error) });
      });
    return () => {
      isCurrent = false;
    };
  }, [id, includeMemory]);
  return read;
}

function Preview({ preview }: Readonly<{ preview: AgentExportPreview }>): ReactElement {
  const removed = removedLines(preview.removed);
  return (
    <>
      <PackageFiles files={preview.files} />
      {removed.length ? <PackageLines title={PACKAGE_WORDS.takenOut} lines={removed} isWarning /> : <div className="agp-dim">{PACKAGE_WORDS.nothingTaken}</div>}
      <PackageLines title={PACKAGE_WORDS.leftOut} lines={preview.leftOut} />
    </>
  );
}

function ExportDialog({ id, name, onClose }: Readonly<{ id: string; name: string; onClose: () => void }>): ReactElement {
  const [includeMemory, setIncludeMemory] = useState(false);
  const { preview, error } = usePreview(id, includeMemory);
  const save = async (): Promise<void> => {
    // canSubmit: only what is shown is saved.
    const answer = await window.api.saveAgentExport(id, includeMemory, present(preview, 'preview').hash);
    if ('error' in answer) throw new Error(answer.error);
    if ('canceled' in answer) return;
    onClose();
    alertOnTarget(exportedText(answer.folder));
  };
  return (
    <FormDialog title={exportTitle(name)} primaryLabel="Save…" className="agp-package" onSubmit={save} onCancel={onClose} canSubmit={() => !!preview}>
      <label className="agp-package-check">
        <input type="checkbox" checked={includeMemory} onChange={(event) => setIncludeMemory(event.target.checked)} />
        {PACKAGE_WORDS.includeMemory}
      </label>
      {error ? <div role="alert">{error}</div> : null}
      {!preview && !error ? <div className="agp-dim">{PACKAGE_WORDS.reading}</div> : null}
      {preview ? <Preview preview={preview} /> : null}
    </FormDialog>
  );
}

export function openExportDialog(agent: { id: string; name: string }): void {
  openInBody((close) => <ExportDialog id={agent.id} name={agent.name} onClose={close} />, { holdsFocus: true });
}
