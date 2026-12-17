// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { Issuer } from 'openid-client';
import { describe, expect, it, vi } from 'vitest';

import type { IdentityConfiguration } from '../identity.config';
import type { CreateOidcChallengeInput, IdentityStore } from '../identity.store';
import type { StoredOidcChallenge } from '../identity.types';
import { EntraOidcAuthProvider } from './entra-oidc-auth.provider';
import type { OidcClientFactory } from './oidc-client.factory';

const organizationId = '0190f000-0000-7000-8000-000000000001';

function encodeJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function signedIdToken(privateKey: KeyObject, issuer: string, nonce: string): string {
  const issuedAt = Math.floor(Date.now() / 1000);
  const unsigned = [
    encodeJson({
      alg: 'RS256',
      kid: 'synthetic-key',
      typ: 'JWT',
    }),
    encodeJson({
      iss: issuer,
      aud: 'synthetic-client',
      sub: 'synthetic-subject',
      iat: issuedAt,
      exp: issuedAt + 300,
      nonce,
      tid: 'synthetic-tenant',
      oid: 'synthetic-object-id',
      preferred_username: 'Alex.Admin@Synthetic.Invalid',
      name: 'Alex Admin',
    }),
  ].join('.');
  const signature = sign('RSA-SHA256', Buffer.from(unsigned, 'ascii'), privateKey);

  return `${unsigned}.${signature.toString('base64url')}`;
}

async function requestBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(response: ServerResponse, body: unknown): void {
  response.writeHead(200, {
    'content-type': 'application/json',
  });
  response.end(JSON.stringify(body));
}

describe('M0.2: OIDC login round-trips against a signed simulated issuer', () => {
  it('validates signature, issuer, audience, nonce, state, and PKCE', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    const publicJwk = {
      ...publicKey.export({
        format: 'jwk',
      }),
      alg: 'RS256',
      kid: 'synthetic-key',
      use: 'sig',
    };
    let storedChallenge: CreateOidcChallengeInput | undefined;
    let consumedChallenge: StoredOidcChallenge | undefined;
    let tokenRequest: URLSearchParams | undefined;
    let issuerUrl = '';
    const server = createServer((request, response) => {
      void (async () => {
        if (request.url === '/jwks') {
          sendJson(response, {
            keys: [publicJwk],
          });
          return;
        }

        if (request.url === '/token' && request.method === 'POST') {
          tokenRequest = new URLSearchParams(await requestBody(request));

          if (!consumedChallenge) {
            response.writeHead(400);
            response.end();
            return;
          }

          sendJson(response, {
            access_token: 'synthetic-access-token',
            expires_in: 300,
            id_token: signedIdToken(privateKey, issuerUrl, consumedChallenge.nonce),
            token_type: 'Bearer',
          });
          return;
        }

        response.writeHead(404);
        response.end();
      })().catch(() => {
        response.writeHead(500);
        response.end();
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });

    try {
      const address = server.address() as AddressInfo;
      issuerUrl = `http://127.0.0.1:${address.port}`;
      const configuration: IdentityConfiguration = {
        organizationId,
        sessionTtlSeconds: 3600,
        credentialsEnabled: false,
        secureCookies: false,
        webOrigin: 'http://localhost:3000',
        entra: {
          enabled: true,
          tenantId: 'synthetic-tenant',
          clientId: 'synthetic-client',
          clientSecret: 'synthetic-secret',
          redirectUri: 'http://localhost:4000/api/v1/auth/entra/callback',
        },
      };
      const store = {
        createOidcChallenge: vi.fn(async (input: CreateOidcChallengeInput) => {
          storedChallenge = input;
        }),
        consumeOidcChallenge: vi.fn(async () => {
          if (!storedChallenge) {
            return null;
          }

          consumedChallenge = {
            id: storedChallenge.id,
            organizationId: storedChallenge.organizationId,
            nonce: storedChallenge.nonce,
            codeVerifier: storedChallenge.codeVerifier,
            returnTo: storedChallenge.returnTo,
            expiresAt: storedChallenge.expiresAt,
          };
          storedChallenge = undefined;
          return consumedChallenge;
        }),
      } as unknown as IdentityStore;
      const issuer = new Issuer({
        issuer: issuerUrl,
        authorization_endpoint: `${issuerUrl}/authorize`,
        token_endpoint: `${issuerUrl}/token`,
        jwks_uri: `${issuerUrl}/jwks`,
      });
      const client = new issuer.Client({
        client_id: configuration.entra.clientId,
        client_secret: configuration.entra.clientSecret,
        redirect_uris: [configuration.entra.redirectUri],
        response_types: ['code'],
        token_endpoint_auth_method: 'client_secret_post',
        id_token_signed_response_alg: 'RS256',
      });
      const factory: OidcClientFactory = {
        client: vi.fn().mockResolvedValue(client),
      };
      const provider = new EntraOidcAuthProvider(store, configuration, factory);

      const start = await provider.begin('/directory');
      const authorizationUrl = new URL(start.authorizationUrl);
      const state = authorizationUrl.searchParams.get('state');

      expect(state).toBeTruthy();
      await expect(
        provider.complete({
          code: 'synthetic-code',
          state: String(state),
        }),
      ).resolves.toEqual({
        claims: {
          provider: 'ENTRA_OIDC',
          subject: 'synthetic-object-id',
          email: 'alex.admin@synthetic.invalid',
          displayName: 'Alex Admin',
          tenantId: 'synthetic-tenant',
        },
        returnTo: '/directory',
      });
      expect(tokenRequest?.get('code_verifier')).toBe(consumedChallenge?.codeVerifier);
      expect(tokenRequest?.get('client_id')).toBe('synthetic-client');
      expect(tokenRequest?.get('client_secret')).toBe('synthetic-secret');
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        });
      });
    }
  });
});
