// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs & sessions › Who does the work: the CLIs that the user let think about
// their tasks when the voice asked, and a way to take each yes back. Without
// one there is nothing to show: the voice asks the first time.
import * as React from 'react';
import type { AllowedThinker } from '../../../common/ipc/voice-plan-api';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';

/** Those that have the yes now, also while the page is open. */
function useAllowedThinkers(): readonly AllowedThinker[] {
  const [allowed, setAllowed] = React.useState<readonly AllowedThinker[]>([]);
  const wasTold = React.useRef(false);
  useIpcEvent(optionalApi()?.onVoiceThinkersChanged, (now) => {
    wasTold.current = true;
    setAllowed(now);
  });
  React.useEffect(() => {
    // What is told meanwhile is newer than what is read.
    void Promise.resolve(optionalApi()?.getVoiceThinkers?.())
      .then((now) => {
        if (now && !wasTold.current) setAllowed(now);
      })
      .catch(() => undefined);
  }, []);
  return allowed;
}

const WHAT =
  'The CLIs you said yes to, when the voice asked or when a session asked one of your agents, with any model and any account of theirs. By voice they get your task, the names of your projects and, for a change or an explanation, the plan; as an agent, the question, the text passed with it and the agent’s instructions and memory. Taking a yes back takes both, and you are asked again before anything is sent.';

export function AllowedThinkers(): React.ReactElement | null {
  const allowed = useAllowedThinkers();
  const [said, setSaid] = React.useState('');
  const takeBack = async ({ provider, label }: AllowedThinker): Promise<void> => {
    try {
      await window.api.disallowVoiceThinker(provider);
      setSaid(`${label} gets nothing more until you say yes again.`);
    } catch {
      setSaid(`${label} still has your yes: it could not be taken back. Try again.`);
    }
  };
  if (!allowed.length && !said) return null;
  return (
    <div className="settings-field settings-field-wide" role="group" aria-label="Allowed to think about your tasks">
      <div className="settings-field-info">
        <span className="settings-label">Allowed to think about your tasks</span>
        <div className="settings-description">{WHAT}</div>
      </div>
      <div className="settings-field-control">
        <div className="voice-engines">
          {allowed.map((thinker) => (
            <div key={thinker.provider} className="voice-engine">
              <div className="voice-engine-info">
                <div className="voice-engine-name">
                  <span>{thinker.label}</span>
                </div>
              </div>
              <div className="voice-engine-actions">
                <button
                  type="button"
                  className="settings-check-updates-btn"
                  aria-label={`Stop allowing ${thinker.label}`}
                  onClick={() => {
                    void takeBack(thinker);
                  }}
                >
                  Stop allowing
                </button>
              </div>
            </div>
          ))}
          <div className="settings-description" role="status">
            {said}
          </div>
        </div>
      </div>
    </div>
  );
}
