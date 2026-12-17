// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { readBoundedSourceIntakeMetadata } from './source-intake-metadata';

describe('source-intake metadata proxy', () => {
  it('reads a small UTF-8 metadata body', async () => {
    const body = JSON.stringify({ fileName: 'synthetic.txt' });
    await expect(
      readBoundedSourceIntakeMetadata(
        new Request('http://forgeops.test/api/projects/project/source-intake', {
          method: 'POST',
          headers: { 'content-length': String(Buffer.byteLength(body)) },
          body,
        }),
      ),
    ).resolves.toBe(body);
  });

  it('rejects declared and streamed metadata over 16 KiB', async () => {
    const declared = await readBoundedSourceIntakeMetadata(
      new Request('http://forgeops.test/api/projects/project/source-intake', {
        method: 'POST',
        headers: { 'content-length': String(17 * 1024) },
        body: '{}',
      }),
    );
    expect(declared).toBeInstanceOf(Response);
    expect((declared as Response).status).toBe(413);

    const streamed = await readBoundedSourceIntakeMetadata(
      new Request('http://forgeops.test/api/projects/project/source-intake', {
        method: 'POST',
        body: 'a'.repeat(17 * 1024),
      }),
    );
    expect(streamed).toBeInstanceOf(Response);
    expect((streamed as Response).status).toBe(413);
  });
});
