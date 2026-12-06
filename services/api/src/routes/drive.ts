import { Router, Request, Response } from 'express';
import { getValidAccessToken, checkDriveScope } from '../auth/oauth';
import { getSession } from '../auth/session';
import { DriveClient, DRIVE_TRAINED_MODELS_FOLDER } from '../drive/client';
import { ensureSession } from './auth';
import { getJupyterExecutor } from '../voice/router';
import { buildUploadScript } from '../voice/python-scripts';

export const driveRouter = Router();

function requireDriveAuth(req: Request, res: Response, next: () => void) {
  const sessionId = (req as any).sessionId;
  const session = getSession(sessionId);
  if (!session || !session.encryptedAccessToken) {
    return res.status(401).json({ error: 'UNAUTHORIZED', message: 'يرجى تسجيل الدخول بحساب Google أولاً.' });
  }
  if (!checkDriveScope(session.scope)) {
    return res.status(403).json({
      error: 'MISSING_DRIVE_SCOPE',
      message: 'لم يتم منح صلاحية Google Drive. يرجى تسجيل الخروج وإعادة تسجيل الدخول لمنح صلاحية Drive.',
    });
  }
  next();
}

/**
 * POST /api/drive/init
 * Ensures the dedicated `abbas-colab-gpu` folder exists in the user's Google Drive.
 */
driveRouter.post('/init', ensureSession, requireDriveAuth, async (req: Request, res: Response) => {
  try {
    const accessToken = await getValidAccessToken((req as any).sessionId);
    const drive = new DriveClient(accessToken);
    const folder = await drive.ensureAppFolder();
    res.json({ success: true, folder });
  } catch (err: any) {
    res.status(err.response?.status || 500).json({
      error: 'DRIVE_INIT_FAILED',
      message: err.response?.data?.error?.message || err.message,
    });
  }
});

/**
 * GET /api/drive/files
 * Lists all files inside the `abbas-colab-gpu` folder.
 */
driveRouter.get('/files', ensureSession, requireDriveAuth, async (req: Request, res: Response) => {
  try {
    const accessToken = await getValidAccessToken((req as any).sessionId);
    const drive = new DriveClient(accessToken);
    const data = await drive.listAppFiles();
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(err.response?.status || 500).json({
      error: 'DRIVE_LIST_FAILED',
      message: err.response?.data?.error?.message || err.message,
    });
  }
});

/**
 * GET /api/drive/folders
 * Lists subfolders inside `abbas-colab-gpu`.
 */
driveRouter.get('/folders', ensureSession, requireDriveAuth, async (req: Request, res: Response) => {
  try {
    const accessToken = await getValidAccessToken((req as any).sessionId);
    const drive = new DriveClient(accessToken);
    const data = await drive.listSubfolders();
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(err.response?.status || 500).json({
      error: 'DRIVE_FOLDERS_FAILED',
      message: err.response?.data?.error?.message || err.message,
    });
  }
});

/**
 * POST /api/drive/upload
 * Uploads a file directly to `abbas-colab-gpu` (or `abbas-colab-gpu/<folderName>`) in Google Drive.
 * Body: { filename, base64, mimeType?, folderName? }
 */
driveRouter.post('/upload', ensureSession, requireDriveAuth, async (req: Request, res: Response) => {
  try {
    const { filename, base64, mimeType, folderName } = req.body;
    if (!filename || !base64) {
      return res.status(400).json({ error: 'MISSING_FIELDS', message: 'filename و base64 مطلوبان' });
    }
    const accessToken = await getValidAccessToken((req as any).sessionId);
    const drive = new DriveClient(accessToken);
    const file = await drive.uploadFileToAppFolder(filename, base64, mimeType || 'audio/wav', folderName);
    res.json({ success: true, file });
  } catch (err: any) {
    res.status(err.response?.status || 500).json({
      error: 'DRIVE_UPLOAD_FAILED',
      message: err.response?.data?.error?.message || err.message,
    });
  }
});

/**
 * POST /api/drive/save-model
 * Reads a trained .pth model from the active Colab runtime and saves it to `abbas-colab-gpu/<modelName>/` in Google Drive.
 * Body: { modelName }
 */
driveRouter.post('/save-model', ensureSession, requireDriveAuth, async (req: Request, res: Response) => {
  try {
    const { modelName } = req.body;
    if (!modelName) {
      return res.status(400).json({ error: 'MISSING_MODEL_NAME', message: 'اسم النموذج مطلوب' });
    }

    const { executor, kernelId } = await getJupyterExecutor(req);
    const safeName = String(modelName).replace(/[^a-zA-Z0-9_\-\u0600-\u06FF]/g, '_');
    const readModelScript = `
import base64, json, os
path = f"/content/rvc_models/${safeName}/${safeName}.pth"
if not os.path.exists(path):
    print(json.dumps({"error": f"Model not found at {path}"}))
else:
    with open(path, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("utf-8")
    print(json.dumps({"filename": f"${safeName}.pth", "base64": b64, "size": os.path.getsize(path)}))
`;
    const result = await executor.executeCode(kernelId, readModelScript);
    const match = result.stdout.match(/\{[\s\S]*\}/);
    const parsed = match ? JSON.parse(match[0]) : null;
    if (!parsed || parsed.error || !parsed.base64) {
      return res.status(404).json({
        error: 'MODEL_NOT_FOUND',
        message: parsed?.error || 'تعذر قراءة ملف النموذج من بيئة Colab',
      });
    }

    const accessToken = await getValidAccessToken((req as any).sessionId);
    const drive = new DriveClient(accessToken);
    const file = await drive.uploadFileToAppFolder(
      parsed.filename,
      parsed.base64,
      'application/octet-stream',
      DRIVE_TRAINED_MODELS_FOLDER
    );
    res.json({ success: true, file });
  } catch (err: any) {
    res.status(err.response?.status || 500).json({
      error: 'DRIVE_SAVE_MODEL_FAILED',
      message: err.response?.data?.error?.message || err.message,
    });
  }
});

/**
 * POST /api/drive/load-folder-to-colab
 * Downloads all audio files from a Google Drive folder into `/content/rvc_dataset` in Colab for training.
 * Body: { folderIdOrPath, clearDataset? }
 */
driveRouter.post('/load-folder-to-colab', ensureSession, requireDriveAuth, async (req: Request, res: Response) => {
  try {
    const { folderIdOrPath, clearDataset = true } = req.body;
    if (!folderIdOrPath || !String(folderIdOrPath).trim()) {
      return res.status(400).json({ error: 'MISSING_FOLDER', message: 'يرجى تحديد مجلد Google Drive أو مساره' });
    }

    const accessToken = await getValidAccessToken((req as any).sessionId);
    const drive = new DriveClient(accessToken);
    const folderId = await drive.resolveFolderId(String(folderIdOrPath));
    const files = await drive.listFilesInFolder(folderId);

    const audioExts = ['.wav', '.mp3', '.m4a', '.ogg', '.flac', '.aac', '.mp4', '.webm'];
    const audioFiles = files.filter((f) => audioExts.some((ext) => f.name.toLowerCase().endsWith(ext)));

    if (audioFiles.length === 0) {
      return res.status(404).json({
        error: 'NO_AUDIO_IN_FOLDER',
        message: 'لا توجد ملفات صوتية (wav/mp3/m4a/ogg/flac) داخل المجلد المحدد في Google Drive',
      });
    }

    const { executor, kernelId } = await getJupyterExecutor(req);

    // Download audio files directly from Google Drive inside Colab (fast, avoids large WebSocket payloads)
    const filesMeta = audioFiles.map((f) => ({ id: f.id, name: f.name }));
    const directDownloadScript = `
import os, shutil, json, urllib.request

dataset_dir = '/content/rvc_dataset'
if ${clearDataset ? 'True' : 'False'}:
    shutil.rmtree(dataset_dir, ignore_errors=True)
os.makedirs(dataset_dir, exist_ok=True)

files = json.loads(${JSON.stringify(JSON.stringify(filesMeta))})
token = ${JSON.stringify(accessToken)}
loaded = []

for item in files:
    url = f"https://www.googleapis.com/drive/v3/files/{item['id']}?alt=media"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"})
    dest = os.path.join(dataset_dir, item['name'])
    with urllib.request.urlopen(req, timeout=120) as resp, open(dest, 'wb') as out:
        shutil.copyfileobj(resp, out)
    loaded.append(item['name'])

print(json.dumps({"loaded": loaded, "count": len(loaded)}))
`;
    const execRes = await executor.executeCode(kernelId, directDownloadScript, undefined, 300000);
    if (execRes.status !== 'ok') {
      throw new Error(execRes.stderr || 'فشل تحميل الملفات من Google Drive داخل بيئة Colab');
    }

    const match = execRes.stdout.match(/\{[\s\S]*\}/);
    const parsed = match ? JSON.parse(match[0]) : { loaded: filesMeta.map((f) => f.name) };

    res.json({
      success: true,
      folderId,
      loadedCount: parsed.loaded?.length ?? filesMeta.length,
      files: parsed.loaded ?? filesMeta.map((f) => f.name),
    });
  } catch (err: any) {
    res.status(err.response?.status || 500).json({
      error: 'DRIVE_LOAD_FOLDER_FAILED',
      message: err.response?.data?.error?.message || err.message,
    });
  }
});

/**
 * POST /api/drive/load-to-colab
 * Downloads a file from Google Drive (`abbas-colab-gpu`) and uploads it to the active Colab runtime.
 * Body: { fileId, purpose?: 'train' | 'infer' | 'model' }
 */
driveRouter.post('/load-to-colab', ensureSession, requireDriveAuth, async (req: Request, res: Response) => {
  try {
    const { fileId, purpose = 'train' } = req.body;
    if (!fileId) {
      return res.status(400).json({ error: 'MISSING_FILE_ID', message: 'معرّف الملف مطلوب' });
    }

    const accessToken = await getValidAccessToken((req as any).sessionId);
    const drive = new DriveClient(accessToken);
    const downloaded = await drive.downloadFileBase64(fileId);

    const { executor, kernelId } = await getJupyterExecutor(req);

    if (purpose === 'model' || downloaded.name.endsWith('.pth')) {
      const modelName = downloaded.name.replace(/\.pth$/i, '');
      const safeName = modelName.replace(/[^a-zA-Z0-9_\-\u0600-\u06FF]/g, '_');
      const loadModelScript = `
import base64, json, os
model_dir = f"/content/rvc_models/${safeName}"
os.makedirs(model_dir, exist_ok=True)
data = base64.b64decode("${downloaded.base64}")
out_path = os.path.join(model_dir, "${safeName}.pth")
with open(out_path, "wb") as f:
    f.write(data)
print(json.dumps({"saved_to": out_path, "modelName": "${safeName}", "size_bytes": len(data)}))
`;
      const result = await executor.executeCode(kernelId, loadModelScript);
      return res.json({ success: result.status === 'ok', filename: downloaded.name, purpose: 'model', stdout: result.stdout });
    }

    const script = buildUploadScript(downloaded.name, downloaded.base64, purpose as 'train' | 'infer');
    const result = await executor.executeCode(kernelId, script);
    res.json({ success: result.status === 'ok', filename: downloaded.name, purpose, stdout: result.stdout });
  } catch (err: any) {
    res.status(err.response?.status || 500).json({
      error: 'DRIVE_LOAD_TO_COLAB_FAILED',
      message: err.response?.data?.error?.message || err.message,
    });
  }
});

/**
 * DELETE /api/drive/files/:fileId
 * Deletes a file from Google Drive.
 */
driveRouter.delete('/files/:fileId', ensureSession, requireDriveAuth, async (req: Request, res: Response) => {
  try {
    const accessToken = await getValidAccessToken((req as any).sessionId);
    const drive = new DriveClient(accessToken);
    await drive.deleteFile(req.params.fileId);
    res.json({ success: true });
  } catch (err: any) {
    res.status(err.response?.status || 500).json({
      error: 'DRIVE_DELETE_FAILED',
      message: err.response?.data?.error?.message || err.message,
    });
  }
});
