// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Features: the phones that may say yes to the screen, and taking one away.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { WindowApi } from '../../../common/ipc/types';
import { ScreenPhones } from './ScreenPhones';

const PIXEL = { id: 'ab12', name: 'Pixel' };
const api = { getScreenPhones: vi.fn<WindowApi['getScreenPhones']>(), removeScreenPhone: vi.fn<WindowApi['removeScreenPhone']>() };
const settle = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
  });
const open = async (): Promise<HTMLElement> => {
  const { container } = render(<ScreenPhones />);
  await settle();
  return container;
};

beforeEach(() => {
  vi.clearAllMocks();
  api.getScreenPhones.mockResolvedValue({ isHere: true, phones: [PIXEL] });
  api.removeScreenPhone.mockResolvedValue({ ok: true });
  Reflect.set(window, 'api', api);
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
});

test('a phone is taken away with its button, which waits for the answer of the system', async () => {
  await open();
  let answer = (): void => undefined;
  api.removeScreenPhone.mockReturnValue(
    new Promise((resolve) => {
      answer = () => {
        resolve({ ok: true });
      };
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Remove Pixel' }));
  expect(screen.getByRole('button')).toBeDisabled();
  expect(screen.getByRole('button')).toHaveTextContent('Asking…');
  api.getScreenPhones.mockResolvedValue({ isHere: true, phones: [] });
  answer();
  await settle();
  await settle();
  expect(api.removeScreenPhone).toHaveBeenCalledWith(PIXEL.id);
  expect(screen.queryByText('Pixel')).toBeNull();
  expect(screen.getByText('None yet.')).toBeInTheDocument();
});

test('what the system did not allow is said, and the phone stays', async () => {
  api.removeScreenPhone.mockResolvedValue({ ok: false, why: 'It was cancelled on the Mac, so nothing changed.' });
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Remove Pixel' }));
  await settle();
  expect(screen.getByRole('alert')).toHaveTextContent('nothing changed');
  expect(screen.getByText('Pixel')).toBeInTheDocument();
});

test('nothing is there where no phone may, before it is known, or once it is closed', async () => {
  api.getScreenPhones.mockResolvedValue({ isHere: false, phones: [] });
  expect(await open()).toBeEmptyDOMElement();
  Reflect.set(window, 'api', {});
  expect(await open()).toBeEmptyDOMElement();
  Reflect.set(window, 'api', api);
  const { container, unmount } = render(<ScreenPhones />);
  expect(container).toBeEmptyDOMElement();
  unmount();
  await settle();
});
