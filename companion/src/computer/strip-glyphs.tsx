// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's drawings for the strip's Agents, Files and Terminals (renderer/app/shell/SidebarStrip.tsx), which the icon font lacks.
import Svg, { Path } from 'react-native-svg';

const PATHS: Readonly<Record<string, readonly string[]>> = {
  agents: ['M12 8V4H8', 'M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z', 'M2 14h2', 'M20 14h2', 'M15 13v2', 'M9 13v2'],
  opened: ['M20 7h-3a2 2 0 0 1-2-2V2', 'M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z', 'M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8'],
  index: ['M8 3H5a2 2 0 0 0-2 2v3', 'M16 3h3a2 2 0 0 1 2 2v3', 'M8 21H5a2 2 0 0 1-2-2v-3', 'M16 21h3a2 2 0 0 0 2-2v-3', 'm8 10 2 2-2 2', 'M13 14h3'],
};

/** How the strip draws `tab`; undefined for one that keeps its icon of the font. */
export function stripGlyph(tab: string): ((size: number, color: string) => React.ReactElement) | undefined {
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
