import React, { useState, useRef, useCallback } from 'react';
import {
  Mic, Upload, Play, Download,
  Loader2, CheckCircle2, AlertTriangle, Settings,
  Music, Wand2, List, ChevronDown, ChevronUp
} from 'lucide-react';

// ─── API helpers ───────────────────────────────────────────────
const API_BASE = (import.meta as any).env?.VITE_API_BASE || '/api';

async function apiPost(path: string, body: any) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || data.error || 'خطأ في الخادم');
  return data;
}

async function apiGet(path: string) {
  const res = await fetch(`${API_BASE}${path}`, { credentials: 'include' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || data.error || 'خطأ في الخادم');
  return data;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(',')[1]); // strip data: prefix
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ─── Types ─────────────────────────────────────────────────────
interface VoiceModel {
  name: string;
  has_model: boolean;
  training_slices: number;
  model_file: string | null;
}

type TabId = 'setup' | 'train' | 'infer' | 'models';

// ─── Tab: Setup ────────────────────────────────────────────────
const SetupTab: React.FC<{ onLog: (m: string) => void }> = ({ onLog }) => {
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSetup = async () => {
    setLoading(true); setError(null);
    onLog('⏳ جاري تثبيت مكتبات RVC على T4 GPU… (قد يستغرق 3–5 دقائق)');
    try {
      const res = await apiPost('/voice/setup', {});
      if (res.success) { setDone(true); onLog('✅ تم تثبيت مكتبات RVC بنجاح!'); }
      else { setError(res.stdout || 'فشل التثبيت'); onLog(`❌ ${res.stdout}`); }
    } catch (e: any) { setError(e.message); onLog(`❌ ${e.message}`); }
    finally { setLoading(false); }
  };

  return (
    <div className="space-y-4">
      <p className="text-slate-400 text-sm">
        قبل الاستخدام، يجب تثبيت مكتبات <span className="text-indigo-400 font-mono">RVC / torchaudio / faiss-gpu</span> على بيئة Colab T4.
        هذه الخطوة تُنفَّذ مرة واحدة فقط لكل جلسة.
      </p>
      {done && (
        <div className="flex items-center gap-2 text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 p-3 rounded-xl">
          <CheckCircle2 className="w-4 h-4" />
          <span>المكتبات مثبتة وجاهزة على T4 GPU</span>
        </div>
      )}
      {error && (
        <div className="text-rose-400 bg-rose-500/10 border border-rose-500/20 p-3 rounded-xl text-sm">
          {error}
        </div>
      )}
      <button
        onClick={handleSetup} disabled={loading || done}
        className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-medium px-5 py-2.5 rounded-xl text-sm transition-all cursor-pointer disabled:cursor-not-allowed"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Settings className="w-4 h-4" />}
        {done ? 'تم التثبيت' : loading ? 'جاري التثبيت…' : 'تثبيت مكتبات RVC على T4'}
      </button>
    </div>
  );
};

// ─── Tab: Train ────────────────────────────────────────────────
const TrainTab: React.FC<{ onLog: (m: string) => void }> = ({ onLog }) => {
  const [modelName, setModelName] = useState('');
  const [epochs, setEpochs] = useState(100);
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<'idle' | 'uploading' | 'preprocessing' | 'training' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleTrain = async () => {
    if (!modelName.trim()) return setError('أدخل اسم النموذج');
    if (!file) return setError('اختر ملف صوتي للتدريب');
    setError(null);

    try {
      // 1. Upload
      setPhase('uploading'); setProgress(10);
      onLog(`📤 رفع ملف الصوت: ${file.name}`);
      const b64 = await fileToBase64(file);
      await apiPost('/voice/upload', { filename: file.name, base64: b64, purpose: 'train' });
      onLog(`✅ تم رفع ${file.name} إلى Colab`);

      // 2. Preprocess
      setPhase('preprocessing'); setProgress(25);
      onLog('🔧 معالجة الصوت وتقطيعه إلى شرائح…');
      const ppRes = await apiPost('/voice/preprocess', { modelName: modelName.trim() });
      onLog(`✅ تم تقطيع الصوت: ${ppRes.details?.slices || '?'} شريحة`);

      // 3. Train
      setPhase('training'); setProgress(30);
      onLog(`🚀 بدء تدريب نموذج "${modelName}" على T4 GPU…`);
      const trainRes = await apiPost('/voice/train', {
        modelName: modelName.trim(), epochs, batchSize: 8
      });

      if (trainRes.success) {
        setPhase('done'); setProgress(100);
        const loss = trainRes.finalStatus?.final_loss;
        onLog(`✅ اكتمل التدريب! النموذج: ${modelName}.pth | الخسارة النهائية: ${loss}`);
      } else {
        throw new Error(trainRes.stderr || 'فشل التدريب');
      }
    } catch (e: any) {
      setPhase('error');
      setError(e.message);
      onLog(`❌ خطأ في التدريب: ${e.message}`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-slate-400 mb-1">اسم النموذج</label>
          <input
            value={modelName} onChange={e => setModelName(e.target.value)}
            placeholder="مثال: صوت_أحمد"
            className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">عدد الـ Epochs</label>
          <input
            type="number" value={epochs} onChange={e => setEpochs(Number(e.target.value))}
            min={20} max={500} step={20}
            className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs text-slate-400 mb-1">ملف الصوت للتدريب (WAV / MP3 / M4A — 10 ثوانٍ حتى 10 دقائق)</label>
        <div
          onClick={() => fileRef.current?.click()}
          className="border-2 border-dashed border-slate-700 hover:border-indigo-500 rounded-xl p-6 text-center cursor-pointer transition-colors"
        >
          <Upload className="w-6 h-6 text-slate-500 mx-auto mb-2" />
          <p className="text-sm text-slate-400">{file ? file.name : 'اضغط لاختيار ملف صوتي'}</p>
          {file && <p className="text-xs text-slate-500 mt-1">{(file.size / 1024 / 1024).toFixed(1)} MB</p>}
        </div>
        <input ref={fileRef} type="file" accept=".wav,.mp3,.m4a,.ogg,.flac" className="hidden"
          onChange={e => setFile(e.target.files?.[0] || null)} />
      </div>

      {/* Progress bar */}
      {phase !== 'idle' && phase !== 'error' && (
        <div>
          <div className="flex justify-between text-xs text-slate-400 mb-1">
            <span>
              {phase === 'uploading' ? 'رفع الملف…' :
               phase === 'preprocessing' ? 'معالجة الصوت…' :
               phase === 'training' ? 'جاري التدريب على T4…' :
               phase === 'done' ? 'اكتمل التدريب!' : ''}
            </span>
            <span>{progress}%</span>
          </div>
          <div className="w-full bg-slate-800 rounded-full h-2">
            <div
              className={`h-2 rounded-full transition-all duration-500 ${phase === 'done' ? 'bg-emerald-500' : 'bg-indigo-500'}`}
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {error && <div className="text-rose-400 text-sm bg-rose-500/10 border border-rose-500/20 p-3 rounded-xl">{error}</div>}
      {phase === 'done' && (
        <div className="flex items-center gap-2 text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 p-3 rounded-xl">
          <CheckCircle2 className="w-4 h-4" />
          <span>تم تدريب نموذج <strong>{modelName}</strong> بنجاح على T4 GPU!</span>
        </div>
      )}

      <button
        onClick={handleTrain}
        disabled={phase !== 'idle' && phase !== 'error' && phase !== 'done'}
        className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-medium px-5 py-2.5 rounded-xl text-sm transition-all cursor-pointer disabled:cursor-not-allowed"
      >
        {phase === 'training' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mic className="w-4 h-4" />}
        {phase === 'training' ? 'جاري التدريب…' : phase === 'done' ? 'تدريب نموذج جديد' : 'بدء التدريب'}
      </button>
    </div>
  );
};

// ─── Tab: Infer ────────────────────────────────────────────────
const InferTab: React.FC<{ models: VoiceModel[]; onLog: (m: string) => void }> = ({ models, onLog }) => {
  const [selectedModel, setSelectedModel] = useState('');
  const [pitch, setPitch] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [audioB64, setAudioB64] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleInfer = async () => {
    if (!selectedModel) return setError('اختر نموذجاً');
    if (!file) return setError('اختر ملف صوت مصدر');
    setError(null); setLoading(true); setAudioB64(null);
    onLog(`🎤 تحويل الصوت بنموذج "${selectedModel}" على T4 GPU…`);
    try {
      const b64 = await fileToBase64(file);
      const res = await apiPost('/voice/infer', {
        modelName: selectedModel, inputBase64: b64,
        inputFilename: file.name, pitch,
      });
      setAudioB64(res.audioBase64);
      onLog(`✅ تم تحويل الصوت! الحجم: ${res.fileSizeKb} KB`);
    } catch (e: any) {
      setError(e.message);
      onLog(`❌ ${e.message}`);
    } finally { setLoading(false); }
  };

  const downloadAudio = () => {
    if (!audioB64) return;
    const link = document.createElement('a');
    link.href = `data:audio/wav;base64,${audioB64}`;
    link.download = `converted_${selectedModel}.wav`;
    link.click();
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-slate-400 mb-1">اختر النموذج المدرّب</label>
          <select
            value={selectedModel} onChange={e => setSelectedModel(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
          >
            <option value="">— اختر نموذجاً —</option>
            {models.filter(m => m.has_model).map(m => (
              <option key={m.name} value={m.name}>{m.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">تعديل الطبقة الصوتية (Pitch): {pitch > 0 ? `+${pitch}` : pitch} نصف نغمة</label>
          <input
            type="range" min={-12} max={12} value={pitch}
            onChange={e => setPitch(Number(e.target.value))}
            className="w-full accent-indigo-500"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs text-slate-400 mb-1">ملف الصوت المصدر (WAV / MP3)</label>
        <div
          onClick={() => fileRef.current?.click()}
          className="border-2 border-dashed border-slate-700 hover:border-indigo-500 rounded-xl p-6 text-center cursor-pointer transition-colors"
        >
          <Music className="w-6 h-6 text-slate-500 mx-auto mb-2" />
          <p className="text-sm text-slate-400">{file ? file.name : 'اضغط لاختيار ملف صوتي'}</p>
        </div>
        <input ref={fileRef} type="file" accept=".wav,.mp3,.m4a,.ogg" className="hidden"
          onChange={e => setFile(e.target.files?.[0] || null)} />
      </div>

      {audioB64 && (
        <div className="bg-slate-800 border border-emerald-500/20 rounded-xl p-4 space-y-3">
          <p className="text-emerald-400 text-sm font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> الصوت المحاكى جاهز للاستماع والتنزيل
          </p>
          <audio controls className="w-full" src={`data:audio/wav;base64,${audioB64}`} />
          <button onClick={downloadAudio}
            className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white px-4 py-2 rounded-xl text-sm transition-all cursor-pointer"
          >
            <Download className="w-4 h-4" /> تنزيل الصوت المحاكى
          </button>
        </div>
      )}

      {error && <div className="text-rose-400 text-sm bg-rose-500/10 border border-rose-500/20 p-3 rounded-xl">{error}</div>}

      <button onClick={handleInfer} disabled={loading}
        className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-medium px-5 py-2.5 rounded-xl text-sm transition-all cursor-pointer disabled:cursor-not-allowed"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
        {loading ? 'جاري تحويل الصوت…' : 'تحويل الصوت بالنموذج'}
      </button>
    </div>
  );
};

// ─── Tab: Models ───────────────────────────────────────────────
const ModelsTab: React.FC<{ onLog: (m: string) => void }> = ({ onLog }) => {
  const [models, setModels] = useState<VoiceModel[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      const res = await apiGet('/voice/models');
      setModels(res.models || []);
      onLog(`📋 عُثر على ${res.models?.length || 0} نموذج`);
    } catch (e: any) { onLog(`❌ ${e.message}`); }
    finally { setLoading(false); }
  };

  return (
    <div className="space-y-4">
      <button onClick={refresh} disabled={loading}
        className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white px-4 py-2 rounded-xl text-sm cursor-pointer transition-all"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <List className="w-4 h-4" />}
        تحديث قائمة النماذج
      </button>

      {models.length === 0 && !loading && (
        <p className="text-slate-500 text-sm text-center py-6">لا توجد نماذج مدرّبة بعد</p>
      )}

      <div className="space-y-2">
        {models.map(m => (
          <div key={m.name} className="bg-slate-800 border border-slate-700 rounded-xl p-4 flex items-center justify-between">
            <div>
              <p className="text-white font-medium">{m.name}</p>
              <p className="text-xs text-slate-400 mt-0.5">
                {m.has_model ? `✅ نموذج: ${m.model_file}` : '⏳ لم يكتمل التدريب'}
                {' · '}{m.training_slices} شريحة تدريب
              </p>
            </div>
            {m.has_model && <CheckCircle2 className="w-5 h-5 text-emerald-400" />}
          </div>
        ))}
      </div>
    </div>
  );
};

// ─── Main VoiceStudio component ────────────────────────────────
interface VoiceStudioProps {
  authenticated: boolean;
  hasRuntime: boolean;
}

export const VoiceStudio: React.FC<VoiceStudioProps> = ({ authenticated, hasRuntime }) => {
  const [activeTab, setActiveTab] = useState<TabId>('setup');
  const [models] = useState<VoiceModel[]>([]);
  const [consoleLogs, setConsoleLogs] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState(false);

  const appendLog = useCallback((msg: string) => {
    const ts = new Date().toLocaleTimeString('ar-SA');
    setConsoleLogs(prev => [...prev.slice(-199), `[${ts}] ${msg}`]);
  }, []);

  if (!authenticated || !hasRuntime) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
        <h2 className="text-lg font-bold text-white flex items-center gap-2 mb-3">
          <Mic className="w-5 h-5 text-indigo-400" /> استوديو محاكاة الأصوات (Voice Studio)
        </h2>
        <div className="flex items-center gap-2 text-amber-400 bg-amber-500/10 border border-amber-500/20 p-3 rounded-xl text-sm">
          <AlertTriangle className="w-4 h-4" />
          {!authenticated ? 'يرجى ربط حساب Google أولاً.' : 'يرجى تخصيص بيئة T4 GPU أولاً.'}
        </div>
      </div>
    );
  }

  const tabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: 'setup', label: 'الإعداد', icon: <Settings className="w-4 h-4" /> },
    { id: 'train', label: 'تدريب نموذج', icon: <Mic className="w-4 h-4" /> },
    { id: 'infer', label: 'محاكاة الصوت', icon: <Wand2 className="w-4 h-4" /> },
    { id: 'models', label: 'النماذج', icon: <List className="w-4 h-4" /> },
  ];

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between p-5 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Mic className="w-5 h-5 text-indigo-400" />
            استوديو محاكاة الأصوات — RVC على T4 GPU
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            رفع أصوات، تدريب نماذج، ومحاكاة أي صوت مباشرةً من داخل بيئة Colab T4
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-800">
        {tabs.map(t => (
          <button key={t.id} onClick={() => setActiveTab(t.id)}
            className={`flex items-center gap-1.5 px-4 py-3 text-sm font-medium transition-colors cursor-pointer
              ${activeTab === t.id
                ? 'text-indigo-400 border-b-2 border-indigo-500 bg-indigo-500/5'
                : 'text-slate-400 hover:text-white'}`}
          >
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="p-5">
        {activeTab === 'setup' && <SetupTab onLog={appendLog} />}
        {activeTab === 'train' && <TrainTab onLog={appendLog} />}
        {activeTab === 'infer' && <InferTab models={models} onLog={appendLog} />}
        {activeTab === 'models' && <ModelsTab onLog={appendLog} />}
      </div>

      {/* Voice Console */}
      <div className="border-t border-slate-800">
        <button onClick={() => setCollapsed(c => !c)}
          className="w-full flex items-center justify-between px-5 py-3 text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Play className="w-3.5 h-3.5" /> سجل Voice Studio
          </span>
          {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
        </button>
        {!collapsed && (
          <div className="bg-slate-950 font-mono text-xs h-36 overflow-y-auto p-3 space-y-0.5" dir="ltr">
            {consoleLogs.length === 0
              ? <span className="text-slate-600">// سجل Voice Studio فارغ</span>
              : consoleLogs.map((l, i) => (
                <div key={i} className={`${l.includes('❌') ? 'text-rose-400' : l.includes('✅') ? 'text-emerald-400' : 'text-slate-300'}`}>
                  {l}
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
};
