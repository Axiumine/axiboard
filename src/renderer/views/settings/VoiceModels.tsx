// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Commands: the models that Ollama has on this computer and
// those that are offered, a download, and a try in which nothing is done.
// Without Ollama the page says what still works.
import * as React from 'react';
import type { LocalModelState, ModelTry, ShownModel } from '../../../common/ipc/local-model-api';
import { sizeText } from '../../../common/size-text';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { listenOnThisWindow } from '../sidebar/owner-document';
import { StoredFiles } from './StoredFiles';

const BUTTON = 'settings-check-updates-btn';
const OLLAMA = 'https://ollama.com/download';
const inSeconds = new Intl.NumberFormat('en', { style: 'unit', unit: 'second', unitDisplay: 'long', maximumFractionDigits: 1 });

/** What there is now, read again when another model is chosen and when the user comes back to the window, as `ollama` may have changed it meanwhile; null until it is read, which nobody does before the tab was looked at, and for a page that may not read it. */
function useLocalModel(chosen: string, isSeen: boolean): { state: LocalModelState | null; read: () => Promise<void> } {
  const [state, setState] = React.useState<LocalModelState | null>(null);
  const last = React.useRef(0);
  const read = React.useCallback(async () => {
    const turn = ++last.current;
    const now = await optionalApi()?.getLocalModel?.();
    if (turn === last.current) setState(now ?? null);
  }, []);
  useIpcEvent(optionalApi()?.onLocalModelChanged, (now) => {
    last.current++;
    setState(now);
  });
  React.useEffect(() => {
    if (isSeen) void read();
  }, [read, chosen, isSeen]);
  React.useEffect(() => {
    if (!isSeen) return undefined;
    return listenOnThisWindow('window', 'focus', () => {
      void read();
    });
  }, [read, isSeen]);
  return { state, read };
}

interface ModelProps {
  model: ShownModel;
  state: LocalModelState;
  chosen: string;
  use: (name: string) => void;
}

/** Stops the download under way. A function, not a component: React keeps the node of the button that was there. */
function cancelDownload(): React.ReactElement {
  return (
    <button
      type="button"
      className={BUTTON}
      onClick={() => {
        void window.api.cancelLocalModelDownload();
      }}
    >
      Cancel
    </button>
  );
}

function ModelActions({ model: { name, isInstalled }, state: { download, isRunning }, chosen, use }: Readonly<ModelProps>): React.ReactElement | null {
  const { api } = window;
  if (download?.name === name) return cancelDownload();
  const isUsed = name === chosen;
  return (
    <>
      {isInstalled || !isRunning ? null : (
        <button
          type="button"
          className={BUTTON}
          disabled={download !== null}
          onClick={() => {
            void api.downloadLocalModel(name);
          }}
        >
          Download
        </button>
      )}
      {isUsed || !isInstalled ? null : (
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            use(name);
          }}
        >
          Use
        </button>
      )}
      {isUsed ? (
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            use('');
          }}
        >
          Use none
        </button>
      ) : null}
    </>
  );
}

/** How large it is, or how far its download is. */
function sizeOf({ name, bytes, isInstalled }: ShownModel, { download }: LocalModelState): string {
  if (download?.name === name) return download.total > 0 ? `${sizeText(download.done)} of ${sizeText(download.total)}` : 'Starting…';
  return isInstalled ? `${sizeText(bytes)} on this disk` : `About ${sizeText(bytes)} to download`;
}

function Model(props: Readonly<ModelProps>): React.ReactElement {
  const { model, state, chosen } = props;
  const { name, about, isInstalled, files } = model;
  const { download } = state;
  return (
    <div className="voice-engine" role="group" aria-label={name}>
      <div className="voice-engine-info">
        <div className="voice-engine-name">
          <span>{name}</span>
          {name === chosen && isInstalled ? <span className="voice-engine-mark used">In use</span> : null}
        </div>
        <div className="settings-description">{sizeOf(model, state)}</div>
        {download?.name === name ? <progress {...(download.total > 0 && { max: download.total, value: download.done })} aria-label={`Download of ${name}`} /> : null}
        {about ? <div className="settings-description">{about}</div> : null}
        <StoredFiles files={files} />
      </div>
      <div className="voice-engine-actions">
        <ModelActions {...props} />
      </div>
    </div>
  );
}

function NoOllama({ lookAgain }: Readonly<{ lookAgain: () => void }>): React.ReactElement {
  return (
    <div className="settings-notice" role="alert">
      Ollama does not answer on this computer. Dictation and the commands said word by word work without it; what you ask in your own words does not.{' '}
      <button
        type="button"
        className="voice-link"
        onClick={() => {
          void window.api.openExternal(OLLAMA);
        }}
      >
        Get Ollama
      </button>{' '}
      <button type="button" className="voice-link" onClick={lookAgain}>
        Look again
      </button>
    </div>
  );
}

/** A command the model is given, and whether it understood. */
function TryModel(): React.ReactElement {
  const [done, setDone] = React.useState<ModelTry | 'waiting' | null>(null);
  const start = (): void => {
    setDone('waiting');
    void window.api.tryLocalModel().then(setDone);
  };
  return (
    <div className="voice-try">
      <button type="button" className={BUTTON} disabled={done === 'waiting'} onClick={start}>
        Try the model
      </button>
      <output className="voice-try-text">
        {done === 'waiting' ? 'The first time it takes longer: the model is read into the memory…' : null}
        {done !== 'waiting' && done?.ok ? `It understood “${done.said}” in ${inSeconds.format(done.ms / 1000)}. Nothing was done.` : null}
      </output>
      {done !== 'waiting' && done?.ok === false ? (
        <div className="settings-notice" role="alert">
          {done.error}
        </div>
      ) : null}
    </div>
  );
}

export function VoiceModels({ chosen, use, isSeen }: Readonly<{ chosen: string; use: (name: string) => void; isSeen: boolean }>): React.ReactElement | null {
  const { state, read } = useLocalModel(chosen, isSeen);
  if (!state) return null;
  const canTry = state.isRunning && chosen !== '' && state.problem === null && state.download === null;
  return (
    <>
      {state.isRunning ? null : (
        <NoOllama
          lookAgain={() => {
            void read();
          }}
        />
      )}
      {state.problem ? (
        <div className="settings-notice" role="alert">
          {state.problem}
        </div>
      ) : null}
      {state.models.map((model) => (
        <Model key={model.name} model={model} state={state} chosen={chosen} use={use} />
      ))}
      {canTry ? <TryModel key={chosen} /> : null}
    </>
  );
}
