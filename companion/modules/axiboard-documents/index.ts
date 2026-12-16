// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { requireOptionalNativeModule } from 'expo';

// The Markdown files other apps open Axiboard with ("Open with" on Android, the
// Files app and the share sheet on iOS): what each one is, its text, and
// saving it where it came from when the system allows it. On iOS the original
// is reached through the security-scoped URL the system handed over (kept by
// AxiboardDocumentsAppDelegate) or, later, its bookmark. Without the native
// module (Expo Go, an app built before it) nothing opens.

export type OpenedDocument = {
  /** content:// (Android) or file:// (iOS): what the system handed over. */
  uri: string;
  /** The name the other app shows (not the end of a content:// URI). */
  name: string;
  size: number | null;
  mimeType: string | null;
  /** Whether a save can go to the original. */
  canWrite: boolean;
  /** Android: the permission outlives this run of the app. */
  persisted: boolean;
  /** iOS: the original, to reach it again after a restart (base64). */
  bookmark: string | null;
};

type Native = {
  takeLaunchDocument(): OpenedDocument | null;
  describe(uri: string): Promise<OpenedDocument>;
  readText(uri: string, maxBytes: number): Promise<string>;
  writeText(uri: string, text: string): Promise<void>;
  resolve(uri: string, bookmark: string | null): Promise<string | null>;
};

const native = requireOptionalNativeModule<Native>('AxiboardDocuments');

/** Whether this build can open files from other apps. */
export const documentsAvailable = !!native;

function unavailable(): Error {
  return Object.assign(new Error('This build cannot open files from other apps'), { code: 'UNAVAILABLE' });
}

/** The file the app was started to open, once: the router can miss it at a cold start. */
export function takeLaunchDocument(): OpenedDocument | null {
  return native ? native.takeLaunchDocument() : null;
}

export async function describeDocument(uri: string): Promise<OpenedDocument> {
  if (!native) throw unavailable();
  return native.describe(uri);
}

/** Its text; rejects with code TOO_LARGE past `maxBytes`, NOT_FOUND or NO_PERMISSION. */
export async function readDocumentText(uri: string, maxBytes: number): Promise<string> {
  if (!native) throw unavailable();
  return native.readText(uri, maxBytes);
}

/** Replaces the original's text; rejects with code READ_ONLY or NO_PERMISSION. */
export async function writeDocumentText(uri: string, text: string): Promise<void> {
  if (!native) throw unavailable();
  return native.writeText(uri, text);
}

/** A URI that reaches the original now (from its bookmark on iOS), or null when it cannot be read any more. */
export async function resolveDocument(entry: { uri: string; bookmark: string | null }): Promise<string | null> {
  if (!native) return null;
  try {
    return await native.resolve(entry.uri, entry.bookmark);
  } catch {
    return null;
  }
}
