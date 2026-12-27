// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the native library of the dictation engines is, without opening it: a
// package of its own for each kind of computer it is made for.
import path from 'node:path';

const MADE_FOR: Readonly<Record<string, string>> = {
  'darwin-arm64': 'metal',
  'linux-arm64': 'cpu-vulkan',
  'linux-x64': 'cpu-vulkan',
  'win32-x64': 'cpu-vulkan',
};

/** The npm package with the library for this kind of computer, or null when it is not made for it. */
export function speechLibraryPackage(platform: string, arch: string): string | null {
  const made = MADE_FOR[`${platform}-${arch}`];
  return made ? `@transcribe-cpp/${platform}-${arch}-${made}` : null;
}

const NATIVE_NAMES: Readonly<Record<string, string>> = { darwin: 'libtranscribe.dylib', win32: 'transcribe.dll' };
const PACKED = /app\.asar(?=[\\/])/;

/**
 * The native library of a folder. The system cannot open one inside app.asar: the build keeps it beside the archive.
 * From the sources the environment may name another; a packed app opens no library but its own.
 */
export const nativeIn = (folder: string, platform: string, named?: string): string =>
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- fixed words with nothing repeated
  named && !PACKED.test(folder) ? named : path.join(folder.replace(PACKED, 'app.asar.unpacked'), NATIVE_NAMES[platform] ?? 'libtranscribe.so');

/** The library of this kind of computer, or null when the app has none. `resolve` is require's. */
export function speechLibraryFile({ platform, arch }: { platform: string; arch: string }, resolve: (name: string) => string): string | null {
  const name = speechLibraryPackage(platform, arch);
  if (name === null) return null;
  try {
    return nativeIn(path.dirname(resolve(`${name}/package.json`)), platform);
  } catch {
    return null;
  }
}
