import React from 'react';
import { ColabRuntimeSpecsResponse } from '@abbas-colab-gpu/shared';
import { Check, X, ShieldCheck } from 'lucide-react';

interface SpecsViewerProps {
  specsData: ColabRuntimeSpecsResponse | null;
}

export const SpecsViewer: React.FC<SpecsViewerProps> = ({ specsData }) => {
  if (!specsData) return null;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-sm">
      <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-800">
        <div>
          <h3 className="text-md font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            استجابة Google Colab الرسمية (GET /v1beta/runtimespecs)
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            المواصفات المسترجعة مباشرة من واجهة برمجة تطبيقات Google الرسمية
          </p>
        </div>

        <div className="text-xs">
          {specsData.t4Eligible ? (
            <span className="text-emerald-400 font-semibold bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-lg">
              T4 متاح ومؤهل للاستخدام
            </span>
          ) : (
            <span className="text-rose-400 font-semibold bg-rose-500/10 border border-rose-500/20 px-2.5 py-1 rounded-lg">
              T4 غير متاح حالياً للحساب
            </span>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="pb-2 font-medium">الاسم / المعرف</th>
              <th className="pb-2 font-medium">النوع (Variant)</th>
              <th className="pb-2 font-medium">المعالج (Accelerator)</th>
              <th className="pb-2 font-medium">الأهلية (Eligible)</th>
              <th className="pb-2 font-medium">السبب إن وجد</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 font-mono">
            {specsData.specs.map((spec, idx) => {
              const isT4 = (spec.accelerator?.toUpperCase().includes('T4') || spec.name?.includes('t4')) && spec.variant === 'VARIANT_GPU';
              return (
                <tr
                  key={idx}
                  className={`hover:bg-slate-800/30 transition-colors ${
                    isT4 ? 'bg-emerald-500/5 font-semibold text-emerald-300' : 'text-slate-300'
                  }`}
                >
                  <td className="py-2.5 pr-2">{spec.displayName || spec.name}</td>
                  <td className="py-2.5">{spec.variant || 'N/A'}</td>
                  <td className="py-2.5">
                    {spec.accelerator || 'CPU'}
                    {isT4 && <span className="mr-1.5 text-[10px] bg-emerald-500/20 px-1.5 py-0.5 rounded text-emerald-400">TARGET</span>}
                  </td>
                  <td className="py-2.5">
                    {spec.eligible ? (
                      <span className="text-emerald-400 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> نعم (Eligible)
                      </span>
                    ) : (
                      <span className="text-rose-400 flex items-center gap-1">
                        <X className="w-3.5 h-3.5" /> لا
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 text-slate-400">{spec.ineligibilityReason || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {Boolean(specsData.raw) && (
        <details className="mt-4 pt-3 border-t border-slate-800">
          <summary className="text-xs text-slate-400 cursor-pointer hover:text-slate-200">
            عرض الاستجابة الخام من Google (Raw JSON)
          </summary>
          <pre className="mt-2 p-3 bg-slate-950 rounded-xl text-xs text-slate-300 overflow-x-auto max-h-64">
            {JSON.stringify(specsData.raw, null, 2)}
          </pre>
        </details>
      )}
    </div>
  );
};
