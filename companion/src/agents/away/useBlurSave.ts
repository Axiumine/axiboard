// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A setting typed in a box, saved as on the desktop when the field is left: also when the whole screen is. What was
// typed stays there when the computer refuses it, and leaving the field again sends it again.

import { useEffect, useRef, useState } from 'react';

/** False when the computer did not take it; nothing for a save that says no more. */
export type Saved = void | Promise<boolean>;

export function useBlurSave(saved: string, save: (text: string) => Saved) {
  const [state, setState] = useState({ saved, text: saved });
  if (state.saved !== saved) setState({ saved, text: saved });
  const latest = useRef({ text: state.text, saved, save });
  /** The text already on its way, so that Enter and then leaving the field send it once. */
  const sent = useRef(saved);
  /** The last one did not arrive. */
  const failed = useRef(false);
  useEffect(() => {
    if (latest.current.saved !== saved) {
      sent.current = saved;
      failed.current = false;
    }
    latest.current = { text: state.text, saved, save };
  });
  /** `leaving`: the screen goes, and nothing that was refused is sent once more behind it. */
  const commit = (leaving = false) => {
    const { text, save: run } = latest.current;
    if (text === sent.current && (leaving || !failed.current)) return;
    sent.current = text;
    failed.current = false;
    void Promise.resolve(run(text)).then((ok) => {
      if (ok === false && sent.current === text) failed.current = true;
    });
  };
  useEffect(() => () => commit(true), []);
  return { text: state.text, setText: (text: string) => setState({ saved, text }), commit: () => commit() };
}
