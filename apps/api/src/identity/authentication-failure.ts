// Copyright 2026 BoundState Inc. | SPDX-License-Identifier: Apache-2.0
/**
 * Why an authentication attempt was rejected (D-0020).
 *
 * This vocabulary exists for the audit trail, never for the caller: every
 * reason below is reported to the client as the same `Invalid credentials.`,
 * because telling an attacker *which* part of the guess was wrong is how
 * account enumeration works. What the trail records and what the response
 * discloses are deliberately different things.
 */
export type AuthenticationFailureReason =
  /** No identity matched the supplied email in this organization. */
  | 'UNKNOWN_IDENTITY'
  /** The identity exists; the password did not match. */
  | 'BAD_PASSWORD'
  /** Credentials were correct but the identity is flagged for reset. */
  | 'REQUIRES_RESET'
  /** An external identity authenticated but is not provisioned here. */
  | 'IDENTITY_NOT_PROVISIONED'
  /**
   * The external provider exchange itself was rejected — an expired or
   * replayed state challenge, a bad nonce, a failed token exchange, or claims
   * that did not validate. These are the hostile Entra attempts, so they are
   * recorded even though no identity was ever resolved.
   */
  | 'EXTERNAL_CHALLENGE_REJECTED';

export interface AuthenticationFailureContext {
  reason: AuthenticationFailureReason;
  /**
   * The identity the attempt was aimed at, when it resolved — the *target*,
   * never the actor. A failed authentication establishes no actor by
   * definition, which is why no person field exists on this type: recording
   * the targeted person as the actor would attribute the attempt to its
   * victim and corrupt actor-based incident queries.
   */
  identityId: string | null;
  /**
   * The attempted email, recorded **only** when it matched a known identity.
   * An unmatched string is never carried: a password typed into the email
   * field would otherwise land in an append-only table that by design cannot
   * be corrected.
   */
  email: string | null;
}

/**
 * Thrown by an authentication provider so the identity service can record the
 * attempt before converting it to the uniform HTTP rejection. Providers report
 * outcomes; they do not write to the audit trail themselves.
 */
export class AuthenticationFailure extends Error {
  readonly context: AuthenticationFailureContext;

  constructor(context: AuthenticationFailureContext) {
    super(`authentication-failed:${context.reason}`);
    this.name = 'AuthenticationFailure';
    this.context = context;
  }
}
