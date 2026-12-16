// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Original from 'expo-image-picker';

import { getDocumentAsync } from './document-picker';

// expo-image-picker on a computer: pictures come from the file picker. There is
// no camera to take them with (the pairing code's scanner is expo-camera's).

export { launchCameraAsync, requestCameraPermissionsAsync, UIImagePickerPreferredAssetRepresentationMode } from 'expo-image-picker';

async function sizeOf(uri: string): Promise<{ width: number; height: number }> {
  const image = new Image();
  image.src = uri;
  try {
    await image.decode();
  } catch {
    throw new Error('This picture could not be opened');
  }
  return { width: image.naturalWidth, height: image.naturalHeight };
}

export async function launchImageLibraryAsync(options: Original.ImagePickerOptions = {}): Promise<Original.ImagePickerResult> {
  const result = await getDocumentAsync({ type: 'image/*', multiple: !!options.allowsMultipleSelection });
  if (result.canceled) return { canceled: true, assets: null };
  const limit = options.selectionLimit || result.assets.length;
  const assets: Original.ImagePickerAsset[] = [];
  for (const { uri, name, mimeType, size } of result.assets.slice(0, limit)) {
    assets.push({ uri, ...(await sizeOf(uri)), fileName: name, mimeType, fileSize: size, type: 'image' } as Original.ImagePickerAsset);
  }
  return { canceled: false, assets };
}
