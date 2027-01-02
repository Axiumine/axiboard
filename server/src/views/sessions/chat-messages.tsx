// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One block of the conversation on screen: its words, a change in its colours, its small pictures, and of an interface
// the agent showed what it says. The block the keys act on has a bar at its side.
import type { GenUiRef } from '@axiboard/shared/chat/genui';
import type { ChatImage } from '@axiboard/shared/chat/transcript';
import type { MouseEvent } from '@opentui/core';
import { useMemo, type ReactNode } from 'react';
import { isLong, LongWords } from '../../ui/long-text';
import { MarkdownText } from '../../ui/markdown-text';
import { RIGHT_BUTTON } from '../../ui/mouse';
import { Prose } from '../../ui/sideways';
import { Message } from '../../ui/state';
import { sourceText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';
import { colorOf } from '../../ui/tone';
import { bytesOfAddress, Thumbnail } from './chat-attachments';
import type { Block } from './chat-model';
import { drawUi, parseUi } from './ui-model';
import { Line } from './ui-view';

export const blockId = (key: string): string => `chat-${key}`;

const MOST_PICTURES = 4;
/** As much of an interface as the conversation shows; all of it is on its own screen. */
const PREVIEW_LINES = 16;

/** A change, its lines added and taken away told by their sign and their colour. */
function Changes({ block }: Readonly<{ block: Block }>): ReactNode {
  const theme = useTheme();
  const colour = (line: string): string => {
    if (line.startsWith('    + ')) return theme.ok;
    return line.startsWith('    - ') ? theme.danger : colorOf(theme, block.tone);
  };
  return (
    <Prose fg={theme.text}>
      {block.text.split('\n').map((line, at) => (
        <span key={at} fg={colour(line)}>
          {at ? `\n${line}` : line}
        </span>
      ))}
    </Prose>
  );
}

function Words({ block }: Readonly<{ block: Block }>): ReactNode {
  const theme = useTheme();
  // A conversation holds files, changes and the output of commands: none of their control characters reaches the screen.
  const text = useMemo(() => sourceText(block.text), [block.text]);
  if (block.changes) return <Changes block={{ ...block, text }} />;
  if (block.markdown) return <MarkdownText content={block.text} focused={false} inline />;
  // A pasted log or a long command: only its rows on screen are drawn.
  if (isLong(text)) return <LongWords text={text} color={colorOf(theme, block.tone)} />;
  return <Prose fg={colorOf(theme, block.tone)}>{text}</Prose>;
}

function Pictures({ images, open }: Readonly<{ images: readonly ChatImage[]; open: (at: number) => void }>): ReactNode {
  const theme = useTheme();
  const shown = useMemo(() => images.slice(0, MOST_PICTURES).map((image) => ({ uri: image.uri, bytes: bytesOfAddress(image.uri) })), [images]);
  return (
    <box flexDirection="row" flexWrap="wrap" flexShrink={0}>
      {shown.map(({ bytes }, at) => (
        <Thumbnail key={at} bytes={bytes} onPress={() => open(at)} />
      ))}
      {images.length > MOST_PICTURES ? <text fg={theme.muted}>{`+${images.length - MOST_PICTURES}`}</text> : null}
    </box>
  );
}

function Interface({ source }: Readonly<{ source: string }>): ReactNode {
  const parsed = useMemo(() => parseUi(source), [source]);
  if (!parsed.result) return <Message text="This interface could not be shown: press m for its source." tone="warning" />;
  const { lines } = drawUi(parsed.result, { vars: parsed.result.stateDeclarations, values: {}, picked: {} });
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={1}>
      {lines.slice(0, PREVIEW_LINES).map((line) => (
        <Line key={line.key} line={line} selected={false} />
      ))}
      <Message text={lines.length > PREVIEW_LINES ? 'There is more: press m to open it.' : 'Press m to answer it.'} />
    </box>
  );
}

/** Nothing of one that failed: the block says why. */
function Shown({ ui }: Readonly<{ ui: GenUiRef }>): ReactNode {
  if (ui.error !== null) return null;
  return ui.running ? <Message text="Preparing the interface…" /> : <Interface source={ui.source} />;
}

export interface BodyProps {
  readonly block: Block;
  readonly selected: boolean;
  readonly select: (block: Block) => void;
  readonly menu: (block: Block) => void;
  readonly picture: (images: readonly ChatImage[], at: number) => void;
}

export function Body({ block, selected, select, menu, picture }: BodyProps): ReactNode {
  const theme = useTheme();
  const { images } = block;
  const press = (event: MouseEvent): void => {
    if (!block.items) return;
    select(block);
    if (event.button === RIGHT_BUTTON) menu(block);
  };
  return (
    <box id={blockId(block.key)} flexDirection="column" flexShrink={0} paddingLeft={selected ? 0 : 1} paddingBottom={1} border={selected ? ['left'] : false} borderColor={theme.accent} onMouseDown={press}>
      <Words block={block} />
      {block.ui ? <Shown ui={block.ui} /> : null}
      {images ? <Pictures images={images} open={(at) => picture(images, at)} /> : null}
    </box>
  );
}
