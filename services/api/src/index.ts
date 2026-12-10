import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config';
import { healthRouter } from './routes/health';
import { authRouter } from './routes/auth';
import { colabRouter } from './routes/colab';
import { driveRouter } from './routes/drive';
import { voiceRouter } from './voice/router';

const app = express();
app.set('trust proxy', 1);

// Security & Parsing Middlewares
const allowedOrigins = [
  config.webOrigin,
  'http://localhost:5173',
  'https://abbascolab-gpu.web.app',
  'https://abbascolab-gpu.firebaseapp.com',
  'https://yaamoeen.site',
  'https://www.yaamoeen.site',
].filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.use(express.json({ limit: '60mb' }));
app.use(cookieParser(config.sessionSecret));

// Google Search Console verification file & root landing page
app.get('/googleffe8c96ec4bd1a30.html', (_req, res) => {
  res.type('text/html; charset=utf-8').send('google-site-verification: googleffe8c96ec4bd1a30.html');
});

app.get('/', (_req, res) => {
  res.type('text/html; charset=utf-8').send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Abbas Colab GPU API</title></head>
<body style="font-family:sans-serif;background:#020617;color:#e2e8f0;padding:2rem;">
  <h1>Abbas Colab GPU API</h1>
  <p>Backend API service for <a href="https://abbascolab-gpu.web.app/" style="color:#60a5fa;">Abbas Colab GPU</a>.</p>
  <p>
    <a href="https://abbascolab-gpu.web.app/privacy.html" style="color:#60a5fa;">Privacy Policy</a> ·
    <a href="https://abbascolab-gpu.web.app/terms.html" style="color:#60a5fa;">Terms of Service</a>
  </p>
</body>
</html>`);
});

// Mount API routes
app.use('/api', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/colab', colabRouter);
app.use('/api/drive', driveRouter);
app.use('/api/voice', voiceRouter);

// Global Error Handler
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[API Error]:', err);
  res.status(err.status || 500).json({
    error: err.name || 'InternalServerError',
    message: err.message || 'An unexpected error occurred',
  });
});

if (process.env.NODE_ENV !== 'test') {
  app.listen(config.port, () => {
    console.log(`[Abbas Colab GPU API] running on http://localhost:${config.port}`);
    console.log(`[Google Redirect URI]: ${config.googleRedirectUri}`);
  });
}

export default app;
