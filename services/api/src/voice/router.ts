import { Router, Request, Response } from 'express';
import { getValidAccessToken, checkDriveScope } from '../auth/oauth';
import { getSession, saveSession } from '../auth/session';
import { ColabClient } from '../colab/client';
import { DriveClient } from '../drive/client';
import { JupyterExecutor } from '../colab/jupyter';
import { ensureSession } from '../routes/auth';
import {
  INSTALL_RVC_DEPS,
  INSTALL_ARABIC_ENGINE,
  INSTALL_FISH_SPEECH_ENGINE,
  buildFishSpeechScript,
  LIST_MODELS_SCRIPT,
  buildPreprocessScript,
  buildTrainScript,
  buildInferScript,
  buildTtsScript,
  buildWhisperScript,
  buildXttsScript,
  buildXttsPreflightScript,
} from './python-scripts';

export const voiceRouter = Router();

/** Helper: get active Jupyter executor for the session */
export async function getJupyterExecutor(req: Request): Promise<{ executor: JupyterExecutor; kernelId: string }> {
  const sessionId = (req as any).sessionId;
  const session = getSession(sessionId);
  const accessToken = await getValidAccessToken(sessionId);
  const client = new ColabClient(accessToken);

  const badStates = ['TERMINATING', 'FAILED', 'STOPPED'];
  const headerRuntime = typeof req.headers['x-colab-runtime-name'] === 'string' ? req.headers['x-colab-runtime-name'] : undefined;
  let runtimeName = headerRuntime || req.body?.runtimeName || session?.lastActiveRuntimeName;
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

/** Extract last valid JSON object from Python stdout (supports nested objects/arrays) */
function extractJson(stdout: string): any {
  const lines = stdout.trim().split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line.startsWith('{') && line.endsWith('}')) {
      try { return JSON.parse(line); } catch {}
    }
  }
  const firstBrace = stdout.indexOf('{');
  const lastBrace = stdout.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try { return JSON.parse(stdout.slice(firstBrace, lastBrace + 1)); } catch {}
  }
  return null;
}

/** Languages supported by XTTS-v2; anything else falls back to Arabic (app priority). */
const XTTS_SUPPORTED_LANGS = new Set([
  'en', 'es', 'fr', 'de', 'it', 'pt', 'pl', 'tr', 'ru', 'nl', 'cs', 'ar', 'zh', 'ja', 'ko', 'hi', 'hu',
]);

function toXttsLang(code: unknown): string {
  const c = String(code || 'ar').toLowerCase().split('-')[0].trim();
  return XTTS_SUPPORTED_LANGS.has(c) ? c : 'ar';
}

// ── Live job logs: conversion cells run for minutes; the frontend polls
// GET /voice/job-logs?jobId=&since= to show real progress instead of a
// frozen spinner. Buffer is in-memory and pruned after 15 minutes.
interface JobLogEntry { seq: number; type: string; text: string; ts: string }
const jobLogs = new Map<string, { entries: JobLogEntry[]; createdAt: number }>();

function pruneJobLogs() {
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [k, v] of jobLogs) {
    if (v.createdAt < cutoff) jobLogs.delete(k);
  }
}

function jobLogAppend(jobId: string | undefined, type: string, text: string) {
  if (!jobId) return;
  let job = jobLogs.get(jobId);
  if (!job) {
    job = { entries: [], createdAt: Date.now() };
    jobLogs.set(jobId, job);
  }
  const clean = String(text || '').trim();
  if (!clean) return;
  if (job.entries.length > 400) job.entries.splice(0, 100);
  const lastSeq = job.entries.length ? job.entries[job.entries.length - 1].seq : 0;
  job.entries.push({ seq: lastSeq + 1, type, text: clean.slice(0, 600), ts: new Date().toISOString() });
}

function makeJobLogger(jobId: string | undefined) {
  return (log: any) => {
    if (!jobId) return;
    if (log?.type === 'stdout' || log?.type === 'stderr' || log?.type === 'error') {
      jobLogAppend(jobId, log.type, log.text);
    }
  };
}

function registerJob(jobId: string | undefined, label: string) {
  if (!jobId) return;
  pruneJobLogs();
  // Sequential calls (upload -> preprocess -> train) share one jobId: keep
  // existing entries and append the new stage instead of resetting.
  if (!jobLogs.has(jobId)) {
    jobLogs.set(jobId, { entries: [], createdAt: Date.now() });
  }
  jobLogAppend(jobId, 'status', label);
}

/**
 * Automatically uploads `/content/rvc_models/<modelName>/<modelName>.pth` from Colab
 * directly into Google Drive `abbas-colab-gpu/trained_models/`.
 */
async function uploadModelFromColabToDrive(
  executor: JupyterExecutor,
  kernelId: string,
  sessionId: string,
  modelName: string
): Promise<{ saved: boolean; fileId?: string; folderPath: string; error?: string }> {
  const folderPath = 'abbas-colab-gpu/trained_models';
  const session = getSession(sessionId);
  if (!checkDriveScope(session?.scope)) {
    return { saved: false, folderPath, error: 'لم يتم منح صلاحية Google Drive' };
  }

  const accessToken = await getValidAccessToken(sessionId);
  const drive = new DriveClient(accessToken);
  const folder = await drive.ensureTrainedModelsFolder();
  const existing = await drive.findTrainedModelFile(modelName).catch(() => null);
  const existingFileId = existing?.id || '';

  const colabUploadScript = `
import os, json, uuid, urllib.request

model_path = "/content/rvc_models/${modelName}/${modelName}.pth"
if not os.path.exists(model_path):
    print(json.dumps({"error": "Model file missing in Colab"}), flush=True)
else:
    with open(model_path, "rb") as f:
        file_bytes = f.read()

    boundary = f"abbas_model_{uuid.uuid4().hex}"
    existing_id = ${JSON.stringify(existingFileId)}
    metadata = {"name": "${modelName}.pth"}
    if not existing_id:
        metadata["parents"] = [${JSON.stringify(folder.id)}]

    part1 = (
        f"--{boundary}\\r\\nContent-Type: application/json; charset=UTF-8\\r\\n\\r\\n"
        + json.dumps(metadata)
        + f"\\r\\n--{boundary}\\r\\nContent-Type: application/octet-stream\\r\\n\\r\\n"
    ).encode("utf-8")
    part3 = f"\\r\\n--{boundary}--".encode("utf-8")
    body = part1 + file_bytes + part3

    if existing_id:
        url = f"https://www.googleapis.com/upload/drive/v3/files/{existing_id}?uploadType=multipart&fields=id,name,size"
        method = "PATCH"
    else:
        url = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size"
        method = "POST"

    req = urllib.request.Request(url, data=body, method=method, headers={
        "Authorization": "Bearer " + ${JSON.stringify(accessToken)},
        "Content-Type": f"multipart/related; boundary={boundary}",
        "Content-Length": str(len(body)),
    })
    with urllib.request.urlopen(req, timeout=120) as resp:
        res_data = json.loads(resp.read().decode("utf-8"))
    print(json.dumps({"uploaded": True, "id": res_data.get("id"), "name": res_data.get("name"), "size": res_data.get("size")}), flush=True)
`;

  const execRes = await executor.executeCode(kernelId, colabUploadScript, undefined, 180000);
  const parsed = extractJson(execRes.stdout);
  if (parsed?.uploaded) {
    return { saved: true, fileId: parsed.id, folderPath };
  }
  return { saved: false, folderPath, error: parsed?.error || execRes.stderr || 'تعذر رفع النموذج إلى Drive' };
}

/**
 * Uploads a training file that already exists inside Colab (e.g.
 * `/content/rvc_dataset/<name>`) directly to Google Drive from within the
 * Colab runtime. This replaces the Render-server-side upload, whose axios
 * request (no timeout) could hang the whole training flow indefinitely.
 * Folder id resolution stays on the server (small calls, now with timeouts).
 */
async function uploadTrainingFileFromColabToDrive(
  executor: JupyterExecutor,
  kernelId: string,
  sessionId: string,
  opts: { localPath: string; filename: string; mimeType: string; subfolderName: string; jobIdStr?: string }
): Promise<{ saved: boolean; fileId?: string; error?: string }> {
  const session = getSession(sessionId);
  if (!checkDriveScope(session?.scope)) {
    return { saved: false, error: 'لم يتم منح صلاحية Google Drive' };
  }
  const accessToken = await getValidAccessToken(sessionId);
  const drive = new DriveClient(accessToken);
  const folder = await drive.ensureSubfolder(opts.subfolderName);
  const existing = (await drive.listFilesInFolder(folder.id).catch(() => []))
    .find((f) => f.name === opts.filename);
  const existingId = existing?.id || '';

  const script = `
import os, json, uuid, urllib.request
local_path = ${JSON.stringify(opts.localPath)}
if not os.path.exists(local_path):
    print(json.dumps({"uploaded": False, "error": f"Local file missing in Colab: {local_path}"}, ensure_ascii=False), flush=True)
else:
    with open(local_path, 'rb') as f:
        file_bytes = f.read()
    boundary = f"abbas_train_{uuid.uuid4().hex}"
    existing_id = ${JSON.stringify(existingId)}
    mime_type = ${JSON.stringify(opts.mimeType)}
    metadata = {"name": ${JSON.stringify(opts.filename)}}
    if not existing_id:
        metadata["parents"] = [${JSON.stringify(folder.id)}]
    part1 = (
        f"--{boundary}\\r\\nContent-Type: application/json; charset=UTF-8\\r\\n\\r\\n"
        + json.dumps(metadata)
        + f"\\r\\n--{boundary}\\r\\nContent-Type: {mime_type}\\r\\n\\r\\n"
    ).encode("utf-8")
    part3 = f"\\r\\n--{boundary}--".encode("utf-8")
    body = part1 + file_bytes + part3
    if existing_id:
        url = f"https://www.googleapis.com/upload/drive/v3/files/{existing_id}?uploadType=multipart&fields=id,name,size"
        method = "PATCH"
    else:
        url = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size"
        method = "POST"
    req = urllib.request.Request(url, data=body, method=method, headers={
        "Authorization": "Bearer " + ${JSON.stringify(accessToken)},
        "Content-Type": f"multipart/related; boundary={boundary}",
        "Content-Length": str(len(body)),
    })
    try:
        with urllib.request.urlopen(req, timeout=240) as resp:
            res_data = json.loads(resp.read().decode("utf-8"))
        print(json.dumps({"uploaded": True, "id": res_data.get("id"), "name": res_data.get("name"), "size": res_data.get("size")}, ensure_ascii=False), flush=True)
    except Exception as e:
        print(json.dumps({"uploaded": False, "error": str(e)}, ensure_ascii=False), flush=True)
`;
  const execRes = await executor.executeCode(kernelId, script, makeJobLogger(opts.jobIdStr), 300000);
  const parsed = extractJson(execRes.stdout);
  if (parsed?.uploaded) return { saved: true, fileId: parsed.id };
  return { saved: false, error: parsed?.error || (execRes.stderr || '').slice(-500) || 'تعذر رفع الملف إلى Drive من Colab' };
}

/**
 * Writes a base64 payload into Colab in 1MB chunks. Sending tens of MB as a
 * single Python-code string over the kernel WebSocket stalls the Colab proxy
 * (observed with a 36.8MB WAV -> ~49MB of code); small append cells are
 * reliable, resumable per-chunk, and give live progress.
 */
async function writeFileToColabChunks(
  executor: JupyterExecutor,
  kernelId: string,
  destPath: string,
  base64Data: string,
  opts: { jobIdStr?: string; clearDir?: boolean } = {}
): Promise<{ ok: boolean; bytes: number; error?: string }> {
  const dir = destPath.slice(0, destPath.lastIndexOf('/'));
  if (opts.clearDir) {
    const clearScript = `
import os, glob, json
os.makedirs(${JSON.stringify(dir)}, exist_ok=True)
for p in glob.glob(${JSON.stringify(dir + '/*')}):
    try:
        if os.path.isfile(p):
            os.unlink(p)
    except Exception:
        pass
print(json.dumps({"cleared": True}))
`;
    const clearRes = await executor.executeCode(kernelId, clearScript, makeJobLogger(opts.jobIdStr), 60000);
    if (clearRes.status !== 'ok') {
      return { ok: false, bytes: 0, error: (clearRes.stderr || '').slice(-400) || 'فشل تجهيز مجلد الرفع في Colab' };
    }
  }
  const CHUNK = 1024 * 1024;
  const totalChunks = Math.max(1, Math.ceil(base64Data.length / CHUNK));
  for (let idx = 0, offset = 0; offset < base64Data.length || idx === 0; idx++, offset += CHUNK) {
    const slice = base64Data.slice(offset, offset + CHUNK);
    const mode = idx === 0 ? 'wb' : 'ab';
    const script = `
import base64, os, json
os.makedirs(${JSON.stringify(dir)}, exist_ok=True)
with open(${JSON.stringify(destPath)}, '${mode}') as f:
    f.write(base64.b64decode(${JSON.stringify(slice)}))
print(json.dumps({"chunk": ${idx + 1}, "of": ${totalChunks}}))
`;
    const res = await executor.executeCode(kernelId, script, makeJobLogger(opts.jobIdStr), 60000);
    if (res.status !== 'ok') {
      return { ok: false, bytes: 0, error: (res.stderr || '').slice(-400) || 'فشل كتابة الملف في Colab' };
    }
    if (idx % 10 === 0 || idx === totalChunks - 1) {
      jobLogAppend(opts.jobIdStr, 'status', `رفع الملف إلى Colab: دفعة ${idx + 1}/${totalChunks} (${Math.round(((idx + 1) / totalChunks) * 100)}%)`);
    }
  }
  const padding = base64Data.endsWith('==') ? 2 : base64Data.endsWith('=') ? 1 : 0;
  const bytes = Math.max(0, Math.floor((base64Data.length * 3) / 4) - padding);
  return { ok: true, bytes };
}

/**
 * Ensures `/content/rvc_models/<modelName>/<modelName>.pth` exists in the active Colab runtime.
 * If missing locally in Colab, downloads it automatically from Google Drive `trained_models`.
 */
async function ensureModelInColab(
  executor: JupyterExecutor,
  kernelId: string,
  sessionId: string,
  modelName: string
): Promise<boolean> {
  const checkRes = await executor.executeCode(
    kernelId,
    `import os, json\nprint(json.dumps({"exists": os.path.exists("/content/rvc_models/${modelName}/${modelName}.pth")}))`
  );
  const check = extractJson(checkRes.stdout);
  if (check?.exists) return true;

  const session = getSession(sessionId);
  if (!checkDriveScope(session?.scope)) return false;

  const accessToken = await getValidAccessToken(sessionId);
  const drive = new DriveClient(accessToken);
  const driveFile = await drive.findTrainedModelFile(modelName);
  if (!driveFile) return false;

  const pullScript = `
import os, json, shutil, urllib.request
os.makedirs("/content/rvc_models/${modelName}", exist_ok=True)
dest = "/content/rvc_models/${modelName}/${modelName}.pth"
url = f"https://www.googleapis.com/drive/v3/files/${driveFile.id}?alt=media"
req = urllib.request.Request(url, headers={"Authorization": "Bearer " + ${JSON.stringify(accessToken)}})
with urllib.request.urlopen(req, timeout=120) as resp, open(dest, "wb") as out:
    shutil.copyfileobj(resp, out)
print(json.dumps({"restored": True, "size": os.path.getsize(dest)}))
`;
  const pullRes = await executor.executeCode(kernelId, pullScript, undefined, 180000);
  const pulled = extractJson(pullRes.stdout);
  return Boolean(pulled?.restored);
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
 * POST /api/voice/setup-fish-speech
 * Install Fish Speech 1.5 (fishaudio/fish-speech-1.5) once per Colab session.
 */
voiceRouter.post('/setup-fish-speech', ensureSession, async (req: Request, res: Response) => {
  try {
    const { executor, kernelId } = await getJupyterExecutor(req);
    const result = await executor.executeCode(kernelId, INSTALL_FISH_SPEECH_ENGINE, undefined, 900000);
    const parsed = extractJson(result.stdout);

    res.json({
      success: result.status === 'ok' && parsed?.status === 'fish_speech_ready',
      message: result.status === 'ok' && parsed?.status === 'fish_speech_ready'
        ? 'تم تثبيت محرك Fish Speech 1.5 بنجاح'
        : 'فشل تثبيت محرك Fish Speech 1.5',
      details: parsed,
      stderr: result.stderr,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/voice/setup-arabic
 * Install the Arabic-clarity engine (XTTS-v2 + Whisper) once per Colab session.
 */
voiceRouter.post('/setup-arabic', ensureSession, async (req: Request, res: Response) => {
  try {
    const { executor, kernelId } = await getJupyterExecutor(req);
    const result = await executor.executeCode(kernelId, INSTALL_ARABIC_ENGINE, undefined, 900000);
    const parsed = extractJson(result.stdout);
    const errorTail = [
      ...(Array.isArray(parsed?.errors) ? parsed.errors : []),
      result.stderr || '',
    ].join('\n').slice(-1800);
    res.json({
      success: result.status === 'ok' && parsed?.status === 'arabic_ready',
      message: parsed?.status === 'arabic_ready'
        ? 'تم تثبيت المحرك العربي (XTTS + Whisper) بنجاح'
        : 'فشل تثبيت المحرك العربي — سيستمر Seed-VC كاحتياطي',
      details: parsed,
      errorTail: errorTail || undefined,
      stdout: result.stdout,
      stderr: result.stderr,
      status: result.status,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'SETUP_ARABIC_FAILED', message: err.message });
  }
});

/**
 * POST /api/voice/upload
 * Upload an audio file (base64) to Colab runtime
 * Body: { filename, base64, purpose: 'train' | 'infer' }
 */
voiceRouter.post('/upload', ensureSession, async (req: Request, res: Response) => {
  try {
    const { filename, base64, purpose = 'train', saveToDrive = false, modelName, mimeType, jobId } = req.body;
    const jobIdStr: string | undefined = typeof jobId === 'string' && jobId ? jobId : undefined;
    registerJob(jobIdStr, 'رفع الملف إلى بيئة Colab…');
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
    const safeName = String(filename).split(/[/\\]/).pop() || 'audio.wav';
    const destDir = purpose === 'train' ? '/content/rvc_dataset' : '/content/rvc_input';
    const destPath = `${destDir}/${safeName}`;
    const writeRes = await writeFileToColabChunks(executor, kernelId, destPath, base64, {
      jobIdStr,
      clearDir: purpose === 'train',
    });
    const parsed = writeRes.ok
      ? { saved: destPath, size_kb: Math.round((writeRes.bytes / 1024) * 10) / 10 }
      : null;

    let driveSaved = false;
    let driveError: string | undefined;
    if (saveToDrive && modelName && writeRes.ok) {
      try {
        const sessionId = (req as any).sessionId;
        jobLogAppend(jobIdStr, 'status', 'تمت كتابة الملف في Colab — حفظ نسخة Drive من داخل Colab…');
        const up = await uploadTrainingFileFromColabToDrive(executor, kernelId, sessionId, {
          localPath: `/content/rvc_dataset/${safeName}`,
          filename: safeName,
          mimeType: mimeType || 'audio/wav',
          subfolderName: String(modelName).trim(),
          jobIdStr,
        });
        driveSaved = up.saved;
        driveError = up.error;
        jobLogAppend(
          jobIdStr,
          'status',
          driveSaved ? 'تم حفظ نسخة الملف في Google Drive' : `تعذر حفظ نسخة Drive (يستمر التدريب من نسخة Colab): ${driveError || ''}`
        );
      } catch (dErr: any) {
        driveError = dErr.message;
      }
    }

    res.json({
      success: writeRes.ok,
      message: writeRes.ok ? `تم رفع ${filename} بنجاح` : (writeRes.error || 'فشل رفع الملف إلى Colab'),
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
    const { modelName, sampleRate = 40000, jobId } = req.body;
    if (!modelName) return res.status(400).json({ error: 'MISSING_MODEL_NAME' });
    const jobIdStr: string | undefined = typeof jobId === 'string' && jobId ? jobId : undefined;
    registerJob(jobIdStr, 'معالجة الصوت وتقطيعه إلى شرائح…');

    const { executor, kernelId } = await getJupyterExecutor(req);
    const script = buildPreprocessScript(modelName, sampleRate);
    // 600s: plain ffmpeg decode is fast, this only guards against many/long
    // files. The ffmpeg per-file timeout (180s) inside the script stays the
    // primary guard so a single bad file reports an error instead of
    // leaving the kernel busy-queued behind a hung cell.
    const result = await executor.executeCode(kernelId, script, makeJobLogger(jobIdStr), 600000);
    jobLogAppend(jobIdStr, 'status', `انتهت المعالجة (الحالة: ${result.status})`);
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
      stderr: result.stderr || detailErr || (result.status === 'timeout' ? 'انتهت مهلة معالجة الصوت (600 ثانية) — آخر مخرجات Colab في stdout أعلاه؛ إن علقت النواة أنهِ بيئة العمل وخصّص بيئة جديدة' : undefined),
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
    const { modelName, epochs = 100, batchSize = 8, sampleRate = 40000, resumeFromExisting = false, jobId } = req.body;
    const jobIdStr: string | undefined = typeof jobId === 'string' && jobId ? jobId : undefined;
    registerJob(jobIdStr, 'بدء تدريب النموذج على T4 GPU…');
    if (!modelName) return res.status(400).json({ error: 'MISSING_MODEL_NAME' });

    const cleanModelName = String(modelName).trim();
    const sessionId = (req as any).sessionId;
    const { executor, kernelId } = await getJupyterExecutor(req);

    if (resumeFromExisting) {
      await ensureModelInColab(executor, kernelId, sessionId, cleanModelName).catch(() => false);
    }

    const script = buildTrainScript(cleanModelName, epochs, batchSize, sampleRate, Boolean(resumeFromExisting));

    const logs: string[] = [];
    const result = await executor.executeCode(kernelId, script, (log) => {
      logs.push(log.text);
      if (log?.type === 'stdout' || log?.type === 'stderr' || log?.type === 'error') {
        jobLogAppend(jobIdStr, log.type, log.text);
      }
    }, 600000);

    // Parse all progress lines
    const progressLines = result.stdout
      .split('\n')
      .filter((l) => l.trim().startsWith('{'))
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter(Boolean);

    const lastStatus = progressLines[progressLines.length - 1];
    const trainSuccess = result.status === 'ok' && lastStatus?.status === 'training_complete';

    let driveInfo: { saved: boolean; fileId?: string; folderPath: string; error?: string } = {
      saved: false,
      folderPath: 'abbas-colab-gpu/trained_models',
    };
    if (trainSuccess) {
      driveInfo = await uploadModelFromColabToDrive(executor, kernelId, sessionId, cleanModelName).catch((err: any) => ({
        saved: false,
        folderPath: 'abbas-colab-gpu/trained_models',
        error: err.message,
      }));
    }

    res.json({
      success: trainSuccess,
      modelName: cleanModelName,
      finalStatus: lastStatus,
      progress: progressLines,
      stdout: result.stdout,
      stderr: result.stderr,
      driveSaved: driveInfo.saved,
      driveFileId: driveInfo.fileId,
      driveFolder: driveInfo.folderPath,
      driveError: driveInfo.error,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'TRAIN_FAILED', message: err.message });
  }
});

/**
 * GET /api/voice/job-logs?jobId=...&since=<seq>
 * Poll live Colab logs for a running conversion job (progress visibility).
 */
voiceRouter.get('/job-logs', ensureSession, (req: Request, res: Response) => {
  const jobId = String(req.query.jobId || '');
  const since = Number(req.query.since || 0);
  pruneJobLogs();
  const job = jobLogs.get(jobId);
  if (!job) {
    return res.json({ entries: [], lastSeq: since, pending: false });
  }
  const entries = job.entries.filter((e) => e.seq > since);
  const lastSeq = job.entries.length ? job.entries[job.entries.length - 1].seq : since;
  res.json({ entries, lastSeq, pending: true });
});

/**
 * POST /api/voice/infer
 * Run voice conversion using a trained model (auto-loads from Google Drive if needed)
 * Body: { modelName, inputBase64, inputFilename, pitch? }
 */
voiceRouter.post('/infer', ensureSession, async (req: Request, res: Response) => {
  try {
    const { modelName, inputBase64, inputFilename = 'input.wav', pitch = 0, engine = 'xtts', referenceText = '', targetText = '', jobId } = req.body;
    const jobIdStr: string | undefined = typeof jobId === 'string' && jobId ? jobId : undefined;
    registerJob(jobIdStr, 'بدء التحويل في بيئة Colab…');
    if (!modelName || !inputBase64) {
      return res.status(400).json({ error: 'MISSING_FIELDS', message: 'modelName و inputBase64 مطلوبان' });
    }

    const cleanModelName = String(modelName).trim();
    const sessionId = (req as any).sessionId;
    const { executor, kernelId } = await getJupyterExecutor(req);

    // Ensure model weights exist in Colab (auto-restore from Drive if trained in a prior session)
    const modelReady = await ensureModelInColab(executor, kernelId, sessionId, cleanModelName);
    if (!modelReady) {
      return res.status(404).json({
        error: 'MODEL_NOT_FOUND',
        message: `لم يتم العثور على النموذج "${cleanModelName}" في Colab أو Google Drive`,
      });
    }

    // 1. Upload the input audio (chunked — avoids giant single-cell payloads)
    const safeInputName = String(inputFilename).split(/[/\\]/).pop() || 'input.wav';
    const writeRes = await writeFileToColabChunks(
      executor,
      kernelId,
      `/content/rvc_input/${safeInputName}`,
      inputBase64,
      { jobIdStr }
    );
    if (!writeRes.ok) {
      return res.status(500).json({
        error: 'INFER_UPLOAD_FAILED',
        message: writeRes.error || 'فشل رفع ملف الصوت إلى بيئة Colab',
      });
    }

    // 1b. Fish Speech 1.5 engine (reference audio + reference text + target text)
    if (engine === 'fish-speech') {
      const installRes = await executor.executeCode(kernelId, INSTALL_FISH_SPEECH_ENGINE, makeJobLogger(jobIdStr), 900000);
      const installParsed = extractJson(installRes.stdout);
      if (installRes.status !== 'ok' || installParsed?.status !== 'fish_speech_ready') {
        return res.status(500).json({
          error: installParsed?.error || installRes.stderr || 'فشل تثبيت Fish Speech 1.5 على بيئة Colab',
        });
      }
      const fishScript = buildFishSpeechScript(
        modelName,
        String(targetText || '').trim(),
        String(referenceText || '').trim(),
        `/content/rvc_input/${safeInputName}`,
      );
      const fishResult = await executor.executeCode(kernelId, fishScript, makeJobLogger(jobIdStr), 900000);
      const fishParsed = extractJson(fishResult.stdout);
      if (fishParsed?.audio_base64 && !fishParsed.error && fishResult.status === 'ok') {
        return res.json({
          success: true,
          audioBase64: fishParsed.audio_base64,
          sampleRate: fishParsed.sample_rate,
          fileSizeKb: fishParsed.file_size_kb,
          engineUsed: 'fish-speech',
          fallback: false,
        });
      }
      return res.status(500).json({ error: fishParsed?.error || fishResult.stderr || 'فشل توليد الصوت عبر Fish Speech 1.5' });
    }

    // 2. Arabic-clarity engine (default): Whisper transcription -> XTTS re-synthesis
    //    in the model's voice. Words are reconstructed natively, so Arabic
    //    pronunciation stays clear (original prosody is not preserved).
    let transcript: string | undefined;
    let detectedLanguage: string | undefined;
    let fallbackReason: string | undefined;
    if (engine !== 'seedvc') {
      const whisperScript = buildWhisperScript(`/content/rvc_input/${safeInputName}`);
      jobLogAppend(jobIdStr, 'status', 'Whisper: تفريغ الكلام...');
      const whisperResult = await executor.executeCode(kernelId, whisperScript, makeJobLogger(jobIdStr), 900000);
      const whisperParsed = extractJson(whisperResult.stdout);
      if (whisperParsed?.text && !whisperParsed.error && whisperResult.status === 'ok') {
        transcript = String(whisperParsed.text);
        detectedLanguage = whisperParsed.language;
        // Fast preflight: skip the whole XTTS stage if the stack is not installed.
        const preflight = await executor.executeCode(kernelId, buildXttsPreflightScript(), makeJobLogger(jobIdStr), 60000);
        const preParsed = extractJson(preflight.stdout);
        if (!preParsed?.tts_ready || preflight.status !== 'ok') {
          fallbackReason = `XTTS غير جاهز (${preParsed?.error || (preflight.stderr || '').slice(-300) || 'import failed'}) — ثبّت المحرك العربي من زر التثبيت`;
        } else {
          const xttsScript = buildXttsScript(
            cleanModelName,
            transcript,
            toXttsLang(detectedLanguage),
            '/content/rvc_output/converted.wav'
          );
          const xttsResult = await executor.executeCode(kernelId, xttsScript, makeJobLogger(jobIdStr), 900000);
          const xttsParsed = extractJson(xttsResult.stdout);
          if (xttsParsed?.audio_base64 && !xttsParsed.error && xttsResult.status === 'ok') {
            return res.json({
              success: true,
              modelName: cleanModelName,
              audioBase64: xttsParsed.audio_base64,
              sampleRate: xttsParsed.sample_rate,
              fileSizeKb: xttsParsed.file_size_kb,
              engineUsed: 'xtts-whisper',
              fallback: false,
              transcript,
              detectedLanguage,
            });
          }
          fallbackReason = xttsParsed?.error || xttsResult.stderr || 'XTTS synthesis failed';
        }
      } else {
        fallbackReason = whisperParsed?.error || whisperResult.stderr || 'Whisper transcription failed';
      }
    }

    // 3. Seed-VC voice conversion (explicit choice or automatic fallback)
    const inferScript = buildInferScript(
      cleanModelName,
      `/content/rvc_input/${safeInputName}`,
      pitch,
      '/content/rvc_output/converted.wav'
    );
    const result = await executor.executeCode(kernelId, inferScript, makeJobLogger(jobIdStr), 600000);
    const parsed = extractJson(result.stdout);

    if (!parsed || parsed.error || result.status !== 'ok') {
      return res.status(500).json({
        error: 'INFER_FAILED',
        message: parsed?.error || result.stderr || 'فشل تحويل الصوت',
        stdout: result.stdout,
        stderr: result.stderr,
      });
    }

    // Return audio as base64 — never expose proxy token
    res.json({
      success: true,
      modelName: cleanModelName,
      audioBase64: parsed.audio_base64,
      sampleRate: parsed.sample_rate,
      fileSizeKb: parsed.file_size_kb,
      engineUsed: 'seedvc',
      fallback: engine !== 'seedvc',
      fallbackReason,
      transcript,
      detectedLanguage,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'INFER_FAILED', message: err.message });
  }
});

/**
 * POST /api/voice/tts-infer
 * Synthesize speech from text and convert it using a trained voice model on T4 GPU
 * Body: { modelName, text, voice?, lang?, pitch? }
 */
voiceRouter.post('/tts-infer', ensureSession, async (req: Request, res: Response) => {
  try {
    const { modelName, text, voice = 'ar-SA-HamedNeural', lang = 'ar', pitch = 0, engine = 'xtts', referenceText = '', jobId } = req.body;
    const jobIdStr: string | undefined = typeof jobId === 'string' && jobId ? jobId : undefined;
    registerJob(jobIdStr, 'بدء تحويل النص إلى صوت في بيئة Colab…');
    if (!modelName || !text || !String(text).trim()) {
      return res.status(400).json({ error: 'MISSING_FIELDS', message: 'modelName و text مطلوبان' });
    }

    const cleanModelName = String(modelName).trim();
    const cleanText = String(text).trim();
    const sessionId = (req as any).sessionId;
    const { executor, kernelId } = await getJupyterExecutor(req);

    // Ensure model weights exist in Colab (auto-restore from Drive if needed)
    const modelReady = await ensureModelInColab(executor, kernelId, sessionId, cleanModelName);
    if (!modelReady) {
      return res.status(404).json({
        error: 'MODEL_NOT_FOUND',
        message: `لم يتم العثور على النموذج "${cleanModelName}" في Colab أو Google Drive`,
      });
    }

    // 0. Fish Speech 1.5 engine
    if (engine === 'fish-speech') {
      const installRes = await executor.executeCode(kernelId, INSTALL_FISH_SPEECH_ENGINE, makeJobLogger(jobIdStr), 900000);
      const installParsed = extractJson(installRes.stdout);
      if (installRes.status !== 'ok' || installParsed?.status !== 'fish_speech_ready') {
        return res.status(500).json({
          error: installParsed?.error || installRes.stderr || 'فشل تثبيت Fish Speech 1.5 على بيئة Colab',
        });
      }
      const fishScript = buildFishSpeechScript(
        modelName,
        text,
        String(referenceText || '').trim(),
      );
      const fishResult = await executor.executeCode(kernelId, fishScript, makeJobLogger(jobIdStr), 900000);
      const fishParsed = extractJson(fishResult.stdout);
      if (fishParsed?.audio_base64 && !fishParsed.error && fishResult.status === 'ok') {
        return res.json({
          success: true,
          audioBase64: fishParsed.audio_base64,
          sampleRate: fishParsed.sample_rate,
          fileSizeKb: fishParsed.file_size_kb,
          engineUsed: 'fish-speech',
          fallback: false,
        });
      }
      return res.status(500).json({ error: fishParsed?.error || fishResult.stderr || 'فشل توليد الصوت عبر Fish Speech 1.5' });
    }

    // 1. Arabic-clarity engine (default): XTTS-v2 synthesizes the text DIRECTLY
    //    in the trained model's voice — no edge-tts -> Seed-VC double conversion.
    let fallbackReason: string | undefined;
    if (engine !== 'seedvc') {
      // Fast preflight: skip the whole XTTS stage if the stack is not installed.
      const preflight = await executor.executeCode(kernelId, buildXttsPreflightScript(), makeJobLogger(jobIdStr), 60000);
      const preParsed = extractJson(preflight.stdout);
      if (!preParsed?.tts_ready || preflight.status !== 'ok') {
        fallbackReason = `XTTS غير جاهز (${preParsed?.error || (preflight.stderr || '').slice(-300) || 'import failed'}) — ثبّت المحرك العربي من زر التثبيت`;
      } else {
        const xttsScript = buildXttsScript(
          cleanModelName,
          cleanText,
          toXttsLang(lang),
          '/content/rvc_output/converted.wav'
        );
        const xttsResult = await executor.executeCode(kernelId, xttsScript, makeJobLogger(jobIdStr), 900000);
        const xttsParsed = extractJson(xttsResult.stdout);
        if (xttsParsed?.audio_base64 && !xttsParsed.error && xttsResult.status === 'ok') {
          return res.json({
            success: true,
            modelName: cleanModelName,
            audioBase64: xttsParsed.audio_base64,
            sampleRate: xttsParsed.sample_rate,
            fileSizeKb: xttsParsed.file_size_kb,
            engineUsed: 'xtts',
            fallback: false,
          });
        }
        fallbackReason = xttsParsed?.error || xttsResult.stderr || 'XTTS synthesis failed';
      }
    }

    // 2. Legacy path: synthesize base speech from text, then Seed-VC conversion
    const ttsPath = '/content/rvc_input/tts_input.mp3';
    const ttsScript = buildTtsScript(cleanText, String(voice), String(lang), ttsPath);
    const ttsResult = await executor.executeCode(kernelId, ttsScript, makeJobLogger(jobIdStr), 180000);
    const ttsParsed = extractJson(ttsResult.stdout);

    if (!ttsParsed || ttsParsed.error || ttsResult.status !== 'ok') {
      return res.status(500).json({
        error: 'TTS_FAILED',
        message: ttsParsed?.error || ttsResult.stderr || 'فشل توليد الصوت من النص',
        stdout: ttsResult.stdout,
        stderr: ttsResult.stderr,
      });
    }

    // 3. Convert synthesized speech using the trained voice model
    const inferScript = buildInferScript(
      cleanModelName,
      ttsPath,
      pitch,
      '/content/rvc_output/converted.wav'
    );
    const inferResult = await executor.executeCode(kernelId, inferScript, makeJobLogger(jobIdStr), 600000);
    const inferParsed = extractJson(inferResult.stdout);

    if (!inferParsed || inferParsed.error || inferResult.status !== 'ok') {
      return res.status(500).json({
        error: 'INFER_FAILED',
        message: inferParsed?.error || inferResult.stderr || 'فشل تحويل الصوت الناتج من النص',
        stdout: inferResult.stdout,
        stderr: inferResult.stderr,
      });
    }

    res.json({
      success: true,
      modelName: cleanModelName,
      audioBase64: inferParsed.audio_base64,
      sampleRate: inferParsed.sample_rate,
      fileSizeKb: inferParsed.file_size_kb,
      engineUsed: 'seedvc',
      fallback: engine !== 'seedvc',
      fallbackReason,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'TTS_INFER_FAILED', message: err.message });
  }
});

/**
 * GET /api/voice/models
 * List trained models from both the active Colab runtime and Google Drive (`abbas-colab-gpu/trained_models`)
 */
voiceRouter.get('/models', ensureSession, async (req: Request, res: Response) => {
  try {
    const sessionId = (req as any).sessionId;
    const session = getSession(sessionId);

    // 1. Query Colab local models (non-fatal if Colab runtime is temporarily unavailable)
    let colabModels: any[] = [];
    try {
      const { executor, kernelId } = await getJupyterExecutor(req);
      const result = await executor.executeCode(kernelId, LIST_MODELS_SCRIPT);
      const parsed = extractJson(result.stdout);
      colabModels = Array.isArray(parsed?.models) ? parsed.models : [];
    } catch (colabErr: any) {
      console.warn('[Voice /models] Colab list warning:', colabErr.message);
    }

    // 2. Query Google Drive `abbas-colab-gpu/trained_models`
    let driveFiles: any[] = [];
    if (checkDriveScope(session?.scope)) {
      try {
        const accessToken = await getValidAccessToken(sessionId);
        const drive = new DriveClient(accessToken);
        const listed = await drive.listTrainedModelFiles();
        driveFiles = listed.files;
      } catch (driveErr: any) {
        console.warn('[Voice /models] Drive list warning:', driveErr.message);
      }
    }

    // 3. Merge by model name
    const mergedMap = new Map<string, any>();

    for (const m of colabModels) {
      mergedMap.set(m.name, {
        name: m.name,
        has_model: Boolean(m.has_model),
        training_slices: m.training_slices || 0,
        model_file: m.model_file || null,
        in_colab: Boolean(m.has_model),
        in_drive: false,
      });
    }

    for (const f of driveFiles) {
      const name = String(f.name).replace(/\.pth$/i, '');
      const existing = mergedMap.get(name);
      if (existing) {
        existing.has_model = true;
        existing.in_drive = true;
        existing.drive_file_id = f.id;
        existing.drive_size = f.size;
        existing.drive_modified_time = f.modifiedTime;
        if (!existing.model_file) existing.model_file = f.name;
      } else {
        mergedMap.set(name, {
          name,
          has_model: true,
          training_slices: 0,
          model_file: f.name,
          in_colab: false,
          in_drive: true,
          drive_file_id: f.id,
          drive_size: f.size,
          drive_modified_time: f.modifiedTime,
        });
      }
    }

    res.json({ success: true, models: Array.from(mergedMap.values()) });
  } catch (err: any) {
    res.status(500).json({ error: 'MODELS_FETCH_FAILED', message: err.message });
  }
});
