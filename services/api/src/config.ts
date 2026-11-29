import dotenv from 'dotenv';
import path from 'path';

// Load .env from root or current dir
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

export const config = {
  port: parseInt(process.env.PORT || '4000', 10),
  webOrigin: process.env.WEB_ORIGIN || 'http://localhost:5173',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  googleRedirectUri: process.env.GOOGLE_REDIRECT_URI || 'http://localhost:4000/api/auth/google/callback',
  sessionSecret: process.env.SESSION_SECRET || 'dev_session_secret_change_in_production_32chars',
  encryptionKey: process.env.ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  nodeEnv: process.env.NODE_ENV || 'development',
  // HTTP/HTTPS Proxy — set HTTPS_PROXY or HTTP_PROXY in .env if your network
  // requires a proxy to reach Google APIs (common when a VPN/proxy is used in
  // the browser but Node.js doesn't pick up system proxy settings automatically).
  httpsProxy: process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || '',
};
