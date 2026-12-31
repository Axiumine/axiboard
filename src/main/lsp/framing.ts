// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/framing.js — the Language Server Protocol's framing on stdio: each
// message is "Content-Length: <bytes>\r\n\r\n" followed by that many bytes of
// UTF-8 JSON (other headers, such as Content-Type, are allowed and ignored).

const HEADER_END = Buffer.from('\r\n\r\n');
export const MAX_MESSAGE = 64 * 1024 * 1024;

/**
 * Reads a server's output: push() takes each chunk as it comes and returns
 * the whole messages it completes, as JSON strings. A header without a
 * Content-Length, or a message larger than MAX_MESSAGE, throws: the stream
 * cannot be trusted after that.
 */
export class MessageReader {
  buffer: Buffer = Buffer.alloc(0);
  expected = -1; // the body length once the header is read

  push(chunk: Buffer): string[] {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : Buffer.from(chunk);
    const messages: string[] = [];
    for (;;) {
      if (this.expected < 0 && !this.takeHeader()) break;
      if (this.buffer.length < this.expected) break;
      messages.push(this.buffer.subarray(0, this.expected).toString('utf8'));
      this.buffer = this.buffer.subarray(this.expected);
      this.expected = -1;
    }
    return messages;
  }

  /** Takes the next header off the output, when it is all there; false until then. */
  private takeHeader(): boolean {
    const end = this.buffer.indexOf(HEADER_END);
    if (end < 0) {
      if (this.buffer.length > 8192) throw new Error('Language server output without a message header');
      return false;
    }
    const header = this.buffer.subarray(0, end).toString('ascii');
    const match = /(?:^|\r\n)Content-Length:\s*(\d+)/i.exec(header);
    if (!match) throw new Error(`Language server message without a Content-Length: ${header.slice(0, 80)}`);
    this.expected = Number(match[1]);
    if (this.expected > MAX_MESSAGE) throw new Error(`Language server message too large (${this.expected} bytes)`);
    this.buffer = this.buffer.subarray(end + HEADER_END.length);
    return true;
  }
}

/** A message (a JSON string or an object) as the bytes to write to a server. */
export function encodeMessage(message: unknown): Buffer {
  const body = Buffer.from(typeof message === 'string' ? message : JSON.stringify(message), 'utf8');
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii'), body]);
}
