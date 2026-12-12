import axios from 'axios';
import { DRIVE_APP_FOLDER_NAME } from '@abbas-colab-gpu/shared';
import { getAxiosProxyConfig } from '../utils/proxy-agent';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
export const DRIVE_TRAINED_MODELS_FOLDER = 'trained_models';

export interface DriveFolderInfo {
  id: string;
  name: string;
  webViewLink?: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export class DriveClient {
  constructor(private readonly accessToken: string) {}

  private get headers() {
    return {
      Authorization: `Bearer ${this.accessToken}`,
    };
  }

  /**
   * Finds or creates the dedicated `abbas-colab-gpu` folder in the user's Google Drive.
   */
  async ensureAppFolder(): Promise<DriveFolderInfo> {
    const query = `mimeType = 'application/vnd.google-apps.folder' and name = '${DRIVE_APP_FOLDER_NAME}' and trashed = false`;
    const searchRes = await axios.get(`${DRIVE_API_BASE}/files`, {
      headers: this.headers,
      params: {
        q: query,
        fields: 'files(id, name, webViewLink)',
        pageSize: 1,
      },
      ...getAxiosProxyConfig(), timeout: 30000,
    });

    const existing = searchRes.data?.files?.[0];
    if (existing) {
      return existing as DriveFolderInfo;
    }

    const createRes = await axios.post(
      `${DRIVE_API_BASE}/files`,
      {
        name: DRIVE_APP_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      },
      {
        headers: {
          ...this.headers,
          'Content-Type': 'application/json',
        },
        params: {
          fields: 'id, name, webViewLink',
        },
        ...getAxiosProxyConfig(), timeout: 30000,
      }
    );

    return createRes.data as DriveFolderInfo;
  }

  /**
   * Finds or creates a subfolder inside `parentId` (defaults to `abbas-colab-gpu`).
   */
  async ensureSubfolder(folderName: string, parentId?: string): Promise<DriveFolderInfo> {
    const parent = parentId ? { id: parentId } : await this.ensureAppFolder();
    const safeName = folderName.replace(/'/g, "\\'");
    const query = `mimeType = 'application/vnd.google-apps.folder' and name = '${safeName}' and '${parent.id}' in parents and trashed = false`;

    const searchRes = await axios.get(`${DRIVE_API_BASE}/files`, {
      headers: this.headers,
      params: { q: query, fields: 'files(id, name, webViewLink)', pageSize: 1 },
      ...getAxiosProxyConfig(), timeout: 30000,
    });

    const existing = searchRes.data?.files?.[0];
    if (existing) {
      return existing as DriveFolderInfo;
    }

    const createRes = await axios.post(
      `${DRIVE_API_BASE}/files`,
      {
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parent.id],
      },
      {
        headers: { ...this.headers, 'Content-Type': 'application/json' },
        params: { fields: 'id, name, webViewLink' },
        ...getAxiosProxyConfig(), timeout: 30000,
      }
    );

    return createRes.data as DriveFolderInfo;
  }

  /**
   * Lists subfolders inside `abbas-colab-gpu` (or `parentId`).
   */
  async listSubfolders(parentId?: string): Promise<{ parent: DriveFolderInfo; folders: DriveFolderInfo[] }> {
    const parent = parentId ? { id: parentId, name: parentId } : await this.ensureAppFolder();
    const res = await axios.get(`${DRIVE_API_BASE}/files`, {
      headers: this.headers,
      params: {
        q: `mimeType = 'application/vnd.google-apps.folder' and '${parent.id}' in parents and trashed = false`,
        fields: 'files(id, name, webViewLink)',
        orderBy: 'name',
        pageSize: 100,
      },
      ...getAxiosProxyConfig(), timeout: 30000,
    });

    return {
      parent,
      folders: (res.data?.files || []) as DriveFolderInfo[],
    };
  }

  /**
   * Lists all non-trashed files inside any given folder ID.
   */
  async listFilesInFolder(folderId: string): Promise<DriveFileItem[]> {
    const res = await axios.get(`${DRIVE_API_BASE}/files`, {
      headers: this.headers,
      params: {
        q: `'${folderId}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`,
        fields: 'files(id, name, mimeType, size, modifiedTime, webViewLink)',
        orderBy: 'modifiedTime desc',
        pageSize: 100,
      },
      ...getAxiosProxyConfig(), timeout: 30000,
    });

    return (res.data?.files || []) as DriveFileItem[];
  }

  /**
   * Resolves a Drive folder URL, folder ID, or folder name (inside `abbas-colab-gpu` or Drive) to a folder ID.
   */
  async resolveFolderId(folderIdOrPath: string): Promise<string> {
    const trimmed = folderIdOrPath.trim();
    // 1. Google Drive URL: https://drive.google.com/drive/folders/<ID>...
    const urlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
    if (urlMatch) return urlMatch[1];

    // 2. Check if it's a subfolder name inside abbas-colab-gpu
    const appFolder = await this.ensureAppFolder();
    const safeName = trimmed.replace(/'/g, "\\'");
    const inAppRes = await axios.get(`${DRIVE_API_BASE}/files`, {
      headers: this.headers,
      params: {
        q: `mimeType = 'application/vnd.google-apps.folder' and name = '${safeName}' and '${appFolder.id}' in parents and trashed = false`,
        fields: 'files(id, name)',
        pageSize: 1,
      },
      ...getAxiosProxyConfig(), timeout: 30000,
    });
    if (inAppRes.data?.files?.[0]?.id) {
      return inAppRes.data.files[0].id;
    }

    // 3. If it looks like a Drive ID (no spaces/slashes, >= 15 chars), verify it exists
    if (/^[a-zA-Z0-9_-]{15,}$/.test(trimmed)) {
      try {
        const meta = await axios.get(`${DRIVE_API_BASE}/files/${encodeURIComponent(trimmed)}`, {
          headers: this.headers,
          params: { fields: 'id, mimeType' },
          ...getAxiosProxyConfig(), timeout: 30000,
        });
        if (meta.data?.id) return meta.data.id;
      } catch {
        // fall through to name search
      }
    }

    // 4. Search anywhere in user's Drive by folder name
    const globalRes = await axios.get(`${DRIVE_API_BASE}/files`, {
      headers: this.headers,
      params: {
        q: `mimeType = 'application/vnd.google-apps.folder' and name = '${safeName}' and trashed = false`,
        fields: 'files(id, name)',
        pageSize: 1,
      },
      ...getAxiosProxyConfig(), timeout: 30000,
    });
    if (globalRes.data?.files?.[0]?.id) {
      return globalRes.data.files[0].id;
    }

    throw new Error(`لم يتم العثور على المجلد "${trimmed}" في Google Drive`);
  }

  /**
   * Lists all non-trashed files inside the `abbas-colab-gpu` folder.
   */
  async listAppFiles(): Promise<{ folder: DriveFolderInfo; files: DriveFileItem[] }> {
    const folder = await this.ensureAppFolder();
    const res = await axios.get(`${DRIVE_API_BASE}/files`, {
      headers: this.headers,
      params: {
        q: `'${folder.id}' in parents and trashed = false`,
        fields: 'files(id, name, mimeType, size, modifiedTime, webViewLink)',
        orderBy: 'modifiedTime desc',
        pageSize: 100,
      },
      ...getAxiosProxyConfig(), timeout: 30000,
    });

    return {
      folder,
      files: (res.data?.files || []) as DriveFileItem[],
    };
  }

  /**
   * Ensures `abbas-colab-gpu/trained_models` folder exists and returns its metadata.
   */
  async ensureTrainedModelsFolder(): Promise<DriveFolderInfo> {
    return this.ensureSubfolder(DRIVE_TRAINED_MODELS_FOLDER);
  }

  /**
   * Lists all trained `.pth` model files stored in `abbas-colab-gpu/trained_models`.
   */
  async listTrainedModelFiles(): Promise<{ folder: DriveFolderInfo; files: DriveFileItem[] }> {
    const folder = await this.ensureTrainedModelsFolder();
    const files = await this.listFilesInFolder(folder.id);
    return {
      folder,
      files: files.filter((f) => f.name.toLowerCase().endsWith('.pth')),
    };
  }

  /**
   * Finds a specific trained `.pth` model file in `abbas-colab-gpu/trained_models` (or in `abbas-colab-gpu/<modelName>`).
   */
  async findTrainedModelFile(modelName: string): Promise<DriveFileItem | null> {
    const safeName = modelName.replace(/[^a-zA-Z0-9_\-\u0600-\u06FF]/g, '_');
    const targetFilenames = new Set([`${modelName}.pth`, `${safeName}.pth`]);
    const { files } = await this.listTrainedModelFiles();
    const match = files.find((f) => targetFilenames.has(f.name));
    if (match) return match;

    // Fallback: check inside abbas-colab-gpu/<modelName>/ in case saved earlier
    try {
      const sub = await this.ensureSubfolder(modelName);
      const subFiles = await this.listFilesInFolder(sub.id);
      return subFiles.find((f) => f.name.toLowerCase().endsWith('.pth')) || null;
    } catch {
      return null;
    }
  }

  /**
   * Uploads a file (from base64) into `abbas-colab-gpu` (or into a named subfolder inside it).
   */
  async uploadFileToAppFolder(
    filename: string,
    base64Data: string,
    mimeType = 'application/octet-stream',
    subfolderName?: string
  ): Promise<DriveFileItem> {
    const targetFolder = subfolderName
      ? await this.ensureSubfolder(subfolderName)
      : await this.ensureAppFolder();
    const cleanB64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const fileBuffer = Buffer.from(cleanB64, 'base64');

    const boundary = `abbas_colab_boundary_${Date.now()}`;
    const metadata = JSON.stringify({
      name: filename,
      parents: [targetFolder.id],
    });

    const part1 = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
      'utf-8'
    );
    const part3 = Buffer.from(`\r\n--${boundary}--`, 'utf-8');
    const body = Buffer.concat([part1, fileBuffer, part3]);

    const res = await axios.post(`${DRIVE_UPLOAD_BASE}/files`, body, {
      headers: {
        ...this.headers,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': body.length,
      },
      params: {
        uploadType: 'multipart',
        fields: 'id, name, mimeType, size, modifiedTime, webViewLink',
      },
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
      timeout: 180000,
      ...getAxiosProxyConfig(),
    });

    return res.data as DriveFileItem;
  }

  /**
   * Downloads a file from Google Drive and returns its metadata and base64 contents.
   */
  async downloadFileBase64(fileId: string): Promise<{ name: string; mimeType: string; base64: string }> {
    const metaRes = await axios.get(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
      headers: this.headers,
      params: { fields: 'id, name, mimeType' },
      ...getAxiosProxyConfig(), timeout: 30000,
    });

    const contentRes = await axios.get(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
      headers: this.headers,
      params: { alt: 'media' },
      responseType: 'arraybuffer',
      ...getAxiosProxyConfig(), timeout: 30000,
    });

    return {
      name: metaRes.data.name,
      mimeType: metaRes.data.mimeType,
      base64: Buffer.from(contentRes.data).toString('base64'),
    };
  }

  /**
   * Deletes a file from Google Drive.
   */
  async deleteFile(fileId: string): Promise<void> {
    await axios.delete(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
      headers: this.headers,
      ...getAxiosProxyConfig(), timeout: 30000,
    });
  }
}
