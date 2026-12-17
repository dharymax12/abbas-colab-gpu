import React, { useEffect, useState, useCallback } from 'react';
import {
  AuthStatusResponse,
  ColabRuntime,
  ColabRuntimeSpecsResponse,
  GPUVerificationResult,
} from '@abbas-colab-gpu/shared';
import {
  fetchAuthStatus,
  startGoogleAuth,
  logout,
  fetchSpecs,
  fetchColabStatus,
  createRuntime,
  pollOperationOrRuntime,
  deleteRuntime,
  setupVoiceEnvironment,
  setupArabicEngine,
  setupFishSpeechEngine,
} from './api';
import { Header } from './components/Header';
import { StatusCards } from './components/StatusCards';
import { GpuControl } from './components/GpuControl';
import { ExecutionConsole } from './components/ExecutionConsole';
import { VoiceStudio } from './components/VoiceStudio';

export const App: React.FC = () => {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse>({
    authenticated: false,
    hasColabScope: false,
  });
  const [specsData, setSpecsData] = useState<ColabRuntimeSpecsResponse | null>(null);
  const [activeRuntime, setActiveRuntime] = useState<ColabRuntime | null>(null);
  const [runtimesCount, setRuntimesCount] = useState<number>(0);
  const [logs, setLogs] = useState<string[]>([]);
  const [gpuResult, setGpuResult] = useState<GPUVerificationResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Loading states
  const [isLoadingAuth, setIsLoadingAuth] = useState(false);
  const [isCheckingSpecs, setIsCheckingSpecs] = useState(false);

  useEffect(() => {
    const onSpecsChecked = (e: Event) => {
      const detail = (e as CustomEvent<ColabRuntimeSpecsResponse>).detail;
      if (detail) setSpecsData(detail);
    };
    window.addEventListener('abbas-specs-checked', onSpecsChecked);
    return () => window.removeEventListener('abbas-specs-checked', onSpecsChecked);
  }, []);
  const [isCreating, setIsCreating] = useState(false);
  const [creationProgress, setCreationProgress] = useState<string | undefined>();
  const [isDeleting, setIsDeleting] = useState(false);
  const [isInstallingLibraries, setIsInstallingLibraries] = useState(false);
  const [isInstallingArabic, setIsInstallingArabic] = useState(false);
  const [isInstallingFishSpeech, setIsInstallingFishSpeech] = useState(false);
  const [librariesInstalled, setLibrariesInstalled] = useState(false);
  const [arabicEngineInstalled, setArabicEngineInstalled] = useState(false);

  useEffect(() => {
    const onLibs = () => setLibrariesInstalled(true);
    const onArabic = () => setArabicEngineInstalled(true);
    window.addEventListener('abbas-libraries-installed', onLibs);
    window.addEventListener('abbas-arabic-engine-installed', onArabic);
    return () => {
      window.removeEventListener('abbas-libraries-installed', onLibs);
      window.removeEventListener('abbas-arabic-engine-installed', onArabic);
    };
  }, []);

  const appendLog = (msg: string) => {
    const timestamp = new Date().toLocaleTimeString('ar-EG');
    setLogs((prev) => [...prev, `[${timestamp}] ${msg}`]);
  };

  // Initial authentication check & OAuth callback handling
  const refreshAuth = useCallback(async () => {
    try {
      setIsLoadingAuth(true);
      const status = await fetchAuthStatus();
      setAuthStatus(status);

      if (status.authenticated) {
        appendLog(`تم التحقق من الحساب: ${status.user?.email || 'مجهول'}`);
        if (status.hasColabScope) {
          fetchSpecs().then(setSpecsData).catch(() => {});
        }
        // Fetch colab status
        try {
          const cStatus = await fetchColabStatus();
          setActiveRuntime(cStatus.activeRuntime);
          setRuntimesCount(cStatus.runtimesCount);
        } catch {}
      }
    } catch (e: any) {
      console.warn('Auth status check error:', e);
    } finally {
      setIsLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    // Check url search params for OAuth redirect feedback
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('auth_success')) {
      appendLog('⚠️ انتهت صلاحية بيئة Colab T4 من طرف Google. يرجى تخصيص بيئة جديدة.');
      window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
    } else if (urlParams.get('auth_error')) {
      const errReason = urlParams.get('error_description') || urlParams.get('auth_error');
      setError(`خطأ أثناء المصادقة مع Google: ${errReason}`);
      appendLog(`[خطأ مصادقة]: ${errReason}`);
      window.history.replaceState({}, document.title, window.location.pathname + window.location.hash);
    }

    refreshAuth();
  }, [refreshAuth]);

  // Handle Google Login
  const handleLogin = async () => {
    try {
      setError(null);
      appendLog('جاري بدء تدفق Google OAuth 2.0 PKCE...');
      const { url } = await startGoogleAuth();
      window.location.href = url;
    } catch (e: any) {
      setError(e.message);
      appendLog(`[خطأ]: ${e.message}`);
    }
  };

  // Handle Logout
  const handleLogout = async () => {
    try {
      await logout();
      setAuthStatus({ authenticated: false, hasColabScope: false });
      setSpecsData(null);
      setActiveRuntime(null);
      setGpuResult(null);
      appendLog('تم تسجيل الخروج وإلغاء الجلسة.');
    } catch (e: any) {
      setError(e.message);
    }
  };

  // Handle Check Specs
  const handleCheckSpecs = async () => {
    try {
      setError(null);
      setIsCheckingSpecs(true);
      appendLog('جاري إرسال طلب GET https://colaboratory.googleapis.com/v1beta/runtimespecs...');
      const data = await fetchSpecs();
      setSpecsData(data);
      appendLog(
        `تم استلام مواصفات Colab بنجاح (${data.specs.length} مواصفة). هل T4 مؤهل؟ ${
          data.t4Eligible ? 'نعم (متاح ومؤهل)' : 'لا (غير مؤهل حالياً)'
        }`
      );
      if (!data.t4Eligible) {
        const gpuSpecs = data.specs.filter(
          (s) =>
            s.variant?.toUpperCase().includes('GPU') ||
            s.accelerator?.toUpperCase().includes('T4') ||
            s.name?.toLowerCase().includes('t4')
        );
        if (gpuSpecs.length > 0) {
          appendLog(`[تفاصيل مواصفات GPU / T4 المستلمة]:\n${JSON.stringify(gpuSpecs, null, 2)}`);
        } else {
          appendLog(`[الاستجابة الخام (Raw) من Google]:\n${JSON.stringify(data.raw || data.specs, null, 2)}`);
        }
      }
    } catch (e: any) {
      setError(e.message);
      appendLog(`[خطأ في جلب المواصفات]: ${e.message}`);
    } finally {
      setIsCheckingSpecs(false);
    }
  };

  // Handle Create Runtime
  const handleCreateRuntime = async () => {
    try {
      setError(null);
      setIsCreating(true);
      setCreationProgress('بدء طلب إنشاء بيئة T4 عبر Colab API...');
      appendLog('جاري إرسال طلب POST /v1beta/runtimes لتخصيص بيئة عمل T4...');

      const response = await createRuntime();
      const op = response.operation as any;
      appendLog(`تم إنشاء العملية بنجاح: ${op.name}`);
      appendLog(`[تفاصيل العملية]: ${JSON.stringify(op)}`);

      // If Google already returned done=true immediately
      if (op.done) {
        if (op.error) {
          throw new Error(
            `Google Colab فشل في إعداد البيئة: ${op.error.message || JSON.stringify(op.error)}`
          );
        }
        const runtimeName = op.response?.name;
        if (runtimeName) {
          setCreationProgress('جلب معلومات اتصال Jupyter...');
          const runtimeRes = await pollOperationOrRuntime(runtimeName);
          if (runtimeRes.type === 'runtime') {
            setActiveRuntime(runtimeRes.data);
            appendLog(`بيئة العمل جاهزة ومتصلة: ${runtimeRes.data.name}`);
            return;
          }
        }
      }

      // Poll operation
      const operationName = op.name;
      let done = false;
      let attempts = 0;
      const maxAttempts = 40; // up to ~2 minutes

      while (!done && attempts < maxAttempts) {
        attempts++;
        setCreationProgress(`في انتظار اكتمال تهيئة بيئة العمل من Google... (المحاولة ${attempts})`);
        appendLog(`فحص حالة العملية (LRO Poll): ${operationName}...`);

        await new Promise((resolve) => setTimeout(resolve, 3000));
        const pollResult = await pollOperationOrRuntime(operationName);

        if (pollResult.type === 'runtime') {
          done = true;
          setActiveRuntime(pollResult.data);
          appendLog(`بيئة العمل جاهزة ومتصلة: ${pollResult.data.name}`);
          break;
        }

        if (pollResult.type === 'operation') {
          if (pollResult.data.done) {
            done = true;
            if (pollResult.data.error) {
              throw new Error(
                `Google Colab فشل في إعداد البيئة: ${pollResult.data.error.message || JSON.stringify(pollResult.data.error)}`
              );
            }
            appendLog('اكتملت العملية بنجاح من طرف Google!');
            const runtimeName = pollResult.data.response?.name;
            if (runtimeName) {
              setCreationProgress('جلب معلومات اتصال Jupyter...');
              const runtimeRes = await pollOperationOrRuntime(runtimeName);
              if (runtimeRes.type === 'runtime') {
                setActiveRuntime(runtimeRes.data);
                appendLog(`بيئة العمل جاهزة ومتصلة: ${runtimeRes.data.name}`);
              }
            }
            break;
          }
        }
      }

      if (!done) {
        throw new Error('انتهت مهلة انتظار تهيئة البيئة (Timeout). يرجى إعادة المحاولة.');
      }
    } catch (e: any) {
      setError(e.message);
      appendLog(`[خطأ إنشاء البيئة]: ${e.message}`);
    } finally {
      setIsCreating(false);
      setCreationProgress(undefined);
    }
  };

  // Handle installing voice libraries from GPU controls
  const handleInstallLibraries = async () => {
    if (!activeRuntime?.name) return;
    try {
      setIsInstallingLibraries(true);
      setError(null);
      appendLog('📥 جاري تثبيت مكتبات RVC وSeed-VC على T4 GPU...');
      const result = await setupVoiceEnvironment(activeRuntime.name);
      if (!result.success) throw new Error(result.stderr || result.message || 'فشل تثبيت مكتبات RVC');
      setLibrariesInstalled(true);
      appendLog('✅ تم تثبيت مكتبات RVC وSeed-VC على T4 GPU.');
    } catch (e: any) {
      setError(e.message);
      appendLog(`❌ فشل تثبيت مكتبات RVC: ${e.message}`);
    } finally {
      setIsInstallingLibraries(false);
    }
  };

  // Handle installing the Arabic-clarity engine (XTTS + Whisper) — lives next
  // to the RVC libraries button in GpuControl so every library installs from
  // the same place, once per Colab session.
  const handleInstallArabicEngine = async () => {
    if (!activeRuntime?.name || isInstallingArabic) return;
    try {
      setIsInstallingArabic(true);
      setError(null);
      appendLog('📥 جاري تثبيت المحرك العربي (XTTS + Whisper) على T4… أول تثبيت قد يستغرق عدة دقائق (تنزيل النماذج)');
      const res = await setupArabicEngine(activeRuntime.name);
      if (res.success) {
        setArabicEngineInstalled(true);
        appendLog('✅ المحرك العربي جاهز للاستخدام');
      } else {
        const tail = [
          res.errorTail,
          res.stderr,
          ...(Array.isArray(res.details?.errors) ? res.details.errors : []),
        ].filter(Boolean).join('\n').trim().slice(-900);
        appendLog(`⚠️ فشل تثبيت المحرك العربي — سيستمر Seed-VC كاحتياطي${tail ? `\nسبب الفشل: ${tail}` : ''}`);
      }
    } catch (e: any) {
      setError(e.message);
      appendLog(`❌ فشل تثبيت المحرك العربي: ${e.message}`);
    } finally {
      setIsInstallingArabic(false);
    }
  };

  const handleInstallFishSpeech = async () => {
    if (!activeRuntime?.name || isInstallingFishSpeech) return;
    try {
      setIsInstallingFishSpeech(true);
      setError(null);
      appendLog('📥 جاري تثبيت Fish Speech 1.5 على T4… أول تثبيت قد يستغرق عدة دقائق (استنساخ + تحميل الأوزان)');
      const res = await setupFishSpeechEngine(activeRuntime.name);
      if (res.success) {
        appendLog('✅ محرك Fish Speech 1.5 جاهز للاستخدام');
      } else {
        const tail = (res.stderr || res.details?.error || '').trim().slice(-900);
        appendLog(`⚠️ فشل تثبيت Fish Speech 1.5${tail ? `\nسبب الفشل: ${tail}` : ''}`);
      }
    } catch (e: any) {
      setError(e.message);
      appendLog(`❌ فشل تثبيت Fish Speech 1.5: ${e.message}`);
    } finally {
      setIsInstallingFishSpeech(false);
    }
  };

  // Handle Delete Runtime
  const handleDeleteRuntime = async () => {
    if (!activeRuntime?.name) return;
    try {
      setError(null);
      setIsDeleting(true);
      appendLog(`جاري إنهاء بيئة العمل وحذفها: ${activeRuntime.name}...`);
      await deleteRuntime(activeRuntime.name);
      setActiveRuntime(null);
      setGpuResult(null);
      appendLog('تم إنهاء وحذف بيئة العمل من Google Colab بنجاح.');
    } catch (e: any) {
      setError(e.message);
      appendLog(`[خطأ حذف البيئة]: ${e.message}`);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col text-slate-100">
      {isLoadingAuth && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 gap-5"
          role="status"
          aria-live="polite"
        >
          <img
            src="/logo.png"
            alt="Abbas Colab GPU"
            className="w-20 h-20 rounded-2xl object-contain drop-shadow-[0_8px_24px_rgba(34,211,238,0.28)] animate-pulse"
          />
          <div className="w-full max-w-xs space-y-2 text-center">
            <p className="text-sm font-medium text-slate-200">جاري التحميل وتجهيز الاتصال بالسيرفر…</p>
            <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden border border-slate-700/60">
              <div className="h-full w-1/2 bg-gradient-to-r from-cyan-400 via-indigo-500 to-emerald-400 rounded-full animate-pulse" />
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <Header
        user={authStatus.user}
        authenticated={authStatus.authenticated}
        hasColabScope={authStatus.hasColabScope}
        onLogin={handleLogin}
        onLogout={handleLogout}
        isLoading={isLoadingAuth}
      />

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 space-y-6">
        {/* Status Overview Cards */}
        <StatusCards
          authenticated={authStatus.authenticated}
          hasColabScope={authStatus.hasColabScope}
          t4Eligible={specsData?.t4Eligible ?? false}
          activeRuntime={activeRuntime}
          runtimesCount={runtimesCount}
          librariesInstalled={librariesInstalled}
          arabicEngineInstalled={arabicEngineInstalled}
        />

        {/* GPU Controls */}
        <GpuControl
          authenticated={authStatus.authenticated}
          hasColabScope={authStatus.hasColabScope}
          t4Eligible={specsData?.t4Eligible ?? false}
          isCheckingSpecs={isCheckingSpecs}
          isCreating={isCreating}
          isDeleting={isDeleting}
          activeRuntime={activeRuntime}
          onCheckSpecs={handleCheckSpecs}
          onCreateRuntime={handleCreateRuntime}
          onDeleteRuntime={handleDeleteRuntime}
          onOpenSetup={() => window.dispatchEvent(new CustomEvent("abbas-open-setup-wizard"))}
          onInstallLibraries={handleInstallLibraries}
          isInstallingLibraries={isInstallingLibraries}
          onInstallArabicEngine={handleInstallArabicEngine}
          isInstallingArabicEngine={isInstallingArabic}
          onInstallFishSpeechEngine={handleInstallFishSpeech}
          isInstallingFishSpeechEngine={isInstallingFishSpeech}
          creationProgress={creationProgress}
        />

        {/* Voice Studio & Live Execution Workspace */}
        <section className="bottom-workspace-grid">
          <VoiceStudio
            authenticated={authStatus.authenticated}
            hasRuntime={Boolean(activeRuntime)}
            runtimeName={activeRuntime?.name}
            onRuntimeLost={() => {
              setActiveRuntime(null);
              appendLog('⚠️ انتهت صلاحية بيئة Colab T4 من طرف Google. يرجى تخصيص بيئة جديدة.');
            }}
          />

          <ExecutionConsole logs={logs} gpuResult={gpuResult} error={error} />
        </section>

        {/* App Purpose & Compliance Overview (visible to users & Google reviewers) */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="glass-card-indigo rounded-2xl p-5 flex items-start gap-4">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-300 shrink-0 font-bold">
              AI
            </div>
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-white">عن تطبيق Abbas Colab GPU</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                منصة ويب مخصصة للمعالجة الصوتية فقط (تحويل الأصوات وتحويل النص إلى كلام) عبر ربط حسابك الشخصي في
                Google Colab (T4 GPU) ومجلد <span className="font-mono text-indigo-300">abbas-colab-gpu</span> في
                Google Drive. التطبيق لا يُنشئ صوراً أو مقاطع فيديو، ويحظر تماماً أي استخدام غير قانوني أو غير
                توافقي (بما في ذلك المحتوى الحميمي غير التوافقي AI NCII أو انتحال الهوية).
              </p>
            </div>
          </div>
          <div className="glass-card rounded-2xl p-5 flex items-start gap-4" dir="ltr">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0 font-mono text-xs font-bold">
              ToS
            </div>
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-white">About Abbas Colab GPU &amp; Compliance</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Abbas Colab GPU is an <strong>audio-only</strong> voice synthesis and speech conversion tool that
                connects your own Google account to your authorized Google Colab T4 GPU runtime and a dedicated
                <span className="font-mono text-indigo-300"> abbas-colab-gpu</span> folder in your Google Drive.
                This application does <strong>not</strong> generate images or videos, and strictly prohibits any
                use of Google APIs for AI-generated Non-Consensual Intimate Imagery (AI NCII), impersonation, or
                unlawful content in full compliance with the Google APIs Terms of Service.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-900 py-5 px-6 text-center text-xs text-slate-400 space-y-2">
        <div className="font-mono text-slate-500">
          Abbas Colab GPU — Google Colaboratory REST API v1beta &amp; NVIDIA T4 Developer Platform
        </div>
        <div className="flex items-center justify-center gap-4">
          <a href="#/" className="text-indigo-400 hover:underline">
            الصفحة التعريفية
          </a>
          <span className="text-slate-700">|</span>
          <a href="/privacy.html" className="text-indigo-400 hover:underline">
            سياسة الخصوصية (Privacy Policy)
          </a>
          <span className="text-slate-700">|</span>
          <a href="/terms.html" className="text-indigo-400 hover:underline">
            شروط الاستخدام (Terms of Service)
          </a>
          <span className="text-slate-700">|</span>
          <a href="mailto:dharymax@gmail.com" className="text-slate-400 hover:text-white hover:underline">
            dharymax@gmail.com
          </a>
        </div>
      </footer>
    </div>
  );
};

export default App;
