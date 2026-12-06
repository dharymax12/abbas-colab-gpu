import { Router, Request, Response } from 'express';
import { getValidAccessToken, checkDriveScope } from '../auth/oauth';
import { getSession, saveSession } from '../auth/session';
import { ColabClient } from '../colab/client';
import { DriveClient } from '../drive/client';
import { JupyterExecutor } from '../colab/jupyter';
import { ensureSession } from '../routes/auth';
import {
  INSTALL_RVC_DEPS,
  LIST_MODELS_SCRIPT,
  buildUploadScript,
  buildPreprocessScript,
  buildTrainScript,
  buildInferScript,
} from './python-scripts';

export const voiceRouter = Router();

/** Helper: get active Jupyter executor for the session */
export async function getJupyterExecutor(req: Request): Promise<{ executor: JupyterExecutor; kernelId: string }> {
  const sessionId = (req as any).sessionId;
  const session = getSession(sessionId);
  const accessToken = await getValidAccessToken(sessionId);
  const client = new ColabClient(accessToken);

  const badStates = ['TERMINATING', 'FAILED', 'STOPPED'];
  let runtimeName = session?.lastActiveRuntimeName;
  let runtime = runtimeName ? await client.getRuntime(runtimeName).catch(() => null) : null;

  const hasConn = (r: any) => Boolean(r?.connectionInfo?.url && r?.connectionInfo?.token);
  const isBad = (r: any) => Boolean(r?.state && badStates.includes(r.state));

  // Fallback: if saved runtime is gone, terminated, or missing connectionInfo, find an active runtime
  if (!runtime || !hasConn(runtime) || isBad(runtime)) {
    const runtimes = await client.listRuntimes().catch(() => []);
    const active =
      runtimes.find((r) => r.state === 'RUNNING' && hasConn(r)) ||
      runtimes.find((r) => !isBad(r) && hasConn(r)) ||
      runtimes.find((r) => !isBad(r));
    if (active) {
      runtimeName = active.name;
      runtime = hasConn(active) ? active : await client.getRuntime(active.name);
      if (session) {
        session.lastActiveRuntimeName = runtime.name;
        saveSession(session);
      }
    }
  }

  if (!runtime) throw new Error('NO_ACTIVE_RUNTIME: يرجى تخصيص بيئة T4 أولاً.');
  if (isBad(runtime)) {
    throw new Error(`RUNTIME_NOT_READY: حالة البيئة (${runtime.state}) غير نشطة. يرجى تخصيص بيئة جديدة.`);
  }
  if (!hasConn(runtime)) {
    throw new Error(`RUNTIME_NOT_READY: بيانات الاتصال بالبيئة غير جاهزة بعد (${runtime.state || 'STARTING'}). انتظر قليلاً ثم أعد المحاولة.`);
  }

  const executor = new JupyterExecutor({
    url: runtime.connectionInfo!.url!,
    proxyToken: runtime.connectionInfo!.token!,
  });

  const kernelId = await executor.getOrCreateKernel();
  return { executor, kernelId };
}

/** Extract first JSON object from Python stdout */
function extractJson(stdout: string): any {
  const matches = stdout.match(/\{[\s\S]*?\}/g);
  if (!matches) return null;
  for (let i = matches.length - 1; i >= 0; i--) {
    try { return JSON.parse(matches[i]); } catch {}
  }
  return null;
}

/**
 * POST /api/voice/setup
 * Install RVC dependencies on the Colab runtime (run once per session)
 */
voiceRouter.post('/setup', ensureSession, async (req: Request, res: Response) => {
  try {
    const { executor, kernelId } = await getJupyterExecutor(req);
    const result = await executor.executeCode(kernelId, INSTALL_RVC_DEPS, undefined, 600000);
    const parsed = extractJson(result.stdout);
    res.json({
      success: result.status === 'ok' && parsed?.status === 'ready',
      message: parsed?.status === 'ready' ? 'تم تثبيت مكتبات RVC بنجاح' : 'فشل التثبيت',
      details: parsed,
      stdout: result.stdout,
      stderr: result.stderr,
      status: result.status,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'SETUP_FAILED', message: err.message });
  }
});

/**
 * POST /api/voice/upload
 * Upload an audio file (base64) to Colab runtime
 * Body: { filename, base64, purpose: 'train' | 'infer' }
 */
voiceRouter.post('/upload', ensureSession, async (req: Request, res: Response) => {
  try {
    const { filename, base64, purpose = 'train', saveToDrive = false, modelName, mimeType } = req.body;
    if (!filename || !base64) {
      return res.status(400).json({ error: 'MISSING_FIELDS', message: 'filename و base64 مطلوبان' });
    }
    if (!['train', 'infer'].includes(purpose)) {
      return res.status(400).json({ error: 'INVALID_PURPOSE', message: 'purpose يجب أن يكون train أو infer' });
    }
    if (base64.length > 50 * 1024 * 1024) { // 50 MB limit
      return res.status(413).json({ error: 'FILE_TOO_LARGE', message: 'الملف كبير جداً (الحد الأقصى 50 MB)' });
    }

    const { executor, kernelId } = await getJupyterExecutor(req);
    const script = buildUploadScript(filename, base64, purpose as 'train' | 'infer');
    const result = await executor.executeCode(kernelId, script, undefined, 300000);
    const parsed = extractJson(result.stdout);

    let driveSaved = false;
    let driveError: string | undefined;
    if (saveToDrive && modelName) {
      try {
        const sessionId = (req as any).sessionId;
        const session = getSession(sessionId);
        if (checkDriveScope(session?.scope)) {
          const token = await getValidAccessToken(sessionId);
          await new DriveClient(token).uploadFileToAppFolder(
            filename,
            base64,
            mimeType || 'audio/wav',
            String(modelName).trim()
          );
          driveSaved = true;
        }
      } catch (dErr: any) {
        driveError = dErr.message;
      }
    }

    res.json({
      success: result.status === 'ok',
      message: `تم رفع ${filename} بنجاح`,
      details: parsed,
      driveSaved,
      driveError,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'UPLOAD_FAILED', message: err.message });
  }
});

/**
 * POST /api/voice/preprocess
 * Preprocess uploaded training audio into slices
 * Body: { modelName, sampleRate? }
 */
voiceRouter.post('/preprocess', ensureSession, async (req: Request, res: Response) => {
  try {
    const { modelName, sampleRate = 40000 } = req.body;
    if (!modelName) return res.status(400).json({ error: 'MISSING_MODEL_NAME' });

    const { executor, kernelId } = await getJupyterExecutor(req);
    const script = buildPreprocessScript(modelName, sampleRate);
    const result = await executor.executeCode(kernelId, script, undefined, 300000);
    const parsed = extractJson(result.stdout);
    const ok = result.status === 'ok' && parsed?.status === 'preprocessed' && (parsed?.slices ?? 0) > 0;

    const detailErr = Array.isArray(parsed?.errors) && parsed.errors.length > 0
      ? parsed.errors.join(' | ')
      : parsed && (parsed.slices ?? 0) === 0
      ? `تم العثور على ${parsed.files_found ?? 0} ملف، لكن عدد الشرائح الناتجة 0`
      : undefined;

    res.json({
      success: ok,
      details: parsed,
      stdout: result.stdout,
      stderr: result.stderr || detailErr || (result.status === 'timeout' ? 'انتهت مهلة معالجة الصوت' : undefined),
    });
  } catch (err: any) {
    res.status(500).json({ error: 'PREPROCESS_FAILED', message: err.message });
  }
});

/**
 * POST /api/voice/train
 * Start RVC model training
 * Body: { modelName, epochs?, batchSize?, sampleRate? }
 */
voiceRouter.post('/train', ensureSession, async (req: Request, res: Response) => {
  try {
    const { modelName, epochs = 100, batchSize = 8, sampleRate = 40000 } = req.body;
    if (!modelName) return res.status(400).json({ error: 'MISSING_MODEL_NAME' });

    const { executor, kernelId } = await getJupyterExecutor(req);
    const script = buildTrainScript(modelName, epochs, batchSize, sampleRate);

    const logs: string[] = [];
    const result = await executor.executeCode(kernelId, script, (log) => {
      logs.push(log.text);
    }, 600000);

    // Parse all progress lines
    const progressLines = result.stdout
      .split('\n')
      .filter((l) => l.trim().startsWith('{'))
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter(Boolean);

    const lastStatus = progressLines[progressLines.length - 1];

    res.json({
      success: result.status === 'ok' && lastStatus?.status === 'training_complete',
      modelName,
      finalStatus: lastStatus,
      progress: progressLines,
      stdout: result.stdout,
      stderr: result.stderr,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'TRAIN_FAILED', message: err.message });
  }
});

/**
 * POST /api/voice/infer
 * Run voice conversion using a trained model
 * Body: { modelName, inputBase64, inputFilename, pitch? }
 */
voiceRouter.post('/infer', ensureSession, async (req: Request, res: Response) => {
  try {
    const { modelName, inputBase64, inputFilename = 'input.wav', pitch = 0 } = req.body;
    if (!modelName || !inputBase64) {
      return res.status(400).json({ error: 'MISSING_FIELDS', message: 'modelName و inputBase64 مطلوبان' });
    }

    const { executor, kernelId } = await getJupyterExecutor(req);

    // 1. Upload the input audio
    const uploadScript = buildUploadScript(inputFilename, inputBase64, 'infer');
    await executor.executeCode(kernelId, uploadScript);

    // 2. Run inference
    const inferScript = buildInferScript(
      modelName,
      `/content/rvc_input/${inputFilename}`,
      pitch,
      '/content/rvc_output/converted.wav'
    );
    const result = await executor.executeCode(kernelId, inferScript);
    const parsed = extractJson(result.stdout);

    if (!parsed || parsed.error) {
      return res.status(500).json({
        error: 'INFER_FAILED',
        message: parsed?.error || 'فشل تحويل الصوت',
        stdout: result.stdout,
      });
    }

    // Return audio as base64 — never expose proxy token
    res.json({
      success: true,
      modelName,
      audioBase64: parsed.audio_base64,
      sampleRate: parsed.sample_rate,
      fileSizeKb: parsed.file_size_kb,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'INFER_FAILED', message: err.message });
  }
});

/**
 * GET /api/voice/models
 * List trained models available on the Colab runtime
 */
voiceRouter.get('/models', ensureSession, async (req: Request, res: Response) => {
  try {
    const { executor, kernelId } = await getJupyterExecutor(req);
    const result = await executor.executeCode(kernelId, LIST_MODELS_SCRIPT);
    const parsed = extractJson(result.stdout);
    res.json({ success: true, models: parsed?.models || [] });
  } catch (err: any) {
    res.status(500).json({ error: 'MODELS_FETCH_FAILED', message: err.message });
  }
});
