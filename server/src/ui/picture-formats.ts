// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pictures the terminal draws and takes into a message, each by the first bytes of its format.
export const PICTURE_FORMATS = [
  { format: 'PNG', extension: 'png', starts: /^\u0089PNG/ },
  { format: 'JPEG', extension: 'jpg', starts: /^\u00ff\u00d8\u00ff/ },
  { format: 'GIF', extension: 'gif', starts: /^GIF8/ },
  { format: 'WebP', extension: 'webp', starts: /^RIFF[\s\S]{4}WEBP/ },
] as const;
