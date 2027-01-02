// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's drawings for the icons the icon font lacks (renderer/app/shell/SidebarStrip.tsx), for the strip and the phone's bar.
import Svg, { Path } from 'react-native-svg';

const AGENTS = ['M12 8V4H8', 'M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z', 'M2 14h2', 'M20 14h2', 'M15 13v2', 'M9 13v2'];

const SIDEBAR = 'M6 4h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z';

const PATHS: Readonly<Record<string, readonly string[]>> = {
  // A question in a bubble.
  needs: ['M7.9 20A9 9 0 1 0 4 16.1L2 22Z', 'M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3', 'M12 17h.01'],
  // Agents in the strip, and on the phone's bar.
  roster: AGENTS,
  agents: AGENTS,
  opened: ['M20 7h-3a2 2 0 0 1-2-2V2', 'M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z', 'M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8'],
  index: ['M8 3H5a2 2 0 0 0-2 2v3', 'M16 3h3a2 2 0 0 1 2 2v3', 'M8 21H5a2 2 0 0 1-2-2v-3', 'M16 21h3a2 2 0 0 0 2-2v-3', 'm8 10 2 2-2 2', 'M13 14h3'],
  // The sidebar whole, and compact.
  'sidebar-open': [SIDEBAR, 'M9 4v16', 'm14 10 2 2-2 2'],
  'sidebar-close': [SIDEBAR, 'M9 4v16', 'm16 10-2 2 2 2'],
};

/** How `tab` is drawn; undefined for one that keeps its icon of the font. */
export function tabGlyph(tab: string): ((size: number, color: string) => React.ReactElement) | undefined {
  const paths = PATHS[tab];
  if (!paths) return undefined;
  return function glyph(size, color) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {paths.map((d) => (
          <Path key={d} d={d} />
        ))}
      </Svg>
    );
  };
}
