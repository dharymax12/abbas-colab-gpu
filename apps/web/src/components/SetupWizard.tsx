import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Rocket, AlertTriangle, X } from 'lucide-react';
import {
  fetchSpecs,
  createRuntime,
  pollOperationOrRuntime,
  setupVoiceEnvironment,
  setupArabicEngine,
  testGpu,
} from '../api';

interface SetupWizardProps {
  authenticated: boolean;
  hasColabScope: boolean;
  activeRuntime: any | null;
  onRuntimeReady: (runtime: any) => void;
  onGpuVerified: (result: any) => void;
  onLog: (message: string) => void;
}

const DISMISSED_KEY = 'abbas-colab-setup-dismissed';
const COMPLETED_KEY = 'abbas-colab-setup-completed';

export const SetupWizard: React.FC<SetupWizardProps> = ({
  authenticated,
  hasColabScope,
  activeRuntime,
  onRuntimeReady,
  onGpuVerified,
  onLog,
}) => {
  const [promptOpen, setPromptOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [step, setStep] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authenticated || !hasColabScope) return;
    const dismissed = localStorage.getItem(DISMISSED_KEY) === '1';
    const completed = localStorage.getItem(COMPLETED_KEY) === '1';
    if (!activeRuntime && !dismissed && !completed) setPromptOpen(true);
  }, [authenticated, hasColabScope, activeRuntime]);

  useEffect(() => {
    const openWizard = () => {
      localStorage.removeItem(DISMISSED_KEY);
      localStorage.removeItem(COMPLETED_KEY);
      setSuccessOpen(false);
      setError(null);
      setPromptOpen(true);
    };
    window.addEventListener('abbas-open-setup-wizard', openWizard);
    return () => window.removeEventListener('abbas-open-setup-wizard', openWizard);
  }, []);

  const dismissPrompt = () => {
    localStorage.setItem(DISMISSED_KEY, '1');
    setPromptOpen(false);
  };

  const startWizard = () => {
    setPromptOpen(false);
    setWizardOpen(true);
    void runSetup();
  };

  const runSetup = async () => {
    setRunning(true);
    setError(null);

    try {
      setProgress(8);
      setStep('فحص أهلية بطاقة NVIDIA T4');
      onLog('بدء الإعداد التلقائي: فحص أهلية NVIDIA T4 عبر runtimespecs...');
      const specs = await fetchSpecs();
      window.dispatchEvent(new CustomEvent('abbas-specs-checked', { detail: specs }));
      if (!specs.t4Eligible) throw new Error('بطاقة NVIDIA T4 غير مؤهلة حالياً أو غير متاحة في حساب Colab الخاص بك.');
      setProgress(24);
      setStep('تم التحقق من أهلية T4');
      onLog('تم التحقق من أهلية T4 بنجاح.');

      let runtime: any = activeRuntime;

      if (!runtime) {
        setProgress(32);
        setStep('تخصيص بيئة NVIDIA T4 جديدة');
        onLog('جاري تخصيص بيئة Colab T4 جديدة...');
        const response = await createRuntime();
        const operation = response.operation as any;

        if (operation.done && operation.response?.name) {
          const poll = await pollOperationOrRuntime(operation.response.name);
          if (poll.type === 'runtime') runtime = poll.data;
        }

        let attempts = 0;
        while (!runtime && attempts < 40) {
          attempts++;
          setProgress(Math.min(58, 36 + attempts));
          setStep(`انتظار جاهزية بيئة T4 — المحاولة ${attempts}`);
          await new Promise(resolve => setTimeout(resolve, 3000));
          const resource = operation.done ? operation.response?.name : operation.name;
          if (!resource) continue;
          const poll = await pollOperationOrRuntime(resource);
          if (poll.type === 'runtime') runtime = poll.data;
          if (poll.type === 'operation' && poll.data.done && poll.data.response?.name) {
            const runtimePoll = await pollOperationOrRuntime(poll.data.response.name);
            if (runtimePoll.type === 'runtime') runtime = runtimePoll.data;
          }
        }

        if (!runtime) throw new Error('انتهت مهلة انتظار جاهزية بيئة Colab T4.');
      } else {
        setProgress(32);
        setStep('البيئة الحالية جاهزة — تخطي تخصيص بيئة جديدة');
        onLog(`استخدام بيئة Colab الحالية: ${runtime.name}`);
      }

      onRuntimeReady(runtime);
      setProgress(64);
      setStep('بيئة T4 جاهزة — بدء تثبيت المكتبات');
      onLog(`بيئة T4 جاهزة: ${runtime.name}`);

      setProgress(72);
      setStep('تثبيت Seed-VC ومكتبات الصوت');
      onLog('جاري تثبيت Seed-VC وtorchaudio وedge-tts والمكتبات المطلوبة...');
      const setup = await setupVoiceEnvironment(runtime.name);
      if (!setup.success) throw new Error(setup.stderr || setup.message || 'فشل تثبيت مكتبات بيئة الأصوات');
      window.dispatchEvent(new Event('abbas-libraries-installed'));
      onLog('تم تثبيت مكتبات Seed-VC ومكتبات الصوت بنجاح.');

      setProgress(82);
      setStep('تثبيت المحرك العربي (XTTS + Whisper)');
      onLog('جاري تثبيت المحرك العربي (مرة واحدة لكل جلسة Colab)...');
      const arabicSetup = await setupArabicEngine(runtime.name);
      if (!arabicSetup.success) {
        const tail = [
          arabicSetup.errorTail,
          arabicSetup.stderr,
          ...(Array.isArray(arabicSetup.details?.errors) ? arabicSetup.details.errors : []),
        ].filter(Boolean).join('\n').trim().slice(-600);
        throw new Error(tail || 'فشل تثبيت المحرك العربي');
      }
      window.dispatchEvent(new Event('abbas-arabic-engine-installed'));
      onLog('تم تثبيت المحرك العربي بنجاح.');

      setProgress(92);
      setStep('التحقق النهائي من بطاقة GPU');
      onLog('جاري التحقق النهائي من NVIDIA T4 داخل بيئة Colab...');
      const gpu = await testGpu(runtime.name);
      if (gpu.result) onGpuVerified(gpu.result);

      setProgress(100);
      setStep('تم تجهيز بيئة العمل بنجاح');
      onLog('تم تجهيز بيئة العمل بالكامل؛ يمكن البدء بالتدريب أو محاكاة الأصوات.');
      localStorage.setItem(COMPLETED_KEY, '1');
      setWizardOpen(false);
      setSuccessOpen(true);
    } catch (err: any) {
      const message = err.message || 'تعذر إكمال الإعداد التلقائي.';
      setError(message);
      onLog(`[خطأ الإعداد التلقائي]: ${message}`);
    } finally {
      setRunning(false);
    }
  };

  if (!authenticated || !hasColabScope) return null;

  return (
    <>
      {promptOpen && (
        <div className="setup-modal-backdrop" role="dialog" aria-modal="true">
          <div className="setup-modal-card">
            <button className="setup-modal-close" onClick={dismissPrompt} title="إغلاق"><X className="w-4 h-4" /></button>
            <div className="setup-modal-icon"><Rocket className="w-7 h-7" /></div>
            <h2>هل تريد البدء في الإعداد؟</h2>
            <p>سيتم فحص أهلية T4، تخصيص بيئة عمل جديدة، ثم تثبيت المكتبات اللازمة للتدريب ومحاكاة الأصوات.</p>
            <div className="setup-modal-actions">
              <button className="setup-primary" onClick={startWizard}>نعم، ابدأ الإعداد</button>
              <button className="setup-secondary" onClick={dismissPrompt}>لاحقاً</button>
            </div>
          </div>
        </div>
      )}

      {wizardOpen && (
        <div className="setup-modal-backdrop" role="dialog" aria-modal="true">
          <div className="setup-modal-card setup-progress-card">
            <div className="setup-modal-icon"><Loader2 className="w-7 h-7 animate-spin" /></div>
            <h2>جاري تجهيز بيئة العمل</h2>
            <p className="setup-current-step">{step}</p>
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-300 leading-relaxed text-center space-y-1">
              <p className="font-semibold">⏳ عملية التثبيت (تنزيل المكتبات والنماذج الثقيلة) قد تستغرق عدة دقائق في الخلفية.</p>
              <p className="text-slate-300">يرجى الانتظار وعدم إغلاق الصفحة حتى يكتمل الإعداد وتصبح البيئة جاهزة.</p>
            </div>
            <div className="setup-progress-track">
              <div className="setup-progress-fill" style={{ width: `${progress}%` }} />
            </div>
            <div className="setup-progress-meta">
              <span>{progress}%</span>
              <span>{running ? 'جاري التنفيذ...' : 'مكتمل'}</span>
            </div>
            {error && (
              <div className="setup-error">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {error && <button className="setup-secondary setup-error-button" onClick={() => setWizardOpen(false)}>إغلاق</button>}
          </div>
        </div>
      )}

      {successOpen && (
        <div className="setup-modal-backdrop" role="dialog" aria-modal="true">
          <div className="setup-modal-card">
            <div className="setup-modal-icon setup-success-icon"><CheckCircle2 className="w-8 h-8" /></div>
            <h2>تم تجهيز بيئة العمل بنجاح</h2>
            <p>أصبحت بيئة NVIDIA T4 والمكتبات جاهزة. يمكنك الآن البدء بالتدريب أو محاكاة الأصوات.</p>
            <button className="setup-primary setup-success-button" onClick={() => setSuccessOpen(false)}>بدء الاستخدام</button>
          </div>
        </div>
      )}
    </>
  );
};
