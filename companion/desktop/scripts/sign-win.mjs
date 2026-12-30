// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard Remote's Windows signature: that of Axiboard (../../../scripts/sign-win.mjs, which says how and is tested
// there). electron-builder takes a hook only from inside the folder of the app it builds, hence this file.
export { beforePack, sign } from '../../../scripts/sign-win.mjs';
