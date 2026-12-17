// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { abortableRead, abortableSourceBytes } from './source-read-cancellation';

describe('immutable source read cancellation', () => {
  it('rejects a hanging operation and ignores its late resolution', async () => {
    const controller = new AbortController();
    let finish: (value: string) => void = () => undefined;
    const result = abortableRead(
      new Promise<string>((resolve) => {
        finish = resolve;
      }),
      controller.signal,
    );
    const rejected = expect(result).rejects.toThrow('synthetic deadline');
    controller.abort(new Error('synthetic deadline'));
    await rejected;
    finish('late bytes');
  });
  it('destroys a pending provider body and closes its iterator on abort', async () => {
    const controller = new AbortController();
    const body = new Readable({
      read() {
        /* Deliberately pending synthetic transport. */
      },
    });
    const destroy = vi.spyOn(body, 'destroy');
    const iterator = abortableSourceBytes(body, controller.signal)[Symbol.asyncIterator]();
    const next = iterator.next();
    const rejected = expect(next).rejects.toThrow('synthetic deadline');
    controller.abort(new Error('synthetic deadline'));
    await rejected;
    expect(destroy).toHaveBeenCalled();
    expect(body.destroyed).toBe(true);
  });
  it('preserves default callers and removes cancellation listeners after successful exhaustion', async () => {
    const body = Readable.from([Buffer.from('synthetic')]);
    expect(abortableSourceBytes(body)).toBe(body);
    const controller = new AbortController();
    const output: Uint8Array[] = [];
    for await (const bytes of abortableSourceBytes(body, controller.signal)) output.push(bytes);
    expect(Buffer.concat(output).toString()).toBe('synthetic');
    controller.abort();
    await expect(abortableRead(Promise.resolve('unchanged'))).resolves.toBe('unchanged');
  });
});
