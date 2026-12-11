import React, { useState } from 'react';
import { Terminal, CheckCircle2, AlertCircle, Cpu, ChevronDown } from 'lucide-react';
import { GPUVerificationResult } from '@abbas-colab-gpu/shared';

interface ExecutionConsoleProps {
  logs: string[];
  gpuResult: GPUVerificationResult | null;
  error: string | null;
}

export const ExecutionConsole: React.FC<ExecutionConsoleProps> = ({
  logs,
  gpuResult,
  error,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <div className={`glass-card rounded-2xl overflow-hidden flex flex-col transition-all ${open ? 'h-[460px]' : 'h-auto'}`}>
      {/* Console Header */}
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="execution-console-content"
        className="w-full bg-slate-950 px-5 py-3 border-b border-slate-800 flex items-center justify-between text-right cursor-pointer"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
          <Terminal className="w-4 h-4 text-emerald-400" />
          <span>وحدة السجل وتنفيذ Jupyter</span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            متصل
          </span>
        </div>

        <ChevronDown className={`w-5 h-5 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div id="execution-console-content" className="flex flex-col flex-1 min-h-0">
          {gpuResult && (
            <div className="flex items-center gap-2 px-5 py-2 border-b border-slate-800">
              {gpuResult.verified ? (
                <span className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <CheckCircle2 className="w-3.5 h-3.5" /> تم تأكيد بطاقة NVIDIA T4 بنجاح
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20">
                  <AlertCircle className="w-3.5 h-3.5" /> فشل التحقق من T4
                </span>
              )}
            </div>
          )}

          {gpuResult && gpuResult.verified && (
            <div className="bg-emerald-950/30 border-b border-emerald-900/40 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    <Cpu className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-emerald-300">
                      {gpuResult.gpu_name || 'NVIDIA Tesla T4'}
                    </div>
                    <div className="text-xs text-emerald-400/80 font-mono">
                      CUDA: متوفر | الذاكرة: {gpuResult.gpu_memory_gb} GB VRAM
                    </div>
                  </div>
                </div>
                <div className="text-xs bg-emerald-500/20 text-emerald-300 px-3 py-1 rounded-lg font-mono">
                  REAL DEVICE CONFIRMED
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="bg-rose-950/30 border-b border-rose-900/40 p-3 text-xs text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="font-mono break-all">{error}</div>
            </div>
          )}

          <div className="flex-1 p-4 bg-slate-950 overflow-y-auto font-mono text-xs text-slate-300 space-y-1">
            {logs.length === 0 ? (
              <div className="text-slate-600 italic select-none">
                # في انتظار بدء الاتصال أو تنفيذ الأوامر عبر Jupyter WebSocket...
              </div>
            ) : (
              logs.map((log, index) => (
                <div key={index} className="leading-relaxed whitespace-pre-wrap">
                  {log}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
