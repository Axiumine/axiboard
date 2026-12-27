// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { PendingAttachment } from '@/sessions/attachments';
import { call, canEdit, editPhotos, keepEdited, parseMessage, photoScripts, usePhotoEditing } from '../editing';

jest.mock('../keep', () => ({ keepJpeg: async (base64: string) => ({ uri: `file:///cache/${base64}.jpg`, size: 3 }) }));

const photo = (name: string): PendingAttachment => ({ uri: `file:///${name}`, name, mimeType: 'image/jpeg', size: 10 });

describe('editing photos', () => {
  beforeEach(() => {
    usePhotoEditing.setState({ job: null });
  });

  it('waits for the editor, and gives back what it gives', async () => {
    const answer = editPhotos([photo('a.jpg')], { fresh: true });
    const { job } = usePhotoEditing.getState();
    expect(job).toMatchObject({ fresh: true, photos: [photo('a.jpg')] });
    job!.done([photo('b.jpg')]);
    expect(await answer).toEqual([photo('b.jpg')]);
    expect(usePhotoEditing.getState().job).toBeNull();
  });

  it('says when the editor was closed without them', async () => {
    const answer = editPhotos([photo('a.jpg')], { fresh: true });
    usePhotoEditing.getState().job!.done(null);
    expect(await answer).toBeNull();
  });

  it('is not opened for nothing, nor over another edit: those go as they are', async () => {
    expect(await editPhotos([], { fresh: true })).toEqual([]);
    expect(usePhotoEditing.getState().job).toBeNull();
    void editPhotos([photo('a.jpg')], { fresh: true });
    const first = usePhotoEditing.getState().job;
    expect(await editPhotos([photo('b.jpg')], { fresh: false })).toEqual([photo('b.jpg')]);
    expect(usePhotoEditing.getState().job).toBe(first);
  });

  it('is for the pictures every phone can draw', () => {
    expect(['image/jpeg', 'image/png', 'image/webp'].every((mimeType) => canEdit({ mimeType }))).toBe(true);
    expect(['image/heic', 'image/svg+xml', 'application/pdf', undefined].some((mimeType) => canEdit({ mimeType }))).toBe(false);
  });

  it('keeps the name, as a JPEG', async () => {
    expect(await keepEdited(photo('my shot.png'), 'AAAA')).toEqual({ uri: 'file:///cache/AAAA.jpg', name: 'my shot.jpg', mimeType: 'image/jpeg', size: 3 });
    expect((await keepEdited(photo('.png'), 'AAAA')).name).toBe('photo.jpg');
  });
});

describe('the photo page', () => {
  it('is given a large photo in pieces, all of it', () => {
    const base64 = 'ab'.repeat(600_000);
    const scripts = photoScripts('0', 'image/jpeg', base64);
    expect(scripts[0]).toBe('window.ax.begin("0","image/jpeg");true;');
    expect(scripts.at(-1)).toBe('window.ax.end("0");true;');
    expect(
      scripts
        .slice(1, -1)
        .map((script) => script.slice('window.ax.part("0","'.length, -'");true;'.length))
        .join(''),
    ).toBe(base64);
    expect(scripts.length).toBeGreaterThan(3);
  });

  it('is called with values that stay values, and its answers are read', () => {
    expect(call('color', '");alert(1)//')).toBe('window.ax.color("\\");alert(1)//");true;');
    expect(parseMessage('{"type":"ready"}')).toEqual({ type: 'ready' });
    for (const bad of ['', 'null', '[]', '{"key":"0"}']) expect(parseMessage(bad)).toBeNull();
  });
});
