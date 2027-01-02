// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// TitleInput.tsx — the title of a frame or the label of a connector, written in a field in place.
import { useEffect, useRef, type KeyboardEvent, type ReactElement } from 'react';
import { useKit } from '../kit';
import { endWriting, typed } from '../session/writing';

function Field({ first, label, patch }: Readonly<{ first: string; label: string; patch: (text: string) => Readonly<Record<string, unknown>> }>): ReactElement {
  const kit = useKit();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const onKeyDown = (event: KeyboardEvent): void => {
    event.stopPropagation();
    if ((event.key !== 'Enter' && event.key !== 'Escape') || event.nativeEvent.isComposing) return;
    event.preventDefault();
    endWriting(kit);
    kit.focus();
  };
  return <input ref={input} className="wb-field" defaultValue={first} aria-label={label} onChange={(event) => typed(kit, patch(event.target.value))} onKeyDown={onKeyDown} onBlur={() => endWriting(kit)} />;
}

export function TitleInput({ id }: Readonly<{ id: string }>): ReactElement {
  const element = useKit().store.doc.get(id);
  return <Field first={element?.kind === 'frame' ? element.props.title : ''} label="Frame title" patch={(title) => ({ title })} />;
}

export function LabelInput({ id }: Readonly<{ id: string }>): ReactElement {
  const element = useKit().store.doc.get(id);
  const label = element?.kind === 'connector' ? element.props.label : undefined;
  return <Field first={label?.text ?? ''} label="Connector label" patch={(text) => ({ label: text.trim() ? { text: text.slice(0, 500), at: label?.at ?? 0.5 } : null })} />;
}
