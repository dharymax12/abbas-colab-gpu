import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import {
  checkColabScope,
  checkDriveScope,
  createGoogleAuthUrl,
  exchangeCodeForTokens,
  getValidAccessToken,
  revokeGoogleTokens,
} from '../auth/oauth';
import { getSession } from '../auth/session';
import { DriveClient } from '../drive/client';
import { config } from '../config';

export const authRouter = Router();

// Middleware to ensure or initialize session cookie
export function ensureSession(req: Request, res: Response, next: () => void) {
  let sessionId = req.cookies?.sid;
  if (!sessionId) {
    sessionId = uuidv4();
    const isProd = config.nodeEnv === 'production';
    res.cookie('sid', sessionId, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }
  (req as any).sessionId = sessionId;
  next();
}

/**
 * POST /api/auth/google/start
 * Generates OAuth URL with PKCE and CSRF state
 */
authRouter.post('/google/start', ensureSession, (req: Request, res: Response) => {
  try {
    const sessionId = (req as any).sessionId;
    const { url, state } = createGoogleAuthUrl(sessionId);
    res.json({ url, state });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/auth/google/callback
 * Handles OAuth 2.0 code exchange with PKCE verification
 */
authRouter.get('/google/callback', ensureSession, async (req: Request, res: Response) => {
  const sessionId = (req as any).sessionId;
  const { code, state, error, error_description } = req.query;

  if (error) {
    const redirectUrl = new URL(config.webOrigin);
    redirectUrl.searchParams.set('auth_error', String(error));
    redirectUrl.searchParams.set('error_description', String(error_description || 'OAuth access denied'));
    return res.redirect(redirectUrl.toString());
  }

  if (!code || !state) {
    const redirectUrl = new URL(config.webOrigin);
    redirectUrl.searchParams.set('auth_error', 'missing_params');
    return res.redirect(redirectUrl.toString());
  }

  try {
    const session = await exchangeCodeForTokens(sessionId, String(code), String(state));

    // Automatically create/verify the dedicated `abbas-colab-gpu` folder in Google Drive
    if (checkDriveScope(session.scope)) {
      try {
        const token = await getValidAccessToken(sessionId);
        await new DriveClient(token).ensureAppFolder();
      } catch (driveErr: any) {
        console.warn('[Auth] Could not auto-init Drive folder abbas-colab-gpu:', driveErr.message);
      }
    }

    const redirectUrl = new URL(config.webOrigin);
    redirectUrl.searchParams.set('auth_success', 'true');
    return res.redirect(redirectUrl.toString());
  } catch (err: any) {
    const redirectUrl = new URL(config.webOrigin);
    redirectUrl.searchParams.set('auth_error', 'exchange_failed');
    redirectUrl.searchParams.set('error_description', err.message);
    return res.redirect(redirectUrl.toString());
  }
});

/**
 * GET /api/auth/status
 * Returns current authenticated user and Colab scope status
 */
authRouter.get('/status', ensureSession, (req: Request, res: Response) => {
  const sessionId = (req as any).sessionId;
  const session = getSession(sessionId);

  if (!session || !session.encryptedAccessToken) {
    return res.json({
      authenticated: false,
      hasColabScope: false,
      hasDriveScope: false,
    });
  }

  const expiresInSeconds = session.accessTokenExpiresAt
    ? Math.max(0, Math.round((session.accessTokenExpiresAt - Date.now()) / 1000))
    : 0;

  return res.json({
    authenticated: true,
    user: session.user,
    hasColabScope: checkColabScope(session.scope),
    hasDriveScope: checkDriveScope(session.scope),
    expiresInSeconds,
  });
});

/**
 * POST /api/auth/logout
 * Revokes Google tokens and terminates local session
 */
authRouter.post('/logout', ensureSession, async (req: Request, res: Response) => {
  const sessionId = (req as any).sessionId;
  await revokeGoogleTokens(sessionId);
  res.clearCookie('sid');
  res.json({ success: true, message: 'Logged out successfully' });
});
