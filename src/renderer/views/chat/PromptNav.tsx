// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the conversation: Previous prompt, Next prompt and the Prompts list.
// Off in Settings, Features: no button, list or shortcut.
import { useMemo, useState } from 'react';
import type { ChatItem } from '../../../../shared/src/chat/transcript';
import { useFeatureSwitch } from '../../state/useFeatureSwitch';
import { PromptList } from './PromptList';
import { promptsOf } from '../../../../shared/src/chat/prompts';
import { usePromptNav } from './usePromptNav';
import type { PromptNavProps } from './usePromptNav';

type Props = PromptNavProps & { items: ChatItem[] };

function Bar(props: Props) {
  const { items, earlier, loadingEarlier, onLoadEarlier } = props;
  const prompts = useMemo(() => promptsOf(items), [items]);
  const { step, goTo } = usePromptNav(prompts, props);
  const [list, setList] = useState<HTMLElement | null>(null);
  if (!prompts.length && !earlier) return null;
  return (
    <div className="chat-prompt-bar">
      <button type="button" className="chat-btn" onClick={() => step(-1)}>
        ↑ Previous prompt
      </button>
      <button type="button" className="chat-btn" onClick={() => step(1)}>
        ↓ Next prompt
      </button>
      <button type="button" className="chat-btn" aria-haspopup="dialog" aria-expanded={!!list} onClick={(event) => setList(list ? null : event.currentTarget)}>
        Prompts
      </button>
      {list ? <PromptList anchor={list} prompts={prompts} earlier={earlier} loadingEarlier={loadingEarlier} onLoadEarlier={onLoadEarlier} onPick={goTo} onClose={() => setList(null)} /> : null}
    </div>
  );
}

export function PromptNav(props: Props) {
  return useFeatureSwitch('promptNavigation') ? <Bar {...props} /> : null;
}
