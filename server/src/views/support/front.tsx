// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box that asks for a star, from wherever the interface is: put under the side bar while it is due, with its two
// buttons in the palette too, for the keyboard.
import { useEffect, useRef } from 'react';
import { REPOSITORY_URL } from '../../../../src/common/repository';
import { useCommands } from '../../ui/command-registry';
import { useCopy } from '../../ui/clipboard';
import { useShell } from '../../ui/hooks';
import { useWaiting } from '../../ui/waiting';
import { STAR_TEXT, StarBox } from './star-box';
import { useStar } from './use-star';

export function SupportFront(): null {
  const { dialogs } = useShell();
  const { foot } = useWaiting();
  const copy = useCopy();
  const star = useStar();
  const ask = async (): Promise<void> => {
    const text = `${STAR_TEXT} Open this address in a browser:\n\n${REPOSITORY_URL}`;
    if (!(await dialogs.confirm({ title: 'Star on GitHub', text, yes: 'Copy the address' }))) return;
    copy(REPOSITORY_URL);
    star.starred();
  };
  const latest = useRef({ ask, close: star.close });
  latest.current = { ask, close: star.close };
  useEffect(() => {
    if (!star.due) return undefined;
    foot.set(() => <StarBox onStar={() => void latest.current.ask()} onClose={() => latest.current.close()} />);
    return () => foot.set(() => null);
  }, [foot, star.due]);
  const buttons = [
    { id: 'star-axiboard', label: 'Star Axiboard on GitHub', group: 'Axiboard', run: () => void ask() },
    { id: 'close-star-box', label: 'Close the box that asks for a star', group: 'Axiboard', run: star.close },
  ];
  useCommands(star.due ? buttons : []);
  return null;
}
