import axios from 'axios';
import { COLAB_SCOPES, REQUIRED_COLAB_SCOPE, REQUIRED_DRIVE_SCOPE } from '@abbas-colab-gpu/shared';
import { config } from '../config';
import { getAxiosProxyConfig } from '../utils/proxy-agent';
import {
  decryptToken,
  encryptToken,
  generateCodeChallenge,
  generateCodeVerifier,
  generateOAuthState,
} from './crypto';
import { getSession, saveSession, UserSessionData } from './session';

export function createGoogleAuthUrl(sessionId: string): { url: string; state: string } {
  if (!config.googleClientId) {
    throw new Error('GOOGLE_CLIENT_ID is not configured');
  }

  const state = generateOAuthState();
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = generateCodeChallenge(codeVerifier);

  const existing = getSession(sessionId) || { sessionId };
  existing.oauthState = state;
  existing.codeVerifier = codeVerifier;
  saveSession(existing);

  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: config.googleRedirectUri,
    response_type: 'code',
    scope: COLAB_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    include_granted_scopes: 'true',
  });

  return {
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    state,
  };
}

export async function exchangeCodeForTokens(
  sessionId: string,
  code: string,
  receivedState: string
): Promise<UserSessionData> {
  const session = getSession(sessionId);
  if (!session || !session.oauthState || session.oauthState !== receivedState) {
    throw new Error('INVALID_OAUTH_STATE: CSRF validation failed');
  }

  const codeVerifier = session.codeVerifier;
  if (!codeVerifier) {
    throw new Error('MISSING_CODE_VERIFIER: PKCE verification failed');
  }

  const tokenEndpoint = 'https://oauth2.googleapis.com/token';
  const response = await axios.post(
    tokenEndpoint,
    new URLSearchParams({
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      code,
      code_verifier: codeVerifier,
      grant_type: 'authorization_code',
      redirect_uri: config.googleRedirectUri,
    }).toString(),
    {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      ...getAxiosProxyConfig(),
    }
  );

  const { access_token, refresh_token, expires_in, scope, id_token } = response.data;

  let userProfile = session.user;
  try {
    const userInfoRes = await axios.get('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${access_token}` },
      ...getAxiosProxyConfig(),
    });
    userProfile = {
      sub: userInfoRes.data.sub,
      email: userInfoRes.data.email,
      name: userInfoRes.data.name,
      picture: userInfoRes.data.picture,
    };
  } catch (err) {
    console.warn('Could not fetch user profile details:', err);
  }

  session.encryptedAccessToken = encryptToken(access_token);
  if (refresh_token) {
    session.encryptedRefreshToken = encryptToken(refresh_token);
  }
  session.accessTokenExpiresAt = Date.now() + expires_in * 1000;
  session.scope = scope;
  session.user = userProfile;
  session.oauthState = undefined;
  session.codeVerifier = undefined;

  saveSession(session);
  return session;
}

export async function getValidAccessToken(sessionId: string): Promise<string> {
  const session = getSession(sessionId);
  if (!session || !session.encryptedAccessToken) {
    throw new Error('UNAUTHORIZED: No Google account connected');
  }

  const now = Date.now();
  // Refresh 60 seconds before expiration
  const isExpiringSoon = session.accessTokenExpiresAt && session.accessTokenExpiresAt - now < 60000;

  if (!isExpiringSoon) {
    return decryptToken(session.encryptedAccessToken);
  }

  // Needs refresh
  if (!session.encryptedRefreshToken) {
    throw new Error('REFRESH_TOKEN_MISSING: Please re-authenticate with Google');
  }

  const refreshToken = decryptToken(session.encryptedRefreshToken);
  try {
    const response = await axios.post(
      'https://oauth2.googleapis.com/token',
      new URLSearchParams({
        client_id: config.googleClientId,
        client_secret: config.googleClientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }).toString(),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        ...getAxiosProxyConfig(),
      }
    );

    const { access_token, expires_in, scope } = response.data;
    session.encryptedAccessToken = encryptToken(access_token);
    session.accessTokenExpiresAt = Date.now() + expires_in * 1000;
    if (scope) session.scope = scope;
    saveSession(session);

    return access_token;
  } catch (error: any) {
    const errMsg = error.response?.data?.error_description || error.message;
    throw new Error(`TOKEN_REFRESH_FAILED: ${errMsg}`);
  }
}

export async function revokeGoogleTokens(sessionId: string): Promise<void> {
  const session = getSession(sessionId);
  if (!session) return;

  try {
    if (session.encryptedAccessToken) {
      const accessToken = decryptToken(session.encryptedAccessToken);
      await axios.post(`https://oauth2.googleapis.com/revoke?token=${accessToken}`, null, { ...getAxiosProxyConfig() });
    } else if (session.encryptedRefreshToken) {
      const refreshToken = decryptToken(session.encryptedRefreshToken);
      await axios.post(`https://oauth2.googleapis.com/revoke?token=${refreshToken}`, null, { ...getAxiosProxyConfig() });
    }
  } catch (e) {
    console.warn('Revoke token warning:', e);
  }

  session.encryptedAccessToken = undefined;
  session.encryptedRefreshToken = undefined;
  session.user = undefined;
  saveSession(session);
}

export function checkColabScope(scopeString?: string): boolean {
  if (!scopeString) return false;
  return scopeString.includes(REQUIRED_COLAB_SCOPE);
}

export function checkDriveScope(scopeString?: string): boolean {
  if (!scopeString) return false;
  return scopeString.includes(REQUIRED_DRIVE_SCOPE);
}
