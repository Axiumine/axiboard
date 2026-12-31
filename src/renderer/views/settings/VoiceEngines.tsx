// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Engine: the speech models there are. Each says how large
// it is, who made it and under which licence before it is downloaded; one that
// is there can be used or deleted. One that another app has is used where it is:
// it is that app's to delete.
import * as React from 'react';
import type { ShownSpeechEngine, SpeechEngines } from '../../../common/ipc/listening-api';
import { sizeText } from '../../../common/size-text';
import type { StoredFile } from '../../../common/stored-file';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { confirmOnTarget } from '../../ui/overlay-target';
import { StoredFiles } from './StoredFiles';

const BUTTON = 'settings-check-updates-btn';

/** The engines as they are now; null until they are read, and for a page that may not read them. To read them starts the process of the dictation, so nobody does before the tab was looked at. They are read again when another one is chosen. */
export function useEngines(isSeen: boolean, chosen: string): SpeechEngines | null {
  const [engines, setEngines] = React.useState<SpeechEngines | null>(null);
  const last = React.useRef(0);
  const read = React.useCallback(async () => {
    const turn = ++last.current;
    const now = await optionalApi()?.getSpeech?.();
    if (turn === last.current) setEngines(now ?? null);
  }, []);
  useIpcEvent(optionalApi()?.onSpeechChanged, () => {
    if (isSeen) void read();
  });
  React.useEffect(() => {
    if (isSeen) void read();
  }, [read, isSeen, chosen]);
  return engines;
}

/** Of a model that another app has: whose it is, and what is missing. */
function sharedText({ state, totalBytes, note }: ShownSpeechEngine, { app, toDownload }: NonNullable<ShownSpeechEngine['sharedBy']>): string {
  if (state !== 'ready' && state !== 'missing') return 'Getting the voice detector, which every engine needs…';
  const missing = toDownload > 0 ? `Only the voice detector is missing (${sizeText(toDownload)}): it comes when you press Use.` : '';
  return [`${sizeText(totalBytes)} in the folder of ${app}. It is used from there, and nothing is copied.`, missing, note].filter(Boolean).join(' ');
}

/** Where a download is, in words. */
export function stateText(engine: ShownSpeechEngine): string {
  const { state, bytes, totalBytes, sharedBy } = engine;
  if (sharedBy) return sharedText(engine, sharedBy);
  switch (state) {
    case 'waiting':
      return 'Waiting…';
    case 'downloading':
      return `${sizeText(bytes)} of ${sizeText(totalBytes)}`;
    case 'checking':
      return 'Checking what came…';
    case 'partial':
      return `${sizeText(bytes)} of ${sizeText(totalBytes)} downloaded`;
    case 'ready':
      return `${sizeText(totalBytes)} on this disk`;
    default:
      return `${sizeText(totalBytes)} to download`;
  }
}

/** `isLast`: the one in use, with no other to take its place. */
interface EngineProps {
  engine: ShownSpeechEngine;
  isLast: boolean;
  isAlwaysListening: boolean;
  use: (id: string) => void;
}

type Run = (work: Promise<{ error: string | null }>) => void;

/** What is missing to use another app's model comes first, and then it is the one in use. */
function UseShared({ engine: { id, state, isUsed }, run }: Readonly<{ engine: ShownSpeechEngine; run: Run }>): React.ReactElement | null {
  if (isUsed && state === 'ready') return null;
  return (
    <button
      type="button"
      className={BUTTON}
      onClick={() => {
        run(window.api.downloadSpeechEngine(id));
      }}
    >
      Use
    </button>
  );
}

/** Stops the download under way. A function, not a component: React keeps the node of the button that was there. */
function cancelDownload(id: string): React.ReactElement {
  return (
    <button
      type="button"
      className={BUTTON}
      onClick={() => {
        void window.api.cancelSpeechDownload(id);
      }}
    >
      Cancel
    </button>
  );
}

/** What can be done with it now; `run` shows why something was not done. */
function EngineActions({ engine, isLast, isAlwaysListening, use, run }: Readonly<EngineProps & { run: Run }>): React.ReactElement {
  const { id, name, state, isUsed, sharedBy } = engine;
  const { api } = window;
  const remove = (): void => {
    const always = isAlwaysListening ? ', and Always listening turns off' : '';
    const without = isLast ? ` Without it there is no dictation${always}.` : '';
    if (state === 'partial' || confirmOnTarget(`Delete ${name} from this computer?\n\nYou can download it again.${without}`)) run(api.deleteSpeechEngine(id));
  };
  if (state === 'waiting' || state === 'downloading' || state === 'checking') return cancelDownload(id);
  if (sharedBy) return <UseShared engine={engine} run={run} />;
  return (
    <>
      {state === 'ready' ? null : (
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            run(api.downloadSpeechEngine(id));
          }}
        >
          {state === 'partial' ? 'Resume' : 'Download'}
        </button>
      )}
      {state === 'ready' && !isUsed ? (
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            use(id);
          }}
        >
          Use
        </button>
      ) : null}
      {state === 'missing' ? null : (
        <button type="button" className={BUTTON} onClick={remove}>
          Delete
        </button>
      )}
    </>
  );
}

/** Who made the model, under which licence, and its page. */
function License({ license }: Readonly<{ license: ShownSpeechEngine['license'] }>): React.ReactElement {
  const open = (url: string): void => {
    void window.api.openExternal(url);
  };
  return (
    <div className="settings-description">
      {license.credit}. Licence:{' '}
      <button
        type="button"
        className="voice-link"
        onClick={() => {
          open(license.url);
        }}
      >
        {license.name}
      </button>
      .{' '}
      <button
        type="button"
        className="voice-link"
        onClick={() => {
          open(license.page);
        }}
      >
        About the model
      </button>
    </div>
  );
}

/** What else to know before it is downloaded; one of another app says it in its state. */
function Note({ engine: { note, sharedBy } }: Readonly<{ engine: ShownSpeechEngine }>): React.ReactElement | null {
  return note && !sharedBy ? <div className="settings-description">{note}</div> : null;
}

function Engine({ engine, ...what }: Readonly<EngineProps>): React.ReactElement {
  const { name, state, bytes, totalBytes, error, files, license, isBest, isSuggested, isUsed, sharedBy } = engine;
  const [refused, setRefused] = React.useState<string | null>(null);
  const run: Run = (work) => {
    setRefused(null);
    void work.then((done) => {
      setRefused(done.error);
    });
  };
  const problem = error?.message ?? refused;
  return (
    <div className="voice-engine" role="group" aria-label={name}>
      <div className="voice-engine-info">
        <div className="voice-engine-name">
          <span>{name}</span>
          {isUsed && state === 'ready' ? <span className="voice-engine-mark used">In use</span> : null}
          {isSuggested ? <span className="voice-engine-mark">Suggested</span> : null}
          {isBest ? <span className="voice-engine-mark">Best for this computer</span> : null}
        </div>
        <div className="settings-description">{stateText(engine)}</div>
        {state === 'downloading' && !sharedBy ? <progress max={totalBytes} value={bytes} aria-label={`Download of ${name}`} /> : null}
        <Note engine={engine} />
        <License license={license} />
        <StoredFiles files={files} />
        {problem ? (
          <div className="settings-notice" role="alert">
            {problem}
          </div>
        ) : null}
      </div>
      <div className="voice-engine-actions">
        <EngineActions engine={engine} {...what} run={run} />
      </div>
    </div>
  );
}

/** What there is on the disk beside the engines, for all of them. */
function Beside({ name, about, file }: Readonly<{ name: string; about: string; file: StoredFile }>): React.ReactElement {
  return (
    <div className="voice-engine" role="group" aria-label={name}>
      <div className="voice-engine-info">
        <div className="voice-engine-name">
          <span>{name}</span>
        </div>
        <div className="settings-description">{about}</div>
        <StoredFiles files={[file]} />
      </div>
    </div>
  );
}

export function VoiceEngines({ use, chosen, isAlwaysListening, isSeen }: Readonly<Pick<EngineProps, 'use' | 'isAlwaysListening'> & { chosen: string; isSeen: boolean }>): React.ReactElement {
  const list = useEngines(isSeen, chosen);
  const isAlone = list?.engines.filter(({ state }) => state === 'ready').length === 1;
  return (
    <>
      {list?.unavailable ? (
        <div className="settings-notice" role="alert">
          {list.unavailable}
        </div>
      ) : null}
      {list?.engines.map((engine) => (
        <Engine key={engine.id} engine={engine} isLast={isAlone && engine.isUsed && engine.state === 'ready'} isAlwaysListening={isAlwaysListening} use={use} />
      ))}
      {list?.detector ? <Beside name="Voice detector" about="Finds when somebody speaks, for every engine. It goes when no engine is left." file={list.detector} /> : null}
      {list?.prepared ? <Beside name="Made ready by macOS" about="What macOS keeps of the models of another app, so that they start at once. If you delete it, macOS makes it again the next time one is used." file={list.prepared} /> : null}
    </>
  );
}
