// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { describe, expect, it } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { ComposerField } from '../ComposerField';

describe('the field of a composer', () => {
  it('does not take the screen over on Android, as on a phone on its side it would', async () => {
    const renderer = createRoot();
    await act(async () => renderer.render(<ComposerField value="" placeholder="Type a command" />));
    const field = renderer.container.queryAll((node) => node.props.placeholder === 'Type a command')[0];
    expect(field?.props.disableFullscreenUI).toBe(true);
    await act(async () => renderer.unmount());
  });
});
