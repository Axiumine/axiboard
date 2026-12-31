// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Two form controls whose state the legacy code set as DOM properties (`box.checked = x`,
// `input.value = x`), which the markup shows as no attribute: a checkbox that takes its tick on
// mount and then belongs to the user, and a text field that takes its text, focus and selection
// on mount. React's own `defaultChecked` / `defaultValue` would add the attribute.
import { useLayoutEffect, useRef } from 'react';
import { useDraw } from './draw';
import type { InputHTMLAttributes, ReactElement, Ref } from 'react';

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'checked' | 'defaultChecked'> & {
  /** The tick the box starts with. */
  ticked: boolean;
  ref?: Ref<HTMLInputElement>;
};

/** An uncontrolled checkbox: ticked as the page was drawn (at each draw), then what the user (or the handler) makes of it. */
export function Checkbox({ ticked, ref, ...rest }: CheckboxProps): ReactElement {
  const own = useRef<HTMLInputElement | null>(null);
  // At each draw, as a new box took it.
  const draw = useDraw();
  useLayoutEffect(() => {
    /* v8 ignore else -- the box is attached before its layout effects run */ if (own.current) own.current.checked = ticked;
  }, [draw]); // eslint-disable-line react-hooks/exhaustive-deps -- at each draw only: between two, the box is as the user left it
  return (
    <input
      {...rest}
      type="checkbox"
      ref={(node) => {
        own.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) (ref as { current: HTMLInputElement | null }).current = node;
      }}
    />
  );
}

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue'> & {
  /** The text the field starts with (nothing: an empty one). */
  text?: string;
  /** Focus it, and select its text, when it appears. */
  grab?: boolean;
  /** `input.spellcheck = false`, as a property (it is not an attribute of the legacy field). */
  noSpellcheck?: boolean;
  /** The field's own `blur` event (not React's `focusout`): what `input.onblur` heard. */
  onBlurNative?: (e: FocusEvent) => void;
  ref?: Ref<HTMLInputElement>;
};

export function TextField({ text, grab = false, noSpellcheck = false, onBlurNative, ref, ...rest }: TextFieldProps): ReactElement {
  const own = useRef<HTMLInputElement | null>(null);
  const blurred = useRef(onBlurNative);
  blurred.current = onBlurNative;
  useLayoutEffect(() => {
    const input = own.current;
    /* v8 ignore if -- the field is attached before its layout effects run */
    if (!input) return;
    if (text !== undefined) input.value = text;
    if (noSpellcheck) input.spellcheck = false;
    if (grab) {
      input.focus();
      input.select();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the field appears: later the text is the user's
  useLayoutEffect(() => {
    const input = own.current;
    if (!input || !onBlurNative) return undefined;
    const heard = (e: FocusEvent): void => blurred.current?.(e);
    input.addEventListener('blur', heard);
    return () => input.removeEventListener('blur', heard);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- heard once; the handler of the last draw is read from its ref
  return (
    <input
      {...rest}
      type="text"
      ref={(node) => {
        own.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) (ref as { current: HTMLInputElement | null }).current = node;
      }}
    />
  );
}
