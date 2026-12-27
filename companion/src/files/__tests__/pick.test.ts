// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { pickUploads } from '../upload';

// What the pickers are asked for, and what comes of their answers.

jest.mock('expo-file-system', () => ({ File: class {}, Directory: class {}, Paths: {}, FileMode: {} }));
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({
    canceled: false,
    assets: [
      { uri: 'cache/a.apk', name: 'dir/a.apk', size: 7 },
      { uri: 'cache/b', name: 'b' },
    ],
  })),
}));
jest.mock('expo-image-picker', () => ({
  UIImagePickerPreferredAssetRepresentationMode: { Current: 'current' },
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'cache/film.mov', fileName: 'film.mov', fileSize: 9 }] })),
}));
jest.mock('@/store/connection', () => ({ request: jest.fn() }));

const asked = () => jest.mocked(ImagePicker.launchImageLibraryAsync).mock.calls.at(-1)?.[0]?.mediaTypes;
const allow = (granted: boolean) => jest.mocked(ImagePicker.requestMediaLibraryPermissionsAsync).mockResolvedValue({ granted } as ImagePicker.MediaLibraryPermissionResponse);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('pickUploads', () => {
  it('gives each file its size, when the picker knows it', async () => {
    const files = await pickUploads('files');
    expect(files.map((file) => [file.uri, file.size])).toEqual([
      ['cache/a.apk', 7],
      ['cache/b', undefined],
    ]);
    expect(files[0].name).not.toContain('/');
  });

  it('shows photos alone, and asks for nothing, unless videos are wanted', async () => {
    await pickUploads('photos');
    expect(asked()).toEqual(['images']);
    expect(ImagePicker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
  });

  it('shows videos too on iOS once allowed, and photos alone when not', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'ios');
    allow(true);
    expect(await pickUploads('photos', { videos: true })).toEqual([{ uri: 'cache/film.mov', name: 'film.mov', size: 9 }]);
    expect(asked()).toEqual(['images', 'videos']);
    allow(false);
    await pickUploads('photos', { videos: true });
    expect(asked()).toEqual(['images']);
    platform.restore();
  });

  it('shows videos on Android with no permission to ask', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    await pickUploads('photos', { videos: true });
    expect(asked()).toEqual(['images', 'videos']);
    expect(ImagePicker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
    platform.restore();
  });
});
