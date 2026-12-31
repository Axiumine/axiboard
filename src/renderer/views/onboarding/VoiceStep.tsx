// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second step: dictation. The engine is the one a dictation would take now (src/main/speech/catalog.ts chooses it), so
// that who has one downloads nothing. The field to try it in is a field like any other: the microphone on it is the floating
// one (views/listening).
import * as React from 'react';
import type { ShownSpeechEngine, SpeechEngines } from '../../../common/ipc/listening-api';
import { present } from '../../../common/present';
import { sizeText } from '../../../common/size-text';
import { voiceChoices } from '../../../common/voice-choices';
import { useListening } from '../listening/use-listening';
import { stateText, useEngines } from '../settings/VoiceEngines';
import { VoiceSwitch } from '../settings/VoiceField';
import type { StepSettings } from './step-settings';
import { MarkedRow, StepPage, mayTakeFocus } from './StepPage';
import type { StepState } from './StepPage';

const COMING: ReadonlySet<string> = new Set(['waiting', 'downloading', 'checking']);

export interface VoiceState extends StepState {
  /** Null until they are read. */
  list: SpeechEngines | null;
  /** The one a dictation takes, here or to download. */
  engine: ShownSpeechEngine | undefined;
  /** Why the microphone cannot be opened, when the system says so. */
  blocked: string | null;
  hasButton: boolean;
}

/** Asked once there is an engine, and again when the user comes back from the settings of the system. */
function useBlockedMicrophone(isReady: boolean): string | null {
  const [blocked, setBlocked] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!isReady) return undefined;
    const look = async (): Promise<void> => {
      const row = await window.api.checkInstallationPart('microphone');
      setBlocked('state' in row && row.state === 'fix' ? row.text : null);
    };
    const again = (): void => {
      void look();
    };
    again();
    window.addEventListener('focus', again);
    return () => {
      window.removeEventListener('focus', again);
    };
  }, [isReady]);
  return isReady ? blocked : null;
}

/** Of the engine, once it is known. */
function lineOf({ name, state, bytes, totalBytes }: ShownSpeechEngine, isBlocked: boolean): string {
  if (state === 'ready') return isBlocked ? 'Microphone blocked' : name;
  if (COMING.has(state)) return `Downloading, ${Math.floor((bytes / totalBytes) * 100)}%`;
  return `${sizeText(totalBytes)} to download`;
}

/** Before the step is opened nothing asks for the engines, which starts the process of the dictation: what every page is told is enough. */
function useFirstLine(): string {
  const listening = useListening();
  if (listening?.hasEngine) return 'Ready';
  return listening?.toDownload ? `${sizeText(listening.toDownload.bytes)} to download` : '';
}

export function useVoice(isSeen: boolean, { values }: StepSettings): VoiceState {
  const { engine: chosen, dictation } = voiceChoices(values);
  const list = useEngines(isSeen, chosen);
  const firstLine = useFirstLine();
  const engine = list?.engines.find(({ isUsed }) => isUsed);
  const isReady = engine?.state === 'ready';
  const blocked = useBlockedMicrophone(isReady);
  const known = list?.unavailable ? 'Not on this computer' : firstLine;
  return {
    list,
    engine,
    blocked,
    hasButton: dictation.hasButton,
    line: engine ? lineOf(engine, blocked !== null) : known,
    isSet: isReady && blocked === null,
    isGoing: engine !== undefined && COMING.has(engine.state),
  };
}

function TryField(): React.ReactElement {
  const field = React.useRef<HTMLTextAreaElement>(null);
  React.useLayoutEffect(() => {
    const element = present(field.current, 'field to dictate in');
    if (mayTakeFocus(element)) element.focus();
  }, []);
  return <textarea ref={field} className="first-try" aria-label="Try the dictation" placeholder="Try it: click here, press the microphone and say something." />;
}

/** What the button of an engine that is not here says. */
function wayToGet({ state, sharedBy }: ShownSpeechEngine): string {
  if (sharedBy) return 'Use';
  return state === 'partial' ? 'Resume' : 'Download';
}

function EngineButton({ engine, get }: Readonly<{ engine: ShownSpeechEngine; get: () => void }>): React.ReactElement {
  if (COMING.has(engine.state)) {
    return (
      <button
        type="button"
        className="settings-check-updates-btn"
        onClick={() => {
          void window.api.cancelSpeechDownload(engine.id);
        }}
      >
        Cancel
      </button>
    );
  }
  return (
    <button type="button" className="settings-check-updates-btn first-main" onClick={get}>
      {wayToGet(engine)}
    </button>
  );
}

/** Its download, and what to know of it: of one in the folder of another app, where it is in place of its size and its note. */
function AboutEngine({ engine }: Readonly<{ engine: ShownSpeechEngine }>): React.ReactElement {
  const { name, state, bytes, totalBytes, note, sharedBy } = engine;
  const more = sharedBy ? stateText(engine) : note;
  return (
    <>
      {state === 'downloading' ? <progress max={totalBytes} value={bytes} aria-label={`Download of ${name}`} /> : null}
      {COMING.has(state) ? <div className="settings-description">You can go on: it keeps downloading.</div> : null}
      <div className="settings-description">It writes on this computer, and no audio leaves it.</div>
      {more ? <div className="settings-description">{more}</div> : null}
    </>
  );
}

function Engine({ engine }: Readonly<{ engine: ShownSpeechEngine }>): React.ReactElement {
  const { id, name, state, error, sharedBy } = engine;
  const [refused, setRefused] = React.useState<string | null>(null);
  const get = (): void => {
    setRefused(null);
    void window.api.downloadSpeechEngine(id).then((done) => {
      setRefused(done.error);
    });
  };
  const problem = error?.message ?? refused;
  const isReady = state === 'ready';
  return (
    <MarkedRow state={isReady ? 'ok' : state} label={name} small={sharedBy ? '' : stateText(engine)} control={isReady ? null : <EngineButton engine={engine} get={get} />}>
      <AboutEngine engine={engine} />
      {problem ? (
        <div className="settings-notice" role="alert">
          {problem}
        </div>
      ) : null}
    </MarkedRow>
  );
}

/** What there is of the dictation on this computer: the field to try it in, the engine, and what is in the way. */
function Dictation({ voice: { engine, blocked, isSet, hasButton } }: Readonly<{ voice: VoiceState }>): React.ReactElement {
  return (
    <>
      {isSet && hasButton ? <TryField /> : null}
      {engine ? <Engine engine={engine} /> : null}
      {blocked === null ? null : (
        <div className="settings-notice" role="alert">
          {blocked}
        </div>
      )}
    </>
  );
}

export function VoiceStep({ voice, settings }: Readonly<{ voice: VoiceState; settings: StepSettings }>): React.ReactElement {
  const unavailable = voice.list?.unavailable;
  return (
    <StepPage title="Dictate in any text field" text="Press the microphone on a field and speak. When you stop, the words go in the field you are in, or in the clipboard.">
      {voice.list ? null : (
        <div className="settings-description" role="status">
          Checking…
        </div>
      )}
      {unavailable ? (
        <div className="settings-notice" role="alert">
          {unavailable}
        </div>
      ) : (
        <>
          <Dictation voice={voice} />
          <VoiceSwitch name="voiceDictationButton" fields={settings.fields} isOn={voice.hasButton} save={settings.set} />
        </>
      )}
    </StepPage>
  );
}
