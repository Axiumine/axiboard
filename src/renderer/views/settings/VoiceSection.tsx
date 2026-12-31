// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice: the engine that writes what is said, the language, the
// keys that open the microphone from any app, which microphone, always
// listening, a try of it all, the local model, and what the voice does without
// asking. The settings are the shared ones (settings-voice.ts), each saved as it changes.
import * as React from 'react';
import type { ListeningNow } from '../../../common/ipc/listening-api';
import { COMMANDS } from '../../../common/shortcuts/commands';
import { refusal, showKeys } from '../../../common/shortcuts/keys';
import { usualVoiceKeys, voiceChoices, type VoiceChoices } from '../../../common/voice-choices';
import { keysNow } from '../../app/shortcuts/bindings';
import { platformIsMac } from '../../terminal/platform';
import { useListening } from '../listening/use-listening';
import type { FieldState } from './field-state';
import { useTabSeen } from './first-view';
import { useSavedSettings, type SavedSettings } from './saved-settings';
import { Recorder } from './ShortcutRow';
import { VoiceEngines } from './VoiceEngines';
import { fieldOf, VoiceField, VoiceSwitch } from './VoiceField';
import { VoiceModels } from './VoiceModels';
import { VoicePermissions } from './VoicePermissions';
import { VoiceTry } from './VoiceTry';

const BUTTON = 'settings-check-updates-btn';
const NO_ENGINE = 'Download an engine first.';

interface PartProps {
  choices: VoiceChoices;
  listening: ListeningNow | null;
  save: (key: string, value: unknown) => void;
  fields: FieldState;
  /** The tab was looked at: what costs something to know may be asked for. */
  isSeen: boolean;
}

function Language({ choices, save, fields }: Readonly<PartProps>): React.ReactElement {
  const { label, choices: languages = [] } = fieldOf('voiceLanguage');
  return (
    <VoiceField name="voiceLanguage" fields={fields}>
      <select
        className="settings-select"
        aria-label={label}
        value={choices.language}
        onChange={(event) => {
          save('voiceLanguage', event.target.value);
        }}
      >
        {languages.map(({ value, label: name }) => (
          <option key={String(value)} value={String(value)}>
            {name}
          </option>
        ))}
      </select>
    </VoiceField>
  );
}

/** Why the keys cannot be the global ones: the system or the app has them. */
function whyNot(keys: string): string | null {
  const mac = platformIsMac();
  const other = COMMANDS.find(({ id }) => keysNow(id) === keys);
  return refusal(keys, mac) ?? (other ? `${showKeys(keys, mac)} is the shortcut of “${other.label}”: change that one first.` : null);
}

const usualKeys = (): string => usualVoiceKeys(window.api.platform);

/** The keys, and what can be done with them. */
function Keys({ keys, record, save }: Readonly<{ keys: string; record: () => void; save: (keys: string) => void }>): React.ReactElement {
  return (
    <>
      <kbd className={keys ? 'shortcut-keys' : 'shortcut-keys none'}>{keys ? showKeys(keys, platformIsMac()) : 'Not set'}</kbd>
      <button type="button" className={BUTTON} onClick={record}>
        {keys ? 'Change' : 'Set'}
      </button>
      {keys ? (
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            save('');
          }}
        >
          Remove
        </button>
      ) : null}
      {keys === usualKeys() ? null : (
        <button
          type="button"
          className={BUTTON}
          onClick={() => {
            save(usualKeys());
          }}
        >
          Reset
        </button>
      )}
    </>
  );
}

/** Why the keys that are set do nothing, or may not. */
function whyOff(keys: string, listening: ListeningNow | null): string | null {
  if (keys === '' || !listening) return null;
  return listening.hasEngine ? listening.shortcut.problem : NO_ENGINE;
}

function Shortcut({ choices: { shortcut }, listening, save, fields }: Readonly<PartProps>): React.ReactElement {
  const [isRecording, setRecording] = React.useState(false);
  const pressed = (keys: string): void => {
    const why = keys === usualKeys() ? null : whyNot(keys);
    if (why !== null) {
      fields.noteError('voiceShortcut', why);
      return;
    }
    setRecording(false);
    save('voiceShortcut', keys);
  };
  return (
    <VoiceField name="voiceShortcut" fields={fields} problem={whyOff(shortcut, listening)}>
      {isRecording ? (
        <Recorder
          pressed={pressed}
          cancel={() => {
            setRecording(false);
          }}
        />
      ) : (
        <Keys
          keys={shortcut}
          record={() => {
            setRecording(true);
          }}
          save={(keys) => {
            save('voiceShortcut', keys);
          }}
        />
      )}
    </VoiceField>
  );
}

/** The names of the microphones that are connected, but the one that only stands for the system's. */
function useMicrophones(isSeen: boolean): string[] {
  const [names, setNames] = React.useState<string[]>([]);
  React.useEffect(() => {
    // A page of a test has none.
    const media: Partial<Pick<Navigator, 'mediaDevices'>> = navigator;
    const devices = media.mediaDevices;
    if (!devices || !isSeen) return undefined;
    let isShown = true;
    const read = (): void => {
      void devices.enumerateDevices().then((all) => {
        const microphones = all.filter(({ kind, label, deviceId }) => kind === 'audioinput' && label !== '' && deviceId !== 'default' && deviceId !== 'communications');
        if (isShown) setNames([...new Set(microphones.map(({ label }) => label))]);
      });
    };
    read();
    devices.addEventListener('devicechange', read);
    return () => {
      isShown = false;
      devices.removeEventListener('devicechange', read);
    };
  }, [isSeen]);
  return names;
}

/** macOS gives the permission to the app, and any program of the user can start the app to run a script of its own. */
const ON_A_MAC = 'Once macOS lets Axiboard use the microphone, a program that a session starts can use it too, through Axiboard. macOS shows an orange dot in the menu bar while any program does.';

function Microphone({ choices: { microphone }, save, fields, isSeen }: Readonly<PartProps>): React.ReactElement {
  const names = useMicrophones(isSeen);
  return (
    <VoiceField name="voiceMicrophone" fields={fields} note={platformIsMac() ? ON_A_MAC : null}>
      <select
        className="settings-select"
        aria-label={fieldOf('voiceMicrophone').label}
        value={microphone}
        onChange={(event) => {
          save('voiceMicrophone', event.target.value);
        }}
      >
        <option value="">The system’s</option>
        {names.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
        {microphone === '' || names.includes(microphone) ? null : <option value={microphone}>{`${microphone} (not connected)`}</option>}
      </select>
    </VoiceField>
  );
}

function AlwaysListening({ choices: { isAlwaysListening }, listening, save, fields }: Readonly<PartProps>): React.ReactElement {
  const isMissing = listening !== null && !listening.hasEngine;
  return <VoiceSwitch name="voiceAlwaysListening" fields={fields} isOn={isAlwaysListening} isDisabled={isMissing && !isAlwaysListening} problem={isMissing ? NO_ENGINE : null} save={save} />;
}

/** The buttons that dictate, and when their words are written. */
function DictationSection({ choices: { dictation }, save, fields }: Readonly<PartProps>): React.ReactElement {
  return (
    <div className="settings-section" id="sv-voice-dictation">
      <div className="settings-section-title">Dictation</div>
      <VoiceSwitch name="voiceDictationButton" fields={fields} isOn={dictation.hasButton} save={save} />
      <VoiceSwitch name="voiceWriteWhileSpeaking" fields={fields} isOn={dictation.isLive} save={save} />
    </div>
  );
}

/** Which local model finds what was meant by a command. */
function CommandsSection({ choices, save, fields, isSeen }: Readonly<PartProps>): React.ReactElement {
  return (
    <div className="settings-section" id="sv-voice-commands">
      <div className="settings-section-title">Commands</div>
      <VoiceField name="voiceModel" fields={fields} wide>
        <div className="voice-engines">
          <VoiceModels
            isSeen={isSeen}
            chosen={choices.model}
            use={(name) => {
              save('voiceModel', name);
            }}
          />
        </div>
      </VoiceField>
    </div>
  );
}

/** `settings` are the global ones as the page opened. */
export function VoiceSection({ settings, fields }: Readonly<{ settings: SavedSettings; fields: FieldState }>): React.ReactElement {
  const { values, save: saveAll } = useSavedSettings(settings, fields);
  const save = (key: string, value: unknown): void => {
    saveAll(key, { [key]: value });
  };
  const listening = useListening();
  const top = React.useRef<HTMLDivElement>(null);
  const isSeen = useTabSeen(top);
  const part = { choices: voiceChoices(values), listening, save, fields, isSeen };
  return (
    <>
      <div className="settings-section" id="sv-voice-engine" ref={top}>
        <div className="settings-section-title">Engine</div>
        <VoiceField name="voiceEngine" fields={fields} wide>
          <div className="voice-engines">
            <VoiceEngines
              isSeen={isSeen}
              chosen={part.choices.engine}
              isAlwaysListening={part.choices.isAlwaysListening}
              use={(id) => {
                save('voiceEngine', id);
              }}
            />
          </div>
        </VoiceField>
        <Language {...part} />
      </div>
      <DictationSection {...part} />
      <div className="settings-section" id="sv-voice-microphone">
        <div className="settings-section-title">Microphone</div>
        <Shortcut {...part} />
        <Microphone {...part} />
        <AlwaysListening {...part} />
        <VoiceTry listening={listening} />
      </div>
      <CommandsSection {...part} />
      <VoicePermissions values={values} save={saveAll} fields={fields} />
    </>
  );
}
