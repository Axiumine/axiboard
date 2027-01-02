// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Button.tsx — a button of the floating bars: an icon, a name for who cannot see it, and its keys in the tip.
import type { MouseEvent, ReactElement, ReactNode } from 'react';
import { Icon } from './icons';

export interface ButtonProps {
  icon: string;
  label: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  keys?: string | undefined;
  isOn?: boolean | undefined;
  disabled?: boolean | undefined;
  size?: number;
  children?: ReactNode;
}

export function Button({ icon, label, onClick, keys, isOn, disabled, size = 16, children }: Readonly<ButtonProps>): ReactElement {
  return (
    <button type="button" className={`wb-button${isOn ? ' is-on' : ''}`} title={keys ? `${label} (${keys})` : label} aria-label={label} aria-pressed={isOn} disabled={disabled} onClick={onClick}>
      <Icon name={icon} size={size} />
      {children}
    </button>
  );
}
