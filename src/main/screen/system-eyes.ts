// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The eyes on each system. On X11 and on Windows the app itself sees, with
// Electron's desktopCapturer and the windows the lister reads. On Wayland the
// system lets the user pick what to share, and tells nothing of it. On a Mac
// the app never asks for the permission to record the screen: any program could
// use it through Axiboard's name. The eyes there are another program's
// (mac-eyes.ts), and there are none without it.

import type { BrowserWindow, DesktopCapturer, DesktopCapturerSource, Display, NativeImage, Screen } from 'electron';
import { windowUnder, type Point, type Size } from './coordinates';
import type { Eyes, Picture, SeenDisplay, SeenWindow } from './eyes';
import { lettersOf } from './names';
import { ImagePicture, paintOver } from './picture';
import type { WindowLister } from './window-lister';
import type { RawWindow } from './window-reader';

/** How long a window takes to leave the screen, and the pictures of it. */
const SETTLE_MS = 30;

export interface EyesDeps {
  platform: string;
  arch: string;
  env: NodeJS.ProcessEnv;
  electron: {
    desktopCapturer: Pick<DesktopCapturer, 'getSources'>;
    screen: Pick<Screen, 'getCursorScreenPoint' | 'getDisplayNearestPoint' | 'getAllDisplays' | 'screenToDipPoint' | 'dipToScreenPoint'>;
    nativeImage: { createFromBitmap(pixels: Buffer, size: Size): NativeImage };
    BrowserWindow: { getAllWindows(): BrowserWindow[] };
  };
  lister: Pick<WindowLister, 'list'>;
  /** Looks while what Axiboard drew on the screen is taken away. */
  aside: <T>(look: () => Promise<T>) => Promise<T>;
}

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
const pixelsOf = ({ width, height }: Size, scale: number): Size => ({ width: Math.round(width * scale), height: Math.round(height * scale) });

/** One of this app, or of another Axiboard on the same screen. */
const isOurs = ({ pid, app }: RawWindow): boolean => pid === process.pid || lettersOf(app).startsWith('axiboard');

/** What each system has in common: what it does not say it can see, it does not. */
abstract class SystemEyes implements Eyes {
  abstract readonly sees: Eyes['sees'];
  protected readonly deps: EyesDeps;

  constructor(deps: EyesDeps) {
    this.deps = deps;
  }

  unlockCode(): null {
    return null;
  }

  open(): Promise<void> {
    return Promise.resolve();
  }

  close(): void {
    /* It keeps nothing of what was allowed. */
  }

  lock(): void {
    /* Nor is anything unlocked here. */
  }

  windows(): Promise<SeenWindow[]> {
    return Promise.resolve([]);
  }

  async windowAt(point: Point): Promise<SeenWindow | null> {
    return windowUnder(await this.windows(), point);
  }

  abstract lookAt(window: SeenWindow): Promise<Picture | null>;

  lookAtDisplay(): Promise<SeenDisplay | null> {
    return Promise.resolve(null);
  }

  lookAtPicked(): Promise<Picture | null> {
    return Promise.resolve(null);
  }

  /** A picture out of what the system gives, or null: a capture that fails is one that shows nothing. */
  protected async capture(types: ('screen' | 'window')[], size: Size, isIt: (source: DesktopCapturerSource, all: DesktopCapturerSource[]) => boolean): Promise<NativeImage | null> {
    const sources = await this.deps.electron.desktopCapturer.getSources({ types, thumbnailSize: size, fetchWindowIcons: false }).catch(() => []);
    const image = sources.find((source) => isIt(source, sources))?.thumbnail;
    return image && !image.isEmpty() ? image : null;
  }
}

/** Where nothing of the screen can be seen. */
export class NoEyes extends SystemEyes {
  override readonly sees: Eyes['sees'] = 'nothing';

  override lookAt(): Promise<null> {
    return Promise.resolve(null);
  }
}

/** Wayland: the dialog of the system, each time. */
class PickedEyes extends NoEyes {
  override readonly sees = 'user-picks';

  override async lookAtPicked(): Promise<Picture | null> {
    const { screen } = this.deps.electron;
    const { bounds, scaleFactor } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const image = await this.capture(['screen', 'window'], pixelsOf(bounds, scaleFactor), () => true);
    return image && new ImagePicture(image);
  }
}

class WindowEyes extends SystemEyes {
  override readonly sees = 'windows';
  /** The look at a display that is going on: Axiboard's windows are kept out of one at a time. */
  private last: Promise<unknown> = Promise.resolve();

  override async windows(): Promise<SeenWindow[]> {
    return (await this.deps.lister.list()).map((raw) => {
      const { id, app, title, kind, categories, isActive, area } = raw;
      const { screen } = this.deps.electron;
      const corner = screen.screenToDipPoint({ x: area.x, y: area.y });
      const { scaleFactor } = screen.getDisplayNearestPoint(corner);
      const tells = { ...(kind === undefined ? {} : { kind }), ...(categories && { categories }), ...(isActive && { isActive }) };
      return { id, app, ...tells, title, area: { ...corner, width: area.width / scaleFactor, height: area.height / scaleFactor }, isOurs: isOurs(raw) };
    });
  }

  override async lookAt({ id, area }: SeenWindow): Promise<Picture | null> {
    const { scaleFactor } = this.deps.electron.screen.getDisplayNearestPoint(area);
    const image = await this.capture(['window'], pixelsOf(area, scaleFactor), (source) => source.id.split(':')[1] === id);
    return image && new ImagePicture(image);
  }

  override lookAtDisplay(): Promise<SeenDisplay | null> {
    const look = this.last.then(() => this.display());
    this.last = look.catch(() => null);
    return look;
  }

  private async display(): Promise<SeenDisplay | null> {
    const { screen } = this.deps.electron;
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const { bounds, scaleFactor } = display;
    const look = () => this.capture(['screen'], pixelsOf(bounds, scaleFactor), ({ display_id: of }, all) => of === String(display.id) || (all.length === 1 && screen.getAllDisplays().length === 1));
    const image = await this.withoutOurs(look, display);
    return image && { picture: new ImagePicture(image), area: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } };
  }

  private withoutOurs(look: () => Promise<NativeImage | null>, display: Display): Promise<NativeImage | null> {
    return this.deps.platform === 'win32' ? this.whileProtected(look) : this.paintedOver(look, display);
  }

  /** Windows leaves a protected window out of every picture, and shows what is behind it. */
  private async whileProtected<T>(look: () => Promise<T>): Promise<T> {
    const windows = this.deps.electron.BrowserWindow.getAllWindows().filter((window) => !window.isDestroyed() && !window.isContentProtected());
    for (const window of windows) window.setContentProtection(true);
    try {
      await wait(SETTLE_MS);
      return await look();
    } finally {
      for (const window of windows) if (!window.isDestroyed()) window.setContentProtection(false);
    }
  }

  /** X11 has no such thing: the drawings go for a moment, and the app's windows, which the user may be typing in, are painted over. */
  private async paintedOver(look: () => Promise<NativeImage | null>, { bounds }: Display): Promise<NativeImage | null> {
    const { nativeImage, screen } = this.deps.electron;
    const image = await this.deps.aside(async () => {
      await wait(SETTLE_MS);
      return look();
    });
    if (!image) return null;
    const origin = screen.dipToScreenPoint({ x: bounds.x, y: bounds.y });
    const over = (await this.deps.lister.list()).map((raw) => ({ area: { ...raw.area, x: raw.area.x - origin.x, y: raw.area.y - origin.y }, isOurs: isOurs(raw) }));
    return nativeImage.createFromBitmap(paintOver(image.toBitmap(), image.getSize(), over), image.getSize());
  }
}

export function eyesFor(deps: EyesDeps): Eyes {
  const { platform, arch, env } = deps;
  if (platform === 'linux') return env.XDG_SESSION_TYPE === 'wayland' || env.WAYLAND_DISPLAY ? new PickedEyes(deps) : new WindowEyes(deps);
  // koffi has no native part in the build for Windows on Arm.
  return platform === 'win32' && arch === 'x64' ? new WindowEyes(deps) : new NoEyes(deps);
}
