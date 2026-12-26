// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The versions of a release (docs/releasing.md): a release tag is `v<major>.<minor>.<patch>`, and the store carries the
// same version in the name of its release.
'use strict';

const RELEASE_TAG = /^v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/;

/** The first release tag of `names`, which come in the order of preference, or undefined. */
function lastReleaseTag(names) {
  return names.find((name) => RELEASE_TAG.test(name));
}

/** The version a release tag names. */
function versionOfTag(tag) {
  const match = RELEASE_TAG.exec(tag);
  if (match === null) throw new Error(`"${tag}" is not a release tag of the form v1.2.3`);
  return match[1];
}

/** Negative when version `a` is older than version `b`, 0 when they are the same, positive when newer. */
function compareVersions(a, b) {
  const right = b.split('.').map(Number);
  const differences = a.split('.').map((part, index) => Number(part) - right[index]);
  return differences.find((difference) => difference !== 0) ?? 0;
}

module.exports = { lastReleaseTag, versionOfTag, compareVersions };
