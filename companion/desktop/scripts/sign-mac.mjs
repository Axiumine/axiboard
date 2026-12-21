// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard Remote's Mac signature and notarization: those of Axiboard (../../../scripts/sign-mac.mjs, which says how and
// is tested there), with the copy of @electron/osx-sign that this package has, since the release builds it without the
// packages of the desktop app.
import { signAsync as signApp } from '@electron/osx-sign';

import { artifactBuildCompleted, sign as signWithDeveloperId } from '../../../scripts/sign-mac.mjs';

export { artifactBuildCompleted };

/**
 * @param {import('@electron/osx-sign').SignOptions} options
 * @param {unknown} [packager]
 */
export const sign = (options, packager) => signWithDeveloperId(options, packager, { signApp });
