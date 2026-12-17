# Third-party software

The workspace fetches dependencies with pnpm. Their licenses continue to apply.
The lockfile records package versions and integrity values. Use
`pnpm licenses list` after installation to inspect the dependency tree for your
platform. Review the licenses and notices in the installed packages when
distributing images or bundles. This repository distributes source code only.

Compose references PostgreSQL and an optional MinIO development service.
Those images are fetched separately. The storage profile is off by default.

## minimatch 3.1.5

The [compatibility patch](patches/minimatch@3.1.5.patch) changes how the package
imports the expansion function. The surrounding lines are from minimatch.

```text
The ISC License

Copyright (c) Isaac Z. Schlueter and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR
IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```
