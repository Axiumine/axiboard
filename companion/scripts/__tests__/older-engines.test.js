/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const PLACES = [
  [Promise, 'withResolvers'],
  [ArrayBuffer.prototype, 'transferToFixedLength'],
];
const own = PLACES.map(([target, name]) => Object.getOwnPropertyDescriptor(target, name));
const load = () => jest.isolateModules(() => require('../document-page/older-engines'));

describe('What the PDF page adds for older phones', () => {
  afterEach(() => PLACES.forEach(([target, name], i) => Object.defineProperty(target, name, own[i])));

  it('gives pdf.js what an older engine lacks', async () => {
    for (const [target, name] of PLACES) delete target[name];
    load();
    const good = Promise.withResolvers();
    good.resolve('drawn');
    await expect(good.promise).resolves.toBe('drawn');
    const bad = Promise.withResolvers();
    bad.reject(new Error('damaged'));
    await expect(bad.promise).rejects.toThrow('damaged');
    const { buffer } = Uint8Array.of(1, 2, 3);
    expect([...new Uint8Array(buffer.transferToFixedLength(2))]).toEqual([1, 2]);
    expect([...new Uint8Array(buffer.transferToFixedLength(4))]).toEqual([1, 2, 3, 0]);
    expect([...new Uint8Array(buffer.transferToFixedLength())]).toEqual([1, 2, 3]);
    expect(Object.keys(Promise)).toEqual([]);
  });

  it('leaves what the engine has', () => {
    load();
    PLACES.forEach(([target, name], i) => expect(target[name]).toBe(own[i].value));
  });
});
