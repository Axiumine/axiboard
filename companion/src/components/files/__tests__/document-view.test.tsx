// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type Ref } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { textsOf } from '@/activity/testing/press';
import { DocumentView } from '../DocumentView';

const mockRan: string[] = [];
type Heard = { onMessage: (event: { nativeEvent: { data: string } }) => void; onShouldStartLoadWithRequest: (request: { url: string }) => boolean };
let mockPage: Heard;
jest.mock('@/documents/pdf-html.generated', () => ({ PDF_HTML: 'pdf' }), { virtual: true });
jest.mock('@/documents/pptx-html.generated', () => ({ PPTX_HTML: 'pptx' }), { virtual: true });
jest.mock('react-native-webview', () => ({
  WebView: (props: Heard & { ref: Ref<unknown> }) => {
    mockPage = props;
    jest.requireActual<typeof import('react')>('react').useImperativeHandle(props.ref, () => ({ injectJavaScript: (script: string) => mockRan.push(script) }));
    return null;
  },
}));

const says = (data: object) => act(async () => mockPage.onMessage({ nativeEvent: { data: JSON.stringify(data) } }));

describe('a PDF or a presentation', () => {
  it('is handed to its page when the page is ready, and the page goes nowhere else', async () => {
    const renderer = createRoot();
    await act(async () => renderer.render(<DocumentView kind="pdf" base64="QUJD" name="report.pdf" />));
    await says({ type: 'ready' });
    expect(mockRan).toEqual(['window.ax.add("QUJD");true;', 'window.ax.open();true;']);
    await says({ type: 'shown', pages: 2 });
    expect(textsOf(renderer)).toEqual(['2 pages']);
    expect([mockPage.onShouldStartLoadWithRequest({ url: 'about:blank' }), mockPage.onShouldStartLoadWithRequest({ url: 'https://example.org' })]).toEqual([true, false]);
  });
});
