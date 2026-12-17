// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
'use client';

import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore, type FormEvent } from 'react';

interface LoginFormProps {
  credentialsEnabled: boolean;
  entraEnabled: boolean;
  returnTo: string;
}

// Production uses the same-origin /api/v1 facade configured in next.config.ts.
// Local development keeps NEXT_PUBLIC_API_ORIGIN=http://localhost:4000 so the
// web and API processes can still run independently.
const apiOrigin = process.env['NEXT_PUBLIC_API_ORIGIN'] ?? '';
const subscribeToHydration = () => () => undefined;

export function LoginForm({ credentialsEnabled, entraEnabled, returnTo }: LoginFormProps) {
  const router = useRouter();
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submitCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    const form = new FormData(event.currentTarget);

    try {
      const response = await fetch(`${apiOrigin}/api/v1/auth/credentials/login`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          email: form.get('email'),
          password: form.get('password'),
        }),
      });

      if (!response.ok) {
        setError(
          response.status === 401
            ? 'The email or password was not accepted.'
            : 'Credentials login is unavailable.',
        );
        return;
      }

      router.replace(returnTo);
      router.refresh();
    } catch {
      setError('ForgeOps could not reach the authentication service.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-6">
      {credentialsEnabled ? (
        <form className="grid gap-5" method="post" onSubmit={submitCredentials}>
          <div className="grid gap-2">
            <label
              className="font-mono text-[0.68rem] uppercase tracking-[0.16em] text-muted"
              htmlFor="email"
            >
              Email
            </label>
            <input
              autoComplete="username"
              className="min-h-11 rounded-sm border border-line bg-background px-3 text-foreground outline-none transition focus:border-accent"
              id="email"
              name="email"
              required
              type="email"
            />
          </div>

          <div className="grid gap-2">
            <label
              className="font-mono text-[0.68rem] uppercase tracking-[0.16em] text-muted"
              htmlFor="password"
            >
              Password
            </label>
            <input
              autoComplete="current-password"
              className="min-h-11 rounded-sm border border-line bg-background px-3 text-foreground outline-none transition focus:border-accent"
              id="password"
              minLength={12}
              name="password"
              required
              type="password"
            />
          </div>

          <button
            className="min-h-11 rounded-sm bg-accent px-4 font-semibold text-[#08100e] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!hydrated || pending}
            type="submit"
          >
            {pending ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      ) : (
        <p className="m-0 text-sm leading-6 text-muted">
          Email and password sign-in is unavailable.
        </p>
      )}

      {entraEnabled ? (
        <a
          className="grid min-h-11 place-items-center rounded-sm border border-line bg-surface-raised px-4 text-sm font-semibold hover:border-accent"
          href={`${apiOrigin}/api/v1/auth/entra/start?returnTo=${encodeURIComponent(returnTo)}`}
        >
          Continue with Microsoft Entra ID
        </a>
      ) : (
        <p className="m-0 border-t border-line pt-5 text-sm leading-6 text-muted">
          Microsoft sign-in is unavailable.
        </p>
      )}

      <p aria-live="polite" className="m-0 min-h-6 text-sm text-warning">
        {error}
      </p>
    </div>
  );
}
