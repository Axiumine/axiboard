// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';

import { Field, Label } from '@/components/form';

/** A setting typed by hand, saved when the field is left, as on the desktop. */
export function TypedField({ label, value, onSave, multiline, placeholder }: { label: string; value: string; onSave: (value: string) => void; multiline?: boolean; placeholder?: string }) {
  const [text, setText] = useState<string | null>(null);
  const done = () => {
    if (text !== null && text !== value) onSave(text);
    setText(null);
  };
  return (
    <>
      <Label>{label}</Label>
      <Field value={text ?? value} onChangeText={setText} onBlur={done} onSubmitEditing={multiline ? undefined : done} multiline={multiline} placeholder={placeholder} accessibilityLabel={label} />
    </>
  );
}
