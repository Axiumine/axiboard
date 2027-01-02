// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, Text } from 'react-native';

import type { SheetOption } from '../Sheet';

// A sheet for the tests: its title and its options as lines to tap, only while it is open. A test puts it in place of
// the real one with jest.mock('@/components/Sheet', () => jest.requireActual('@/components/testing/sheet')).

type Props = { visible: boolean; title?: string; options?: SheetOption[]; onClose: () => void; children?: React.ReactNode; footer?: string };

export function Sheet({ visible, title, options, onClose, children, footer }: Props) {
  if (!visible) return null;
  return (
    <>
      <Text>{`Sheet: ${title}`}</Text>
      <Pressable accessibilityLabel="Close the sheet" onPress={onClose} />
      {children}
      {options?.map((option) => (
        <Text
          key={option.label}
          accessibilityLabel={option.hint}
          onPress={
            option.disabled
              ? undefined
              : () => {
                  if (!option.stay) onClose();
                  option.onPress();
                }
          }
        >
          {option.label}
        </Text>
      ))}
      {footer ? <Text>{footer}</Text> : null}
    </>
  );
}
