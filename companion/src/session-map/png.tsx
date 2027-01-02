// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A PNG of the map on a phone or tablet: the SVG is drawn out of sight by react-native-svg, which hands back its picture.
import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { SvgAst, parse, type XmlAST } from 'react-native-svg';

import type { DrawPng } from './export';

/** The longest side of a picture: larger ones do not fit in a phone's memory. */
const MOST = 4096;

const ENTITIES: Readonly<Record<string, string>> = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };
const plain = (text: string): string => text.replace(/&(lt|gt|quot|amp|#39);/g, (entity) => ENTITIES[entity]!);

/** react-native-svg reads texts as written: what the drawing escaped is put back. */
export function unescaped(ast: XmlAST): XmlAST {
  ast.children = ast.children.map((child) => (typeof child === 'string' ? plain(child) : unescaped(child)));
  for (const [name, value] of Object.entries(ast.props)) if (typeof value === 'string') ast.props[name] = plain(value);
  return ast;
}

export const pictureSize = ({ width, height }: { width: number; height: number }) => {
  const scale = Math.min(2, MOST / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
};

type Job = { svg: string; width: number; height: number; done: (base64: string) => void; failed: (error: Error) => void };

export function usePng(): { png: DrawPng; element: ReactNode } {
  const [job, setJob] = useState<Job | null>(null);
  const drawn = useRef<Svg>(null);
  const png: DrawPng = (svg, size) => new Promise((done, failed) => setJob({ svg, ...size, done, failed }));
  const take = ({ width, height, done, failed }: Job) => {
    // A frame later, when the drawing is on its view.
    requestAnimationFrame(() => {
      const picture = drawn.current;
      if (!picture) return failed(new Error('The picture could not be drawn'));
      picture.toDataURL((base64) => {
        setJob(null);
        done(base64);
      }, pictureSize({ width, height }));
    });
  };
  const element = job ? (
    <View style={styles.away} collapsable={false} onLayout={() => take(job)} aria-hidden>
      <SvgAst ast={parse(job.svg, unescaped)} override={{ ref: drawn, width: job.width, height: job.height }} />
    </View>
  ) : null;
  return { png, element };
}

const styles = StyleSheet.create({ away: { position: 'absolute', left: -100000, top: 0, opacity: 0 } });
