import React from 'react';
import { Play, RefreshCw, Trash2, AlertTriangle, Loader2, Rocket, WandSparkles, Settings, Lock, Languages, Volume2 } from 'lucide-react';

interface GpuControlProps {
  authenticated: boolean;
  hasColabScope: boolean;
  t4Eligible: boolean;
  isCheckingSpecs: boolean;
  isCreating: boolean;
  isDeleting: boolean;
  activeRuntime: any | null;
  onCheckSpecs: () => void;
  onCreateRuntime: () => void;
  onDeleteRuntime: () => void;
  onOpenSetup: () => void;
  onInstallLibraries: () => void;
  isInstallingLibraries: boolean;
  onInstallArabicEngine?: () => void;
  isInstallingArabicEngine?: boolean;
  onInstallFishSpeechEngine?: () => void;
  isInstallingFishSpeechEngine?: boolean;
  creationProgress?: string;
}

export const GpuControl: React.FC<GpuControlProps> = ({
  authenticated,
  hasColabScope,
  t4Eligible,
  isCheckingSpecs,
  isCreating,
  isDeleting,
  activeRuntime,
  onCheckSpecs,
  onCreateRuntime,
  onDeleteRuntime,
  onOpenSetup,
  onInstallLibraries,
  isInstallingLibraries,
  onInstallArabicEngine,
  isInstallingArabicEngine,
  onInstallFishSpeechEngine,
  isInstallingFishSpeechEngine,
  creationProgress,
}) => {
  return (
    <div className="hero-gpu-card rounded-2xl p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5 pb-4 border-b border-slate-800/60">
        <div className="flex items-center gap-4">
          <div className="hidden md:flex w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 items-center justify-center text-indigo-400 shrink-0">
            <Rocket className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              لوحة التحكم في بيئة Colab &amp; GPU
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              ابدأ رحلتك في معالجة الصوتيات وتخصيص بطاقة NVIDIA T4 عبر Google Colab API
            </p>
          </div>
        </div>

        {creationProgress && (
          <div className="flex items-center gap-2 text-xs bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 px-3 py-1.5 rounded-lg animate-pulse">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{creationProgress}</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {/* Setup wizard always comes first */}
        <button
          onClick={onOpenSetup}
          disabled={!authenticated || !hasColabScope}
          className="flex items-center gap-2 btn-glow-indigo text-white font-medium px-4 py-2.5 rounded-xl text-sm transition-all border border-indigo-500/30 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          title="تشغيل معالج الإعداد وفحص التثبيت من جديد"
        >
          <WandSparkles className="w-4 h-4" />
          <span>معالج الإعداد</span>
        </button>

        {/* Environment actions become read-only while an active runtime is running */}
        <button
          onClick={onCheckSpecs}
          disabled={!authenticated || isCheckingSpecs || Boolean(activeRuntime)}
          className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium px-4 py-2.5 rounded-xl text-sm transition-all border border-slate-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          title={activeRuntime ? 'غير متاح للقراءة أثناء تشغيل بيئة عمل' : 'فحص أهلية بطاقة T4'}
        >
          {Boolean(activeRuntime) ? <Lock className="w-4 h-4" /> : <RefreshCw className={`w-4 h-4 ${isCheckingSpecs ? 'animate-spin text-emerald-400' : ''}`} />}
          <span>فحص أهلية T4 (runtimespecs)</span>
        </button>

        <button
          onClick={onCreateRuntime}
          disabled={!authenticated || !t4Eligible || Boolean(activeRuntime) || isCreating}
          className="flex items-center gap-2 btn-glow-emerald text-white font-medium px-5 py-2.5 rounded-xl text-sm transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          title={activeRuntime ? 'يجب إنهاء بيئة العمل الحالية قبل تخصيص بيئة جديدة' : 'تخصيص بيئة T4 جديدة'}
        >
          {Boolean(activeRuntime) ? <Lock className="w-4 h-4" /> : isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
          <span>تخصيص بيئة T4 جديدة</span>
        </button>

        {/* Installing libraries runs INSIDE the active runtime, so this one
            must be enabled exactly when a runtime is active (the opposite of
            the read-only environment actions above). It was previously
            disabled while a runtime was active, making it impossible to use. */}
        <button
          onClick={onInstallLibraries}
          disabled={!authenticated || !hasColabScope || !activeRuntime || isInstallingLibraries}
          className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium px-4 py-2.5 rounded-xl text-sm transition-all border border-slate-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          title={activeRuntime ? 'تثبيت مكتبات RVC وSeed-VC على T4 (مرة واحدة لكل بيئة)' : 'خصّص بيئة T4 أولاً — التثبيت يتم داخل البيئة النشطة'}
        >
          {isInstallingLibraries ? <Loader2 className="w-4 h-4 animate-spin" /> : !activeRuntime ? <Lock className="w-4 h-4" /> : <Settings className="w-4 h-4" />}
          <span>{isInstallingLibraries ? 'جاري تثبيت المكتبات…' : 'تثبيت مكتبات RVC على T4'}</span>
        </button>

        {/* Arabic engine (XTTS + Whisper) — installed from the same place as
            the RVC libraries above, once per Colab session. */}
        <button
          onClick={onInstallArabicEngine}
          disabled={!authenticated || !hasColabScope || !activeRuntime || isInstallingArabicEngine || !onInstallArabicEngine}
          className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium px-4 py-2.5 rounded-xl text-sm transition-all border border-slate-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          title={activeRuntime ? 'تثبيت المحرك العربي (XTTS + Whisper) على T4 — مرة واحدة لكل جلسة Colab' : 'خصّص بيئة T4 أولاً — التثبيت يتم داخل البيئة النشطة'}
        >
          {isInstallingArabicEngine ? <Loader2 className="w-4 h-4 animate-spin" /> : !activeRuntime ? <Lock className="w-4 h-4" /> : <Languages className="w-4 h-4" />}
          <span>{isInstallingArabicEngine ? 'جاري تثبيت المحرك العربي…' : 'تثبيت المحرك العربي (مرة واحدة لكل جلسة Colab)'}</span>
        </button>

        {/* Fish Speech 1.5 engine — installed once per Colab session */}
        <button
          onClick={onInstallFishSpeechEngine}
          disabled={!authenticated || !hasColabScope || !activeRuntime || isInstallingFishSpeechEngine || !onInstallFishSpeechEngine}
          className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium px-4 py-2.5 rounded-xl text-sm transition-all border border-slate-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          title={activeRuntime ? 'تثبيت Fish Speech 1.5 على T4 — مرة واحدة لكل جلسة Colab' : 'خصّص بيئة T4 أولاً — التثبيت يتم داخل البيئة النشطة'}
        >
          {isInstallingFishSpeechEngine ? <Loader2 className="w-4 h-4 animate-spin" /> : !activeRuntime ? <Lock className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          <span>{isInstallingFishSpeechEngine ? 'جاري تثبيت Fish Speech 1.5…' : 'تثبيت Fish Speech 1.5 (مرة واحدة لكل جلسة Colab)'}</span>
        </button>

        {/* Delete remains available to end the active runtime */}
        {activeRuntime && (
          <button
            onClick={onDeleteRuntime}
            disabled={isDeleting}
            className="flex items-center gap-2 bg-rose-600/10 hover:bg-rose-600/20 text-rose-400 font-medium px-4 py-2.5 rounded-xl text-sm transition-all border border-rose-500/20 cursor-pointer disabled:opacity-40"
          >
            {isDeleting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Trash2 className="w-4 h-4" />
            )}
            <span>إنهاء بيئة العمل</span>
          </button>
        )}
      </div>

      {!authenticated && (
        <div className="mt-4 flex items-center gap-2 text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 p-3 rounded-xl">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>يجب ربط حساب Google الخاص بك أولاً لتتمكن من فحص المواصفات وتخصيص بيئة عمل.</span>
        </div>
      )}
    </div>
  );
};
