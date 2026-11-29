import React from 'react';
import { Play, RefreshCw, Trash2, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';

interface GpuControlProps {
  authenticated: boolean;
  t4Eligible: boolean;
  isCheckingSpecs: boolean;
  isCreating: boolean;
  isTesting: boolean;
  isDeleting: boolean;
  activeRuntime: any | null;
  onCheckSpecs: () => void;
  onCreateRuntime: () => void;
  onTestGpu: () => void;
  onDeleteRuntime: () => void;
  creationProgress?: string;
}

export const GpuControl: React.FC<GpuControlProps> = ({
  authenticated,
  t4Eligible,
  isCheckingSpecs,
  isCreating,
  isTesting,
  isDeleting,
  activeRuntime,
  onCheckSpecs,
  onCreateRuntime,
  onTestGpu,
  onDeleteRuntime,
  creationProgress,
}) => {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-sm">
      <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            لوحة التحكم في بيئة Colab & GPU
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            إدارة دورة حياة بيئة العمل والتأكد من أهلية بطاقة NVIDIA T4 وتنفيذ اختبار CUDA الحقيقي
          </p>
        </div>

        {creationProgress && (
          <div className="flex items-center gap-2 text-xs bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 px-3 py-1.5 rounded-lg animate-pulse">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{creationProgress}</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {/* Button 1: Check Specs */}
        <button
          onClick={onCheckSpecs}
          disabled={!authenticated || isCheckingSpecs}
          className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium px-4 py-2.5 rounded-xl text-sm transition-all border border-slate-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <RefreshCw className={`w-4 h-4 ${isCheckingSpecs ? 'animate-spin text-emerald-400' : ''}`} />
          <span>فحص أهلية T4 (runtimespecs)</span>
        </button>

        {/* Button 2: Create T4 Runtime */}
        <button
          onClick={onCreateRuntime}
          disabled={!authenticated || !t4Eligible || Boolean(activeRuntime) || isCreating}
          className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-medium px-5 py-2.5 rounded-xl text-sm transition-all shadow-md shadow-emerald-950/40 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {isCreating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Play className="w-4 h-4 fill-current" />
          )}
          <span>تخصيص بيئة T4 جديدة</span>
        </button>

        {/* Button 3: Real GPU Test */}
        <button
          onClick={onTestGpu}
          disabled={!authenticated || !activeRuntime || isTesting}
          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white font-medium px-5 py-2.5 rounded-xl text-sm transition-all shadow-md shadow-indigo-950/40 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {isTesting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <CheckCircle2 className="w-4 h-4" />
          )}
          <span>تنفيذ اختبار CUDA الحقيقي</span>
        </button>

        {/* Button 4: Delete Runtime */}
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
            <span>إنهاء وحذف بيئة العمل</span>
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
