/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, it } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';

import { MICROPHONE_SETTINGS, pagePermission } from '../permissions';

const desktop = path.join(__dirname, '..', '..');
const plist = (file: string) => fs.readFileSync(path.join(desktop, file), 'utf8');

it('the app\'s own page has the camera, the microphone and the clipboard, and nothing framed in it does', () => {
  const asks = (permission: string, mediaTypes?: string[]) => [true, false].map((isOwnPage) => pagePermission({ permission, isOwnPage, ...(mediaTypes ? { mediaTypes } : {}) }));
  expect(asks('media', ['video'])).toEqual(['yes', 'no']);
  expect(asks('media', ['audio'])).toEqual(['ask-for-microphone', 'no']);
  expect(asks('media', ['video', 'audio'])).toEqual(['ask-for-microphone', 'no']);
  // Whether it has it, asked without saying what for.
  expect(asks('media')).toEqual(['yes', 'no']);
  expect(asks('clipboard-read')).toEqual(['yes', 'no']);
  expect(asks('geolocation')).toEqual(['no', 'no']);
  expect(asks('display-capture')).toEqual(['no', 'no']);
});

it('the settings of the microphone are the system\'s, where it has them', () => {
  expect(MICROPHONE_SETTINGS.darwin).toMatch(/Privacy_Microphone$/);
  expect(MICROPHONE_SETTINGS.win32).toMatch(/^ms-settings:/);
  expect(MICROPHONE_SETTINGS.linux).toBeUndefined();
});

it('on a Mac the microphone is for the app and its helpers alone, and macOS is told what it is for', () => {
  const { entitlements, entitlementsInherit, extendInfo, sign } = JSON.parse(plist('package.json')).build.mac;
  const microphone = '  <key>com.apple.security.device.audio-input</key>\n  <true/>\n';
  expect(plist(entitlements)).toContain(microphone);
  expect(plist(entitlements).replace(microphone, '')).toBe(plist(entitlementsInherit));
  expect(extendInfo.NSMicrophoneUsageDescription).toMatch(/while you dictate/);
  // Which gives the helpers what the app has (scripts/sign-mac.mjs of the desktop app).
  expect(sign).toBe('./scripts/sign-mac.mjs');
});
