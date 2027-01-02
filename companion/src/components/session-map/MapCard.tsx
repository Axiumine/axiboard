// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One card in its place on the map.
import { Pressable, StyleSheet } from 'react-native';

import { nodeLabel } from '@/session-map/words';
import { CARD_WIDTH, type PlacedCard } from '@axiboard/shared/session-map/layout';
import { CardBody, cardFrame } from './CardBody';

type Props = { card: PlacedCard; isLit: boolean; isChosen: boolean; onPick: (id: string) => void; onMenu: (id: string) => void };

export function MapCard({ card: { seen, x, y, height }, isLit, isChosen, onPick, onMenu }: Props) {
  const { id } = seen.node;
  return (
    <Pressable
      onPress={() => onPick(id)}
      // A right click on a computer (shell/shims/pressable.tsx).
      onLongPress={() => onMenu(id)}
      hitSlop={seen.isVeiled ? SLOP : undefined}
      style={[styles.card, cardFrame(seen, isChosen), { left: x, top: y, width: CARD_WIDTH, height }, !isLit && styles.unlit]}
      accessibilityRole="button"
      accessibilityLabel={nodeLabel(seen)}
      accessibilityState={{ selected: isChosen }}
    >
      <CardBody seen={seen} fixed />
    </Pressable>
  );
}

/** A low mark is still a target of 44. */
const SLOP = { top: 5, bottom: 5 };

const styles = StyleSheet.create({ card: { position: 'absolute' }, unlit: { opacity: 0.34 } });
