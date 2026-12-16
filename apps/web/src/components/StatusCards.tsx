import React from 'react';
import { ColabRuntime } from '@abbas-colab-gpu/shared';
import { Shield, Cpu, Activity, Server, CheckCircle2, XCircle, Package, Languages } from 'lucide-react';

interface StatusCardsProps {
  authenticated: boolean;
  hasColabScope: boolean;
  t4Eligible: boolean;
  activeRuntime: ColabRuntime | null;
  runtimesCount: number;
  librariesInstalled: boolean;
  arabicEngineInstalled: boolean;
}

export const StatusCards: React.FC<StatusCardsProps> = ({
  authenticated,
  hasColabScope,
  t4Eligible,
  activeRuntime,
  runtimesCount,
  librariesInstalled,
  arabicEngineInstalled,
}) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
      {/* Card 1: Google Connection */}
      <div className={`${authenticated ? 'glass-card-emerald' : 'glass-card'} rounded-2xl p-4 md:p-5`}>
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-slate-400">حساب Google & OAuth</span>
          <div className={`p-2 rounded-xl ${authenticated ? 'bg-emerald-500/10 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
            <Shield className="w-5 h-5" />
          </div>
        </div>
        <div className="text-xl font-bold text-white mb-1">
          {authenticated ? (
            <span className="text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-5 h-5" /> متصل
            </span>
          ) : (
            <span className="text-slate-400 flex items-center gap-1.5">
              <XCircle className="w-5 h-5 text-rose-400" /> غير متصل
            </span>
          )}
        </div>
        <div className="text-xs text-slate-400">
          {authenticated
            ? hasColabScope
              ? 'صلاحية Colab الرسمية مفعلة'
              : 'صلاحية colaboratory مفقودة'
            : 'اضغط على زر ربط حساب Google للبدء'}
        </div>
      </div>

      {/* Card 2: GPU Eligibility */}
      <div className={`${t4Eligible ? 'glass-card-emerald' : 'glass-card'} rounded-2xl p-4 md:p-5`}>
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-slate-400">أهلية NVIDIA T4</span>
          <div className={`p-2 rounded-xl ${t4Eligible ? 'bg-emerald-500/10 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
            <Cpu className="w-5 h-5" />
          </div>
        </div>
        <div className="text-xl font-bold text-white mb-1">
          {t4Eligible ? (
            <span className="text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-5 h-5" /> متاح ومؤهل (Eligible)
            </span>
          ) : (
            <span className="text-amber-400 flex items-center gap-1.5">
              <Activity className="w-5 h-5" /> {authenticated ? 'غير متاح / فحص مطلوب' : 'في انتظار تسجيل الدخول'}
            </span>
          )}
        </div>
        <div className="text-xs text-slate-400 font-mono">
          variant: VARIANT_GPU | accelerator: T4
        </div>
      </div>

      {/* Card 3: Active Runtime */}
      <div className={`${activeRuntime ? 'glass-card-indigo' : 'glass-card'} rounded-2xl p-4 md:p-5`}>
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-slate-400">حالة بيئة العمل (Runtime)</span>
          <div className={`p-2 rounded-xl ${activeRuntime ? 'bg-indigo-500/10 text-indigo-400' : 'bg-slate-800 text-slate-400'}`}>
            <Server className="w-5 h-5" />
          </div>
        </div>
        <div className="text-xl font-bold text-white mb-1">
          {activeRuntime ? (
            <span className="text-indigo-400">{activeRuntime.state || 'RUNNING'}</span>
          ) : (
            <span className="text-slate-400">لا توجد بيئة نشطة</span>
          )}
        </div>
        <div className="text-xs text-slate-400 truncate font-mono" title={activeRuntime?.name || ''}>
          {activeRuntime?.name ? activeRuntime.name.split('/').pop() : 'جاهز للتخصيص'}
        </div>
      </div>

      {/* Card 4: Total Runtimes */}
      <div className="glass-card rounded-2xl p-4 md:p-5">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-slate-400">إجمالي البيئات النشطة</span>
          <div className="p-2 rounded-xl bg-slate-800 text-slate-400">
            <Activity className="w-5 h-5" />
          </div>
        </div>
        <div className="text-2xl font-bold text-white mb-1 font-mono">
          {runtimesCount}
        </div>
        <div className="text-xs text-slate-400">
          المطابقة لسياسة Colab لحساب المطور
        </div>
      </div>

      {/* Card 5: RVC / Voice Libraries */}
      <div className={`${librariesInstalled ? 'glass-card-emerald' : 'glass-card'} rounded-2xl p-4 md:p-5`}>
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-slate-400">مكتبات RVC والصوت</span>
          <div className={`p-2 rounded-xl ${librariesInstalled ? 'bg-emerald-500/10 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
            <Package className="w-5 h-5" />
          </div>
        </div>
        <div className="text-lg font-bold text-white mb-1">
          {librariesInstalled ? (
            <span className="text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-5 h-5 shrink-0" /> مثبتة
            </span>
          ) : (
            <span className="text-slate-400 flex items-center gap-1.5">
              <XCircle className="w-5 h-5 text-amber-400 shrink-0" /> غير مثبتة
            </span>
          )}
        </div>
        <div className="text-xs text-slate-400">
          Seed-VC &amp; RVC
        </div>
      </div>

      {/* Card 6: Arabic Engine */}
      <div className={`${arabicEngineInstalled ? 'glass-card-emerald' : 'glass-card'} rounded-2xl p-4 md:p-5`}>
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-slate-400">المحرك العربي</span>
          <div className={`p-2 rounded-xl ${arabicEngineInstalled ? 'bg-emerald-500/10 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
            <Languages className="w-5 h-5" />
          </div>
        </div>
        <div className="text-lg font-bold text-white mb-1">
          {arabicEngineInstalled ? (
            <span className="text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-5 h-5 shrink-0" /> مثبت
            </span>
          ) : (
            <span className="text-slate-400 flex items-center gap-1.5">
              <XCircle className="w-5 h-5 text-amber-400 shrink-0" /> غير مثبت
            </span>
          )}
        </div>
        <div className="text-xs text-slate-400">
          XTTS + Whisper
        </div>
      </div>
    </div>
  );
};
