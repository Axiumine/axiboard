// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { FileRef } from '../contract';
import { needShell, shell } from '../shell';

// expo-file-system on a computer, as much of it as the app uses: files and
// folders of the shell's (axiboard-file://<root>/<path>), and a file the user
// picked or dropped (blob:, known here by its address).

const PREFIX = 'axiboard-file://';

/** Files picked, dropped or pasted: a blob: address says nothing of them by itself. */
const picked = new Map<string, Blob>();

/** An address for a file the user gave, which File below reads. */
export function keepPicked(file: Blob): string {
  const uri = URL.createObjectURL(file);
  picked.set(uri, file);
  return uri;
}

type Part = string | Directory | File;
const uriOf = (part: Part): string => (typeof part === 'string' ? part : part.uri);

function join(parts: Part[]): string {
  const [first, ...rest] = parts.map(uriOf);
  return rest.reduce((uri, part) => `${uri.replace(/\/+$/, '')}/${part.split('/').map(encodeURIComponent).join('/')}`, first);
}

function refOf(uri: string): FileRef {
  if (!uri.startsWith(PREFIX)) throw new Error('This file is not on this computer');
  const [root, ...path] = uri.slice(PREFIX.length).split('/');
  return { root, path: path.filter(Boolean).map(decodeURIComponent).join('/') };
}
const uriOfRef = ({ root, path }: FileRef): string => PREFIX + [root, ...path.split('/').filter(Boolean).map(encodeURIComponent)].join('/');
const parentUri = (uri: string): string => uri.slice(0, uri.lastIndexOf('/'));
const lastName = (uri: string): string => decodeURIComponent(uri.slice(uri.lastIndexOf('/') + 1));

function base64Of(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read'));
    reader.readAsDataURL(blob);
  });
}

async function blobOf(uri: string): Promise<Blob> {
  return picked.get(uri) ?? (await fetch(uri)).blob();
}

export enum FileMode {
  ReadWrite = 'rw',
  ReadOnly = 'r',
  WriteOnly = 'w',
  Append = 'wa',
  Truncate = 'rwt',
}

export class Directory {
  readonly uri: string;

  constructor(...parts: Part[]) {
    this.uri = join(parts);
  }

  get name() {
    return lastName(this.uri);
  }
  get exists() {
    return needShell().files.exists(refOf(this.uri));
  }
  create(_options?: object) {
    needShell().files.makeFolder(refOf(this.uri));
  }
  delete() {
    needShell().files.remove(refOf(this.uri));
  }
  list(): (Directory | File)[] {
    return needShell()
      .files.list(refOf(this.uri))
      .map(({ name, folder }) => (folder ? new Directory(this, name) : new File(this, name)));
  }
  createDirectory(name: string): Directory {
    const made = new Directory(this, name);
    made.create();
    return made;
  }

  /** The system's folder picker; rejects when it is closed, as on a phone. */
  static async pickDirectoryAsync(_initial?: string): Promise<Directory> {
    const chosen = await needShell().files.pickFolder();
    if (!chosen) throw new Error('No folder was chosen');
    return new Directory(uriOfRef(chosen.ref));
  }
}

export class File {
  uri: string;

  constructor(...parts: Part[]) {
    this.uri = join(parts);
  }

  private get blob() {
    return this.uri.startsWith('blob:');
  }
  get name() {
    return lastName(this.uri);
  }
  get exists() {
    return this.blob || needShell().files.exists(refOf(this.uri));
  }
  /** 0 for a blob: that is not known yet: reading it says. */
  get size(): number {
    return this.blob ? (picked.get(this.uri)?.size ?? 0) : needShell().files.size(refOf(this.uri));
  }

  create(_options?: object) {
    const { files } = needShell();
    files.makeFolder(refOf(parentUri(this.uri)));
    files.writeText(refOf(this.uri), '');
  }
  delete() {
    needShell().files.remove(refOf(this.uri));
  }
  textSync(): string {
    return needShell().files.readText(refOf(this.uri));
  }
  async text(): Promise<string> {
    return this.blob ? (await blobOf(this.uri)).text() : this.textSync();
  }
  writeSync(text: string) {
    needShell().files.writeText(refOf(this.uri), text);
  }
  write(content: string, { encoding, append = false }: { encoding?: 'utf8' | 'base64'; append?: boolean } = {}): Promise<void> {
    return needShell().files.write(refOf(this.uri), encoding === 'base64' ? { base64: content } : { text: content }, append);
  }
  async base64(): Promise<string> {
    if (this.blob) return base64Of(await blobOf(this.uri));
    return base64Of(new Blob([(await needShell().files.read(refOf(this.uri), 0, this.size)) as BlobPart]));
  }
  rename(name: string) {
    needShell().files.rename(refOf(this.uri), name);
    this.uri = `${parentUri(this.uri)}/${encodeURIComponent(name)}`;
  }
  copy(to: Directory | File): Promise<void> {
    const target = to instanceof Directory ? new File(to, this.name) : to;
    return needShell().files.copy(refOf(this.uri), refOf(target.uri));
  }

  /** Read a piece at a time from the start: a large file never sits in memory whole. */
  open(_mode?: FileMode) {
    let offset = 0;
    const size = this.size;
    const read = async (length: number): Promise<Uint8Array> => {
      const bytes = this.blob ? new Uint8Array(await (await blobOf(this.uri)).slice(offset, offset + length).arrayBuffer()) : await needShell().files.read(refOf(this.uri), offset, length);
      offset += bytes.length;
      return bytes;
    };
    return { size, readBytes: read, close() {} };
  }

  /** The system's save dialog, then this file there. False when closed. */
  async saveAs(name = this.name): Promise<boolean> {
    if (!this.blob) return needShell().files.saveAs(refOf(this.uri), name);
    const copy = new File(Paths.cache, `save-${Date.now()}`);
    copy.create();
    try {
      await copy.write(await this.base64(), { encoding: 'base64' });
      return await needShell().files.saveAs(refOf(copy.uri), name);
    } finally {
      copy.delete();
    }
  }
}

export const Paths = {
  document: new Directory(`${PREFIX}document`),
  cache: new Directory(`${PREFIX}cache`),
};

/** Whether files can be kept at all: a plain browser has none. */
export const filesAvailable = !!shell;
