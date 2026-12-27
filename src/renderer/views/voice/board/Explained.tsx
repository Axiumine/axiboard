// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More words of whoever thought the plan through, drawn when they can be. They
// are the model's and not the app's: they have a frame and a name of their own,
// and nothing in them acts. The main process takes no drawing with a button or
// a form (reasoning/explain.ts); a link a text may have is dead here.
import { useEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import type { VoiceBoard } from '../../../../common/ipc/voice-plan-api';
import { GenUiView } from '../../../genui/GenUiView';

const stop = (event: Event): void => {
  event.preventDefault();
  event.stopPropagation();
};

export function Explained({ explanation: { step, source, isUi } }: Readonly<{ explanation: NonNullable<VoiceBoard['explanation']> }>): ReactElement {
  const what = step === null ? 'The plan explained' : `Step ${step} explained`;
  const words = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const place = words.current;
    // Before any listener of what is drawn: a press of a key on a link comes as a click too.
    for (const name of ['click', 'auxclick', 'submit', 'dragstart']) place?.addEventListener(name, stop, true);
    place?.parentElement?.scrollIntoView({ block: 'start' });
    return () => {
      for (const name of ['click', 'auxclick', 'submit', 'dragstart']) place?.removeEventListener(name, stop, true);
    };
  }, [source]);
  return (
    <section className="voice-explained" aria-label={what}>
      <h4 className="voice-heading">{`${what} · the model's words, nothing here can be pressed`}</h4>
      <div className="voice-explained-words" ref={words}>
        {isUi ? <GenUiView source={source} /> : <p>{source}</p>}
      </div>
    </section>
  );
}
