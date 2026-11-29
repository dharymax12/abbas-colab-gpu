import { UserProfile } from '@abbas-colab-gpu/shared';

export interface UserSessionData {
  sessionId: string;
  user?: UserProfile;
  encryptedAccessToken?: string;
  encryptedRefreshToken?: string;
  accessTokenExpiresAt?: number;
  scope?: string;
  oauthState?: string;
  codeVerifier?: string;
  lastActiveRuntimeId?: string;
  lastActiveRuntimeName?: string;
  idempotencyKeys?: Set<string>;
}

// In-memory session store (safe for local single-developer POC)
const sessions = new Map<string, UserSessionData>();

export function getSession(sessionId: string): UserSessionData | undefined {
  return sessions.get(sessionId);
}

export function saveSession(session: UserSessionData): void {
  sessions.set(session.sessionId, session);
}

export function destroySession(sessionId: string): void {
  sessions.delete(sessionId);
}
