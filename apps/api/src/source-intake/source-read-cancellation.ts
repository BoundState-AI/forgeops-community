// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
export function abortableRead<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation;
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener('abort', abort);
      reject(signal.reason);
    };
    signal.addEventListener('abort', abort, { once: true });
    operation.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      },
    );
    if (signal.aborted) abort();
  });
}

export function abortableSourceBytes(
  stream: AsyncIterable<Uint8Array>,
  signal?: AbortSignal,
): AsyncIterable<Uint8Array> {
  if (!signal) return stream;
  let iterator: AsyncIterator<Uint8Array> | undefined;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', close);
    const destroy = (stream as { destroy?: unknown }).destroy;
    try {
      if (typeof destroy === 'function') destroy.call(stream);
    } catch {
      /* Provider cleanup cannot replace the cancellation result. */
    }
    try {
      void Promise.resolve(iterator?.return?.()).catch(() => undefined);
    } catch {
      /* Cancellation must not wait on a broken provider cleanup. */
    }
  };
  signal.addEventListener('abort', close, { once: true });
  if (signal.aborted) {
    close();
    signal.throwIfAborted();
  }
  return {
    async *[Symbol.asyncIterator]() {
      iterator = stream[Symbol.asyncIterator]();
      try {
        while (true) {
          signal.throwIfAborted();
          const next = await abortableRead(iterator.next(), signal);
          signal.throwIfAborted();
          if (next.done) return;
          yield next.value;
        }
      } finally {
        close();
      }
    },
  };
}
