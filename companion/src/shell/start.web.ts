// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { OWN_WINDOW } from './own-window';
import { shell } from './shell';
import { fitAboveKeyboard } from './touch-keyboard';
import { tellWindows } from './windows.web';

// On a computer a restart (for a new theme) loads the page again at the address
// it was at, and the router would open that screen alone, with no sidebar beside
// it. The app starts from its first screen, as on a phone; the tab that was open
// comes back by itself (app-theme/restart.ts).
if (OWN_WINDOW === null) {
  window.history.replaceState(null, '', '/');
  // Loaded again for a new theme: the windows beside this one take it too.
  tellWindows('look');
}

// Scroll bars in the app's own terms, on the light and the dark themes: Windows
// and a Mac with a mouse draw wide ones. A list that hides its own still does.
const style = document.createElement('style');
style.textContent = '* { scrollbar-width: thin; scrollbar-color: rgba(128,128,150,0.45) transparent; }';
document.head.append(style);

fitAboveKeyboard(window);

// What draws at the size of a computer's program is too small for the fingers (desktop/src/zoom.ts).
const touch = window.matchMedia('(pointer: coarse)');
const sayPointer = () => shell?.windows.setPointer(touch.matches ? 'touch' : 'mouse');
touch.addEventListener('change', sayPointer);
sayPointer();
