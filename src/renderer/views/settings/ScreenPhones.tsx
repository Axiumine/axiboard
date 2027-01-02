// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Features: the phones that may say yes to the screen of this Mac
// with a signature (src/main/screen/signed-yes.ts), each with a button that
// takes it away. One is added from the phone itself. Nothing where no phone may.
import * as React from 'react';
import type { WindowApi } from '../../../common/ipc/types';

type Phones = Awaited<ReturnType<WindowApi['getScreenPhones']>>;

/** The part of window.api that is there: the page of an old test has none of it. */
const phonesApi = (): Partial<Pick<WindowApi, 'getScreenPhones'>> | undefined => window.api;

const HOW = 'A phone let in here may say yes when a session asks to see the screen, or Axiboard to use the mouse and the keyboard. Each yes takes the fingerprint or the face of its owner, and is for what the phone shows. To let one in, on the phone: Settings › Computer › Yes to the screen.';

/** The phones, and how to read them again; null until they are known. */
function usePhones(): [Phones | null, () => void] {
  const [phones, setPhones] = React.useState<Phones | null>(null);
  const [round, setRound] = React.useState(0);
  React.useEffect(() => {
    let isShown = true;
    void phonesApi()
      ?.getScreenPhones?.()
      .then((answer: Phones | undefined) => {
        if (isShown && answer) setPhones(answer);
      });
    return () => {
      isShown = false;
    };
  }, [round]);
  return [
    phones,
    () => {
      setRound((before) => before + 1);
    },
  ];
}

export function ScreenPhones(): React.ReactElement | null {
  const [known, readAgain] = usePhones();
  const [leaving, setLeaving] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState('');
  if (!known?.isHere) return null;
  const remove = async (id: string): Promise<void> => {
    setLeaving(id);
    setProblem('');
    const done = await window.api.removeScreenPhone(id);
    if (!done.ok) setProblem(done.why);
    setLeaving(null);
    readAgain();
  };
  return (
    <div className="settings-section" id="sv-screen-phones">
      <div className="settings-section-title">Phones that may say yes to the screen</div>
      <div className="settings-description">{HOW}</div>
      {known.phones.map(({ id, name }) => (
        <div className="settings-field" key={id}>
          <div className="settings-field-info">
            <span className="settings-label">{name}</span>
          </div>
          <div className="settings-field-control">
            <button
              type="button"
              className="settings-check-updates-btn"
              aria-label={`Remove ${name}`}
              disabled={leaving !== null}
              onClick={() => {
                void remove(id);
              }}
            >
              {leaving === id ? 'Asking…' : 'Remove'}
            </button>
          </div>
        </div>
      ))}
      {known.phones.length === 0 ? <div className="settings-description">None yet.</div> : null}
      {problem ? (
        <div className="settings-notice" role="alert">
          {problem}
        </div>
      ) : null}
    </div>
  );
}
