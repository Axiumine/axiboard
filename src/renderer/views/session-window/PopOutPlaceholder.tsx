// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The children of .session-popout-placeholder (host.ts owns the element, over
// the terminal it stands for): "In its own window", then Bring back and Show
// window. A button's click goes no further than the placeholder, as before.
import type { MouseEvent } from 'react';

export interface PopOutPlaceholderProps {
  onBringBack: () => void;
  onShowWindow: () => void;
}

function PopOutButton({ className, label, onClick }: Readonly<{ className: string; label: string; onClick: () => void }>) {
  const click = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onClick();
  };
  return (
    <button type="button" className={`${className} tile-resume-btn`} onClick={click}>
      {label}
    </button>
  );
}

export function PopOutPlaceholder({ onBringBack, onShowWindow }: Readonly<PopOutPlaceholderProps>) {
  return (
    <>
      <span className="session-popout-text">In its own window</span>
      <div className="session-popout-actions">
        <PopOutButton className="session-popout-back" label="Bring back" onClick={onBringBack} />
        <PopOutButton className="session-popout-show" label="Show window" onClick={onShowWindow} />
      </div>
    </>
  );
}
