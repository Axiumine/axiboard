// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Engine: the speech models there are. Each says how large
// it is, who made it and under which licence before it is downloaded; one that
// is there can be used or deleted.
import * as React from 'react';
import type { ShownSpeechEngine, SpeechEngines } from '../../../common/ipc/listening-api';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { confirmOnTarget } from '../../ui/overlay-target';

const BUTTON = 'settings-check-updates-btn';
const unitText = (unit: string, digits: number): Intl.NumberFormat => new Intl.NumberFormat('en', { style: 'unit', unit, maximumFractionDigits: digits });
const IN_MB = unitText('megabyte', 0);
const IN_GB = unitText('gigabyte', 1);
/** '740 MB', '2.2 GB'. */
export const sizeText = (bytes: number): string => (bytes < 1e9 ? IN_MB.format(bytes / 1e6) : IN_GB.format(bytes / 1e9));

/** The engines as they are now; null until they are read, and for a page that may not read them. */
export function useEngines(): SpeechEngines | null {
  const [engines, setEngines] = React.useState<SpeechEngines | null>(null);
  const last = React.useRef(0);
  const read = React.useCallback(async () => {
    const turn = ++last.current;
    const now = await optionalApi()?.getSpeech?.();
    if (turn === last.current) setEngines(now ?? null);
  }, []);
  useIpcEvent(optionalApi()?.onSpeechChanged, () => { void read(); });
  React.useEffect(() => { void read(); }, [read]);
  return engines;
}

/** Where a download is, in words. */
function stateText({ state, bytes, totalBytes }: ShownSpeechEngine): string {
  switch (state) {
    case 'waiting': return 'Waiting…';
    case 'downloading': return `${sizeText(bytes)} of ${sizeText(totalBytes)}`;
    case 'checking': return 'Checking what came…';
    case 'partial': return `${sizeText(bytes)} of ${sizeText(totalBytes)} downloaded`;
    case 'ready': return `${sizeText(totalBytes)} on this disk`;
    default: return `${sizeText(totalBytes)} to download`;
  }
}

interface EngineProps { engine: ShownSpeechEngine; use: (id: string) => void }

/** What can be done with it now; `run` shows why something was not done. */
function EngineActions({ engine: { id, name, state, isUsed }, use, run }: Readonly<EngineProps & { run: (work: Promise<{ error: string | null }>) => void }>): React.ReactElement {
  const { api } = window;
  const remove = (): void => {
    if (state === 'partial' || confirmOnTarget(`Delete ${name} from this computer?\n\nYou can download it again.`)) run(api.deleteSpeechEngine(id));
  };
  if (state === 'waiting' || state === 'downloading' || state === 'checking') {
    return <button type="button" className={BUTTON} onClick={() => { void api.cancelSpeechDownload(id); }}>Cancel</button>;
  }
  return (
    <>
      {state === 'ready' ? null : <button type="button" className={BUTTON} onClick={() => { run(api.downloadSpeechEngine(id)); }}>{state === 'partial' ? 'Resume' : 'Download'}</button>}
      {state === 'ready' && !isUsed ? <button type="button" className={BUTTON} onClick={() => { use(id); }}>Use</button> : null}
      {state === 'missing' ? null : <button type="button" className={BUTTON} onClick={remove}>Delete</button>}
    </>
  );
}

function Engine({ engine, use }: Readonly<EngineProps>): React.ReactElement {
  const { name, state, bytes, totalBytes, error, license, isBest, isUsed } = engine;
  const [refused, setRefused] = React.useState<string | null>(null);
  const run = (work: Promise<{ error: string | null }>): void => {
    setRefused(null);
    void work.then((done) => { setRefused(done.error); });
  };
  const problem = error?.message ?? refused;
  const open = (url: string): void => { void window.api.openExternal(url); };
  return (
    <div className="voice-engine" role="group" aria-label={name}>
      <div className="voice-engine-info">
        <div className="voice-engine-name">
          <span>{name}</span>
          {isUsed && state === 'ready' ? <span className="voice-engine-mark used">In use</span> : null}
          {isBest ? <span className="voice-engine-mark">Best for this computer</span> : null}
        </div>
        <div className="settings-description">{stateText(engine)}</div>
        {state === 'downloading' ? <progress max={totalBytes} value={bytes} aria-label={`Download of ${name}`} /> : null}
        <div className="settings-description">
          {license.credit}. Licence: <button type="button" className="voice-link" onClick={() => { open(license.url); }}>{license.name}</button>.{' '}
          <button type="button" className="voice-link" onClick={() => { open(license.page); }}>About the model</button>
        </div>
        {problem ? <div className="settings-notice" role="alert">{problem}</div> : null}
      </div>
      <div className="voice-engine-actions"><EngineActions engine={engine} use={use} run={run} /></div>
    </div>
  );
}

export function VoiceEngines({ use }: Readonly<{ use: (id: string) => void }>): React.ReactElement {
  const list = useEngines();
  return (
    <>
      {list?.unavailable ? <div className="settings-notice" role="alert">{list.unavailable}</div> : null}
      {list?.engines.map(engine => <Engine key={engine.id} engine={engine} use={use} />)}
    </>
  );
}
