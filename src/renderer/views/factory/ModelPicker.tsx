// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog that picks an OpenRouter model for a stage that runs on OpenCode: the list with its prices, context and tools.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { ProviderModel } from '../../../common/factory/types';
import type { FactoryModels } from '../../../common/ipc/factory-api';
import { factoryApi } from './api';
import { DialogFrame, ErrorLine, openDialog } from './dialog';
import { contextText, copyText, filterModels, priceText } from '../../../../shared/src/factory-model-list';
import { errorMessage } from './use-request';

interface PickerOptions {
  /** The model chosen now (its id, without openrouter/), or null. */
  current: string | null;
  onPick: (id: string) => void;
}

type Loaded = { models: FactoryModels } | { error: string } | null;

/** The model list, read once when the dialog opens and again on every Refresh. */
function useModelList(): { loaded: Loaded; busy: boolean; reload: () => void } {
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [busy, setBusy] = useState(true);
  const [again, setAgain] = useState<{ refresh: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    setBusy(true);
    void factoryApi().factoryModels('openrouter', { refresh: again !== null })
      .then((answer): Loaded => ('error' in answer ? { error: answer.error } : { models: answer }), (cause: unknown): Loaded => ({ error: errorMessage(cause) }))
      .then((result) => {
        if (!live) return;
        setLoaded(result);
        setBusy(false);
      });
    return () => { live = false; };
  }, [again]);
  return { loaded, busy, reload: () => setAgain({ refresh: true }) };
}

function Row({ model, chosen, onPick }: Readonly<{ model: ProviderModel; chosen: boolean; onPick: (id: string) => void }>): ReactElement {
  return (
    <tr className={chosen ? 'fx-model-row-chosen' : undefined}>
      <td>
        <div className="fx-model-name">{model.name}</div>
        <div className="fx-hint fx-model-id">{model.id}</div>
        {model.expiresAt === undefined ? null : <div className="fx-warn" role="note">Expires {model.expiresAt.slice(0, 10)}</div>}
      </td>
      <td className="fx-num">{priceText(model.promptUsd, model.free)}</td>
      <td className="fx-num">{priceText(model.completionUsd, model.free)}</td>
      <td className="fx-num">{contextText(model.contextLength)}</td>
      <td>{model.tools ? 'yes' : 'no'}</td>
      <td>
        <button
          type="button" className="fx-btn" aria-label={`Choose ${model.name}`} disabled={!model.tools}
          title={model.tools ? undefined : 'This model cannot call tools, which a stage needs to read files and give its answer'}
          onClick={() => onPick(model.id)}
        >
          {chosen ? 'Chosen' : 'Choose'}
        </button>
      </td>
    </tr>
  );
}

function Table({ models, current, onPick }: Readonly<{ models: readonly ProviderModel[]; current: string | null; onPick: (id: string) => void }>): ReactElement {
  if (models.length === 0) return <div className="fx-note">No model matches.</div>;
  return (
    <div className="fx-model-table-wrap">
      <table className="fx-model-table">
        <thead>
          <tr><th>Model</th><th>In $/M</th><th>Out $/M</th><th>Context</th><th>Tools</th><th /></tr>
        </thead>
        <tbody>
          {models.map(model => <Row key={model.id} model={model} chosen={model.id === current} onPick={onPick} />)}
        </tbody>
      </table>
    </div>
  );
}

function ModelPicker({ current, onPick, onClose }: PickerOptions & { onClose: () => void }): ReactElement {
  const { loaded, busy, reload } = useModelList();
  const [freeOnly, setFreeOnly] = useState(false);
  const [query, setQuery] = useState('');
  const models = loaded !== null && 'models' in loaded ? loaded.models : null;
  const pick = (id: string): void => {
    onPick(id);
    onClose();
  };
  return (
    <DialogFrame title="Choose an OpenRouter model" onClose={onClose} onSubmit={onClose}>
      <div className="fx-model-filter">
        <div className="fx-view-switch" role="group" aria-label="Which models">
          <button type="button" className="fx-btn" aria-pressed={!freeOnly} onClick={() => setFreeOnly(false)}>All</button>
          <button type="button" className="fx-btn" aria-pressed={freeOnly} onClick={() => setFreeOnly(true)}>Free only</button>
        </div>
        <input className="settings-input" type="text" aria-label="Filter models" placeholder="Filter by name" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)} />
        <button type="button" className="fx-btn" disabled={busy} onClick={reload}>Refresh</button>
      </div>
      {busy && models === null ? <div className="fx-note">Loading the models...</div> : null}
      {loaded !== null && 'error' in loaded ? <ErrorLine error={loaded.error} /> : null}
      {models === null ? null : (
        <>
          <div className="fx-hint">{copyText(models.readAt, models.stale)}</div>
          {freeOnly ? <div className="fx-hint">Free models: the provider&apos;s data policy is not guaranteed, and OpenRouter allows about 50 free requests a day.</div> : null}
          <Table models={filterModels(models.models, freeOnly, query)} current={current} onPick={pick} />
        </>
      )}
      <div className="new-session-actions">
        <span className="ws-flex"></span>
        <button type="button" className="new-session-cancel-btn" onClick={onClose}>Close</button>
      </div>
    </DialogFrame>
  );
}

/** Open the picker; `onPick` gets the id of the model chosen (without openrouter/), and the dialog closes. */
export function showModelPicker(options: PickerOptions): void {
  openDialog(close => <ModelPicker {...options} onClose={close} />);
}
