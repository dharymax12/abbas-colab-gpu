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
].filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.use(express.json({ limit: '60mb' }));
app.use(cookieParser(config.sessionSecret));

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
