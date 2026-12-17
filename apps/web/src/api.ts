import {
  AuthStatusResponse,
  ColabRuntime,
  ColabRuntimeSpecsResponse,
  GPUVerificationResult,
} from '@abbas-colab-gpu/shared';

const API_BASE = (import.meta as any).env?.VITE_API_BASE || '/api';

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const res = await fetch(`${API_BASE}/auth/status`, { credentials: 'include' });
  if (!res.ok) throw new Error('فشل جلب حالة المصادقة');
  return res.json();
}

export async function startGoogleAuth(): Promise<{ url: string; state: string }> {
  const res = await fetch(`${API_BASE}/auth/google/start`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'فشل بدء جلسة OAuth مع Google');
  }
  return res.json();
}

export async function logout(): Promise<void> {
  const res = await fetch(`${API_BASE}/auth/logout`, {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) throw new Error('فشل تسجيل الخروج');
}

export async function fetchSpecs(): Promise<ColabRuntimeSpecsResponse> {
  const res = await fetch(`${API_BASE}/colab/specs`, { credentials: 'include' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'فشل جلب مواصفات Runtimes من Colab API');
  }
  return res.json();
}

export async function fetchColabStatus(): Promise<{
  apiConnected: boolean;
  t4Eligible: boolean;
  t4Spec?: any;
  activeRuntime: ColabRuntime | null;
  runtimesCount: number;
}> {
  const res = await fetch(`${API_BASE}/colab/status`, { credentials: 'include' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'فشل جلب حالة بيئة Colab');
  }
  return res.json();
}

export async function createRuntime(requestId?: string): Promise<{
  message: string;
  operation: { name: string; done?: boolean };
  requestId: string;
}> {
  const res = await fetch(`${API_BASE}/colab/runtime`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'فشل إنشاء بيئة عمل Colab');
  }
  return res.json();
}

export async function pollOperationOrRuntime(resourceId: string): Promise<{
  type: 'operation' | 'runtime';
  data: any;
}> {
  const res = await fetch(`${API_BASE}/colab/runtime/${encodeURIComponent(resourceId)}`, {
    credentials: 'include',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'فشل فحص حالة العملية');
  }
  return res.json();
}

export async function deleteRuntime(runtimeName: string): Promise<void> {
  const res = await fetch(`${API_BASE}/colab/runtime/${encodeURIComponent(runtimeName)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'فشل إنهاء وحذف بيئة العمل');
  }
}

export async function testGpu(runtimeName?: string): Promise<{
  success: boolean;
  result: GPUVerificationResult;
}> {
  const res = await fetch(`${API_BASE}/colab/test-gpu`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ runtimeName }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'فشل اختبار GPU');
  }
  return res.json();
}

export async function setupVoiceEnvironment(runtimeName?: string): Promise<{ success: boolean; message: string; details?: any; stdout?: string; stderr?: string }> {
  const res = await fetch(`${API_BASE}/voice/setup`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ runtimeName }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'فشل تثبيت مكتبات بيئة الأصوات');
  }
  return res.json();
}

/** Install Fish Speech 1.5 once per Colab session. */
export async function setupFishSpeechEngine(runtimeName?: string): Promise<{ success: boolean; message: string; details?: any; stderr?: string }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (runtimeName) headers['X-Colab-Runtime-Name'] = runtimeName;
  const res = await fetch(`${API_BASE}/voice/setup-fish-speech`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ runtimeName }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || err.error || 'فشل تثبيت محرك Fish Speech 1.5');
  }
  return res.json();
}

/** Install the Arabic-clarity engine (XTTS-v2 + Whisper) once per Colab session. */
export async function setupArabicEngine(runtimeName?: string): Promise<{ success: boolean; message: string; details?: any; errorTail?: string; stdout?: string; stderr?: string }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (runtimeName) headers['X-Colab-Runtime-Name'] = runtimeName;
  const res = await fetch(`${API_BASE}/voice/setup-arabic`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'فشل تثبيت المحرك العربي');
  }
  return res.json();
}
