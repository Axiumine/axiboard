// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, expect, it } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { show, unmountAll } from '@/agents/testing/desktop';
import { Avatar } from '../Avatar';

afterEach(unmountAll);

const pictureOf = async (url: string | null, size?: number) => {
  const shown = await show(<Avatar login="ann" url={url} size={size} />);
  return { texts: textsOf(shown), source: shown.container.queryAll((node) => node.type === 'Image').map((node) => node.props.source) };
};

it('asks for the picture in the size it is drawn, whatever the address has already', async () => {
  expect((await pictureOf('https://avatars.example/1')).source).toEqual([{ uri: 'https://avatars.example/1?s=66' }]);
  expect((await pictureOf('https://avatars.example/1?v=4', 16)).source).toEqual([{ uri: 'https://avatars.example/1?v=4&s=48' }]);
});

it('draws a picture sent whole as it is', async () => {
  expect((await pictureOf('data:image/png;base64,AA')).source).toEqual([{ uri: 'data:image/png;base64,AA' }]);
});

it('is a letter without a picture, or with an address that is not https', async () => {
  expect(await pictureOf(null)).toEqual({ texts: ['A'], source: [] });
  expect(await pictureOf('http://avatars.example/1')).toEqual({ texts: ['A'], source: [] });
  expect(textsOf(await show(<Avatar login="" url={null} />))).toEqual(['?']);
});
