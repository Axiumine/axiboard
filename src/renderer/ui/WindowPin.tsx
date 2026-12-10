// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pin in a tool window's header, as React: the same button setupWindowPin
// (ui/tool-window.ts, legacy tool-window.js) makes of #tool-window-pin. It
// keeps the window above the others, or lets it go behind them; main.js
// remembers the choice per window. ICONS (icons.js) and window.api are read
// when it renders and when it is clicked.
import { useEffect, useState } from 'react';
import { ICONS } from './icons';

interface WindowPinApi {
  getWindowOnTop(): Promise<boolean>;
  setWindowOnTop(onTop: boolean): Promise<boolean>;
}

const api = (): WindowPinApi => (window as unknown as { api: WindowPinApi }).api;
const pinIcon = (): string => ICONS.pin(14);

const ABOVE = 'Kept above other windows: click to let it go behind them';
const BEHIND = 'Keep above other windows';

export interface WindowPinProps {
  /** The classes of the button in the page (default the tool windows' one). */
  className?: string;
}

export function WindowPin({ className = 'tool-window-btn' }: WindowPinProps) {
  // null until main answers: the button as the page has it, with no title yet.
  const [onTop, setOnTop] = useState<boolean | null>(null);

  useEffect(() => {
    let live = true;
    api()
      .getWindowOnTop()
      .then((value) => {
        if (live) setOnTop(!!value);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const title = onTop === null ? undefined : onTop ? ABOVE : BEHIND;
  return (
    <button
      id="tool-window-pin"
      className={onTop ? `${className} on` : className}
      type="button"
      aria-pressed={onTop ? 'true' : 'false'}
      title={title}
      aria-label={title}
      dangerouslySetInnerHTML={{ __html: pinIcon() }}
      onClick={async () => {
        setOnTop(!!(await api().setWindowOnTop(!onTop)));
      }}
    />
  );
}
