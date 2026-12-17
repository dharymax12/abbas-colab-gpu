import React, { useEffect, useRef, useState } from 'react';
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth';
import { Browser } from '@capacitor/browser';
import {
  CheckCircle2,
  Download,
  Loader2,
  LogOut,
  Play,
  RefreshCw,
  Rocket,
  Sparkles,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  apiGet,
  apiPost,
  claimMobileSession,
  createRuntime,
  fetchAuthStatus,
  fetchRuntimes,
  fetchSpecs,
  getGoogleLoginUrl,
  logout,
  pollOperationOrRuntime,
  setStoredSessionToken,
  setupArabicEngine,
  setupVoiceEnvironment,
} from './api';

const GOOGLE_CLIENT_ID = '858967413956-j68dhjr10u08ltv81ktb571d1ue4f1d0.apps.googleusercontent.com';
const GOOGLE_SCOPES = [
  'profile',
  'email',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/colaboratory',
];

const DUAS = [
  {
    title: 'دعاء سعة الرزق والبركة فيه',
    text: 'اللهم يا واسع الفضل، يا كريم العطاء، ارزقنا رزقاً حلالاً طيباً مباركاً فيه، وافتح لنا أبواب رزقك من حيث لا نحتسب، اللهم أغننا بفضلك عمّن سواك، وبارك لنا في أموالنا وأعمالنا وأعمارنا، وأبعد عنا الفقر والحاجة وضيق الحال، واجعل لنا في كل خطوة توفيقاً، وفي كل أمر تيسيراً، وفي كل دعاء إجابة، وارزقنا رزقاً لا يشقينا، ونعمةً لا تزول، وخيراً لا ينقطع.',
  },
  {
    title: 'دعاء التوفيق والنجاح في الحياة',
    text: 'اللهم إنا نسألك توفيقاً يرافق خطواتنا، وتيسيراً يفتح لنا أبواب الخير، اللهم بارك لنا في سعينا، ووفقنا في أعمالنا، وسدّد قراراتنا، وأنر بصائرنا، واهدنا إلى الطريق الصحيح، اللهم لا تجعل لنا أمراً عسيراً إلا يسّرته، ولا حلماً بعيداً إلا قرّبته إن كان فيه خير لنا، ولا باباً للخير إلا فتحته، وارزقنا النجاح الذي يرضيك، والفرح الذي يجبر قلوبنا، والطمأنينة التي تجعلنا نحمدك في كل أحوالنا.',
  },
  {
    title: 'دعاء صلاح الدنيا والآخرة وحسن الخاتمة',
    text: 'اللهم أصلح لنا ديننا الذي هو عصمة أمرنا، وأصلح لنا دنيانا التي فيها معاشنا، وأصلح لنا آخرتنا التي إليها معادنا، اللهم ارزقنا خير الدنيا والآخرة، واجعلنا من عبادك الصالحين، واغفر لنا ولوالدينا ولمن نحب، وارزقنا قلوباً مطمئنة، وأعمالاً متقبلة، وأرزاقاً واسعة، وأياماً مليئة بفضلك ورحمتك، اللهم لا تجعل الدنيا أكبر همنا، ولا مبلغ علمنا، وارزقنا حسن الخاتمة، واجعل آخر كلامنا من الدنيا شهادة أن لا إله إلا الله وأن محمداً رسول الله، واجمعنا ومن نحب في جنات النعيم بغير حساب ولا سابق عذاب.',
  },
];

export const App: React.FC = () => {
  const [showIntro, setShowIntro] = useState(true);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [auth, setAuth] = useState<{ authenticated: boolean; hasColabScope: boolean; user?: any }>({
    authenticated: false,
    hasColabScope: false,
  });
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeRuntime, setActiveRuntime] = useState<any | null>(null);
  const [envReady, setEnvReady] = useState(false);

  // Setup wizard state
  const [settingUp, setSettingUp] = useState(false);
  const [setupStep, setSetupStep] = useState('');
  const [setupProgress, setSetupProgress] = useState(0);
  const [setupError, setSetupError] = useState<string | null>(null);

  // Voice studio state
  const [models, setModels] = useState<Array<{ name: string; source?: string }>>([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [engine, setEngine] = useState<'xtts' | 'seedvc' | 'fish-speech'>('xtts');
  const [fishRefText, setFishRefText] = useState('');
  const [inputMode, setInputMode] = useState<'tts' | 'file'>('tts');
  const [duaIdx, setDuaIdx] = useState(0);
  const [ttsText, setTtsText] = useState(DUAS[0].text);
  const [file, setFile] = useState<File | null>(null);
  const [converting, setConverting] = useState(false);
  const [currentStage, setCurrentStage] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioB64, setAudioB64] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadStatus = async () => {
    try {
      setIsLoadingAuth(true);
      const st = await fetchAuthStatus();
      setAuth(st);
      if (st.authenticated) {
        setAuthError(null);
      }
      if (st.authenticated && st.hasColabScope) {
        const rt = await fetchRuntimes().catch(() => ({ runtimes: [] }));
        const running = (rt.runtimes || []).find((r: any) => r.state === 'RUNNING') || rt.runtimes?.[0] || null;
        setActiveRuntime(running);
        if (running) {
          const m = await apiGet<{ models: any[] }>('/voice/models').catch(() => ({ models: [] }));
          setModels(m.models || []);
          if (m.models?.[0]?.name) setSelectedModel(m.models[0].name);
        }
      }
      return st;
    } catch {
      return null;
    } finally {
      setIsLoadingAuth(false);
    }
  };

  const handleAuthCallbackUrl = async (rawUrl: string) => {
    if (!rawUrl || !rawUrl.startsWith('site.yaamoeen.abbascolabgpu://')) return;
    try {
      setIsLoadingAuth(true);
      setAuthError(null);
      await Browser.close().catch(() => {});
      const parsed = new URL(rawUrl);
      const claim = parsed.searchParams.get('claim');
      const errParam = parsed.searchParams.get('auth_error');
      const errDesc = parsed.searchParams.get('error_description');

      if (errParam) {
        setAuthError(errDesc || `فشل تسجيل الدخول: ${errParam}`);
        return;
      }

      if (claim) {
        await claimMobileSession(claim);
        const st = await loadStatus();
        if (!st?.authenticated) {
          setAuthError('تمت المصادقة ولكن تعذر تثبيت الجلسة مع السيرفر.');
        }
      }
    } catch (e: any) {
      setAuthError(e?.message || 'حدث خطأ أثناء إتمام تسجيل الدخول');
    } finally {
      setIsLoadingAuth(false);
    }
  };

  useEffect(() => {
    try {
      GoogleAuth.initialize({
        clientId: GOOGLE_CLIENT_ID,
        scopes: GOOGLE_SCOPES,
        grantOfflineAccess: true,
      });
    } catch (e) {
      console.warn('GoogleAuth init:', e);
    }

    const pendingUrl = (window as any).__PENDING_AUTH_CALLBACK_URL__;
    if (pendingUrl) {
      delete (window as any).__PENDING_AUTH_CALLBACK_URL__;
      void handleAuthCallbackUrl(pendingUrl);
    } else {
      void loadStatus();
    }

    const onCallbackEvent = (ev: Event) => {
      const url = (ev as CustomEvent<{ url?: string }>).detail?.url;
      if (url) {
        delete (window as any).__PENDING_AUTH_CALLBACK_URL__;
        void handleAuthCallbackUrl(url);
      }
    };

    const onFocus = () => {
      void loadStatus();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadStatus();
      }
    };

    window.addEventListener('abbas-auth-callback', onCallbackEvent);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const browserListenerPromise = Browser.addListener('browserFinished', () => {
      void loadStatus();
    });

    return () => {
      window.removeEventListener('abbas-auth-callback', onCallbackEvent);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void browserListenerPromise.then((h) => h.remove()).catch(() => {});
    };
  }, []);

  const handleGoogleLogin = async (e?: React.MouseEvent) => {
    if (e) e.preventDefault();
    setAuthError(null);
    try {
      setIsLoadingAuth(true);
      await GoogleAuth.initialize({
        clientId: GOOGLE_CLIENT_ID,
        scopes: GOOGLE_SCOPES,
        grantOfflineAccess: true,
      }).catch(() => {});

      const googleUser: any = await GoogleAuth.signIn();
      console.log('Google Auth Native User:', googleUser);
      const authCode = googleUser?.authentication?.serverAuthCode || googleUser?.serverAuthCode;
      const idToken = googleUser?.authentication?.idToken || googleUser?.idToken;
      const accessToken = googleUser?.authentication?.accessToken || googleUser?.accessToken;

      if (!authCode && !idToken && !accessToken) {
        throw new Error('لم يتم استلام بيانات المصادقة من Google');
      }

      const nativeRes = await apiPost<{ success?: boolean; sessionToken?: string }>('/auth/google/native', {
        code: authCode,
        idToken,
        accessToken,
      });
      if (nativeRes?.sessionToken) {
        setStoredSessionToken(nativeRes.sessionToken);
      }
      const st = await loadStatus();
      if (!st?.authenticated) {
        throw new Error('فشل التحقق من جلسة الدخول في السيرفر');
      }
    } catch (err: any) {
      const errMsg = String(err?.message || err || '');
      const errCode = String(err?.code || '');
      if (errCode === '12501' || errMsg.toLowerCase().includes('cancel')) {
        setAuthError('تم إلغاء تسجيل الدخول.');
        return;
      }

      console.warn('Native Google sign-in failed, falling back to OAuth Browser:', err);
      try {
        const targetUrl = await getGoogleLoginUrl();
        await Browser.open({ url: targetUrl });
      } catch (browserErr: any) {
        setAuthError(browserErr?.message || 'تعذر بدء تسجيل الدخول عبر Google. تأكد من الاتصال بالإنترنت وتحديث السيرفر.');
      }
    } finally {
      setIsLoadingAuth(false);
    }
  };

  const runQuickSetup = async () => {
    setSettingUp(true);
    setSetupError(null);
    try {
      setSetupProgress(15);
      setSetupStep('فحص أهلية بطاقة NVIDIA T4…');
      const specs = await fetchSpecs();
      if (!specs.t4Eligible) throw new Error('بطاقة NVIDIA T4 غير متاحة حالياً في حسابك.');

      let runtime = activeRuntime;
      if (!runtime) {
        setSetupProgress(35);
        setSetupStep('تخصيص بيئة T4 جديدة…');
        const res = await createRuntime();
        const op = res.operation;
        if (op?.done && op?.response?.name) {
          const poll = await pollOperationOrRuntime(op.response.name);
          if (poll.type === 'runtime') runtime = poll.data;
        }
        let tries = 0;
        while (!runtime && tries < 24) {
          tries++;
          await new Promise((r) => setTimeout(r, 4000));
          const list = await fetchRuntimes();
          runtime = (list.runtimes || []).find((r: any) => r.state === 'RUNNING') || list.runtimes?.[0] || null;
        }
        if (!runtime) throw new Error('تعذر تخصيص بيئة T4، حاول مرة أخرى.');
        setActiveRuntime(runtime);
      }

      setSetupProgress(60);
      setSetupStep('تثبيت مكتبات الصوت على T4…');
      const setup = await setupVoiceEnvironment(runtime.name);
      if (!setup.success) throw new Error(setup.stderr || setup.message || 'فشل تثبيت مكتبات الصوت');

      setSetupProgress(85);
      setSetupStep('تثبيت المحرك العربي (XTTS + Whisper)…');
      const ar = await setupArabicEngine(runtime.name);
      if (!ar.success) throw new Error(ar.errorTail || ar.stderr || 'فشل تثبيت المحرك العربي');

      setSetupProgress(100);
      setSetupStep('تم التجهيز بنجاح!');
      setEnvReady(true);

      const m = await apiGet<{ models: any[] }>('/voice/models').catch(() => ({ models: [] }));
      setModels(m.models || []);
      if (m.models?.[0]?.name) setSelectedModel(m.models[0].name);
    } catch (e: any) {
      setSetupError(e.message || 'حدث خطأ أثناء التجهيز');
    } finally {
      setSettingUp(false);
    }
  };

  const refreshModels = async () => {
    try {
      const m = await apiGet<{ models: any[] }>('/voice/models');
      setModels(m.models || []);
      if (!selectedModel && m.models?.[0]?.name) setSelectedModel(m.models[0].name);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleConvert = async () => {
    if (!selectedModel) return setError('اختر نموذجاً صوتياً أولاً');
    if (inputMode === 'tts' && !ttsText.trim()) return setError('اكتب النص أولاً');
    if (inputMode === 'file' && !file) return setError('اختر ملفاً صوتياً أولاً');

    setError(null);
    setAudioB64(null);
    setConverting(true);
    setElapsedSec(0);
    setCurrentStage('جاري إرسال الطلب إلى بيئة Colab…');

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const jobId = `mob_${Date.now()}`;
    const started = Date.now();
    const timer = setInterval(() => setElapsedSec(Math.floor((Date.now() - started) / 1000)), 1000);
    let since = 0;
    const poller = setInterval(async () => {
      try {
        const st = await apiGet(`/voice/job-logs?jobId=${jobId}&since=${since}`);
        for (const e of st.entries || []) {
          since = e.seq;
          const txt = String(e.text || '').trim();
          if (!txt) continue;
          if (txt.startsWith('{')) {
            try {
              const j = JSON.parse(txt);
              if (j.progress) setCurrentStage(j.progress);
            } catch {}
          } else {
            setCurrentStage(txt.slice(0, 180));
          }
        }
      } catch {}
    }, 3000);

    try {
      if (inputMode === 'tts') {
        setCurrentStage(`جاري توليد الصوت بنموذج "${selectedModel}"…`);
        const res = await apiPost('/voice/tts-infer', {
          modelName: selectedModel,
          text: ttsText.trim(),
          voice: 'ar-SA-HamedNeural',
          lang: 'ar',
          pitch: 0,
          engine,
          referenceText: fishRefText.trim(),
          jobId,
        }, ctrl.signal);
        setAudioB64(res.audioBase64);
      } else {
        setCurrentStage(`جاري تحويل الملف الصوتي بنموذج "${selectedModel}"…`);
        const b64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
          reader.onerror = reject;
          reader.readAsDataURL(file!);
        });
        const res = await apiPost('/voice/infer', {
          modelName: selectedModel,
          inputBase64: b64,
          inputFilename: file!.name,
          pitch: 0,
          engine,
          referenceText: fishRefText.trim(),
          targetText: ttsText.trim(),
          jobId,
        }, ctrl.signal);
        setAudioB64(res.audioBase64);
      }
    } catch (e: any) {
      if (e?.name !== 'AbortError') setError(e.message || 'فشل تحويل الصوت');
    } finally {
      clearInterval(timer);
      clearInterval(poller);
      setConverting(false);
    }
  };

  if (showIntro) {
    return (
      <div className="fixed inset-0 z-50 bg-black flex items-center justify-center">
        <video
          src="/intro.mp4"
          autoPlay
          playsInline
          muted
          onEnded={() => setShowIntro(false)}
          className="w-full h-full object-contain"
        />
        <button
          onClick={() => setShowIntro(false)}
          className="absolute top-5 left-5 bg-slate-900/80 hover:bg-slate-800 text-white text-xs px-4 py-2 rounded-full border border-slate-700 backdrop-blur-sm"
        >
          تخطي
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-10">
      {isLoadingAuth && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 gap-5">
          <img src="/logo.png" alt="Abbas Colab GPU" className="w-20 h-20 rounded-2xl object-contain animate-pulse" />
          <div className="w-full max-w-xs space-y-2 text-center">
            <p className="text-sm font-medium text-slate-200">جاري التحميل وتجهيز الاتصال بالسيرفر…</p>
            <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
              <div className="h-full w-1/2 bg-gradient-to-r from-cyan-400 via-indigo-500 to-emerald-400 rounded-full animate-pulse" />
            </div>
          </div>
        </div>
      )}

      {/* Mobile Header */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur-md border-b border-slate-800/80 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <img src="/logo.png" alt="Logo" className="w-9 h-9 rounded-xl object-contain" />
          <div>
            <h1 className="text-sm font-bold text-white leading-tight">Abbas Colab GPU</h1>
            <p className="text-[11px] text-slate-400">استوديو محاكاة الأصوات</p>
          </div>
        </div>
        {auth.authenticated ? (
          <button
            onClick={async () => { await logout(); await loadStatus(); }}
            className="flex items-center gap-1.5 text-xs text-slate-300 bg-slate-800 px-3 py-1.5 rounded-xl border border-slate-700"
          >
            <LogOut className="w-3.5 h-3.5" /> خروج
          </button>
        ) : (
          <button
            onClick={handleGoogleLogin}
            className="text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 rounded-xl"
          >
            ربط حساب Google
          </button>
        )}
      </header>

      <main className="max-w-lg mx-auto px-4 pt-5 space-y-4">
        {!auth.authenticated ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-4">
            <img src="/logo.png" alt="Logo" className="w-16 h-16 mx-auto rounded-2xl" />
            <h2 className="text-base font-bold text-white">مرحباً بك في Abbas Colab GPU</h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              اربط حسابك في Google للبدء بتجهيز بيئة T4 وتحويل الأصوات بالذكاء الاصطناعي.
            </p>
            {authError && (
              <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl p-2.5 text-right">
                {authError}
              </p>
            )}
            <button
              onClick={handleGoogleLogin}
              className="inline-flex items-center justify-center w-full bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-sm py-3 rounded-xl"
            >
              ربط حساب Google
            </button>
          </div>
        ) : (
          <>
            {/* Simple Status & One-Click Setup */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">حالة البيئة</span>
                {activeRuntime && envReady ? (
                  <span className="text-emerald-400 flex items-center gap-1 font-medium">
                    <CheckCircle2 className="w-4 h-4" /> جاهزة للعمل
                  </span>
                ) : activeRuntime ? (
                  <span className="text-indigo-400 font-medium">بيئة T4 نشطة</span>
                ) : (
                  <span className="text-amber-400 font-medium">تحتاج تجهيز</span>
                )}
              </div>

              {!envReady && (
                <button
                  onClick={runQuickSetup}
                  disabled={settingUp}
                  className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium py-3 rounded-xl"
                >
                  {settingUp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
                  {settingUp ? setupStep : 'تجهيز البيئة تلقائياً'}
                </button>
              )}

              {settingUp && (
                <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-indigo-500 transition-all duration-300" style={{ width: `${setupProgress}%` }} />
                </div>
              )}

              {setupError && (
                <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl p-2.5">{setupError}</p>
              )}
            </div>

            {/* Voice Studio */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-indigo-400" /> محاكاة الصوت
                </h2>
                <button onClick={refreshModels} className="text-xs text-indigo-400 flex items-center gap-1">
                  <RefreshCw className="w-3.5 h-3.5" /> تحديث
                </button>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">اختر النموذج الصوتي</label>
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white"
                >
                  {models.length === 0 ? (
                    <option value="">لا توجد نماذج متاحة</option>
                  ) : (
                    models.map((m) => (
                      <option key={m.name} value={m.name}>{m.name}</option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">محرك التحويل</label>
                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEngine('xtts')}
                    className={`py-2 px-3 rounded-xl text-xs font-medium border text-right ${engine === 'xtts' ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}
                  >
                    عربي واضح (XTTS) — نطق أصيل
                  </button>
                  <button
                    type="button"
                    onClick={() => setEngine('seedvc')}
                    className={`py-2 px-3 rounded-xl text-xs font-medium border text-right ${engine === 'seedvc' ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}
                  >
                    Seed-VC — يحافظ على أداء الصوت
                  </button>
                  <button
                    type="button"
                    onClick={() => setEngine('fish-speech')}
                    className={`py-2 px-3 rounded-xl text-xs font-medium border text-right ${engine === 'fish-speech' ? 'bg-cyan-600/20 border-cyan-500 text-cyan-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}
                  >
                    Fish Speech 1.5 — جودة عالية للعربية الفصحى واستنساخ أدق
                  </button>
                </div>
              </div>

              {engine === 'fish-speech' && (
                <div className="space-y-2 bg-slate-800/50 border border-cyan-500/30 rounded-xl p-3">
                  <div>
                    <label className="block text-xs text-cyan-300 mb-1">النص المرجعي (ما يُقال في العينة الصوتية)</label>
                    <textarea
                      rows={2}
                      value={fishRefText}
                      onChange={(e) => setFishRefText(e.target.value)}
                      placeholder="اكتب النص المطابق للعينة الصوتية المرجعية..."
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-cyan-300 mb-1">النص المطلوب تحويله</label>
                    <textarea
                      rows={3}
                      value={ttsText}
                      onChange={(e) => setTtsText(e.target.value)}
                      placeholder="اكتب النص المراد نطقه..."
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-white"
                    />
                    <p className="text-[11px] text-amber-300/90 mt-1">
                      💡 يُفضّل وضع النص مشكولاً (بالتشكيل) للحصول على أفضل نطق عربي.
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setInputMode('tts')}
                  className={`py-2.5 rounded-xl text-xs font-medium border ${inputMode === 'tts' ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}
                >
                  كتابة نص (TTS)
                </button>
                <button
                  onClick={() => setInputMode('file')}
                  className={`py-2.5 rounded-xl text-xs font-medium border ${inputMode === 'file' ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}
                >
                  ملف صوتي
                </button>
              </div>

              {inputMode === 'tts' ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-400">{DUAS[duaIdx].title}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = (duaIdx + 1) % DUAS.length;
                        setDuaIdx(next);
                        setTtsText(DUAS[next].text);
                      }}
                      className="text-xs text-indigo-300 bg-indigo-500/10 border border-indigo-500/30 px-2.5 py-1 rounded-lg"
                    >
                      تغيير الدعاء ({duaIdx + 1}/{DUAS.length})
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={ttsText}
                    onChange={(e) => setTtsText(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl p-3 text-sm text-white leading-relaxed"
                  />
                </div>
              ) : (
                <div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".wav,.mp3,.m4a,.ogg,.flac"
                    className="hidden"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="w-full border border-dashed border-slate-700 rounded-xl py-6 px-4 text-xs text-slate-300 flex flex-col items-center gap-2"
                  >
                    <Upload className="w-5 h-5 text-indigo-400" />
                    <span>{file ? file.name : 'اضغط لاختيار ملف صوتي'}</span>
                  </button>
                </div>
              )}

              {error && (
                <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl p-2.5">{error}</p>
              )}

              <button
                onClick={handleConvert}
                disabled={converting || !activeRuntime}
                className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-medium text-sm py-3 rounded-xl"
              >
                <Sparkles className="w-4 h-4" />
                {inputMode === 'tts' ? 'توليد الصوت' : 'تحويل الصوت'}
              </button>

              {audioB64 && (
                <div className="bg-slate-800/80 border border-emerald-500/30 rounded-xl p-3 space-y-3">
                  <p className="text-xs text-emerald-400 font-medium flex items-center gap-1.5">
                    <Play className="w-3.5 h-3.5" /> الصوت جاهز
                  </p>
                  <audio controls className="w-full" src={`data:audio/wav;base64,${audioB64}`} />
                  <a
                    href={`data:audio/wav;base64,${audioB64}`}
                    download={`abbas_colab_${selectedModel || 'audio'}.wav`}
                    className="w-full flex items-center justify-center gap-2 bg-slate-700 text-white text-xs py-2.5 rounded-xl"
                  >
                    <Download className="w-4 h-4" /> تنزيل الصوت
                  </a>
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {converting && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Loader2 className="w-5 h-5 text-indigo-400 animate-spin" />
                <span>جاري المعالجة…</span>
              </div>
              <span className="text-xs text-slate-400 bg-slate-800 px-2.5 py-1 rounded-lg">{elapsedSec} ث</span>
            </div>
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 text-center break-words">
              {currentStage}
            </div>
            <button
              onClick={() => abortRef.current?.abort()}
              className="w-full text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 py-2 rounded-xl"
            >
              إلغاء الانتظار
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
