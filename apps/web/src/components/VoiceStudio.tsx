import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  Mic, Upload, Play, Download,
  Loader2, CheckCircle2, AlertTriangle,
  Music, Wand2, List, ChevronDown, ChevronUp,
  HardDrive, FolderOpen, Trash2, ExternalLink, Square, Type, Volume2
} from 'lucide-react';

// ─── API helpers ───────────────────────────────────────────────
const API_BASE = (import.meta as any).env?.VITE_API_BASE || '/api';

async function apiPost(path: string, body: any, runtimeName?: string, onRuntimeLost?: () => void, signal?: AbortSignal) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (runtimeName) headers['X-Colab-Runtime-Name'] = runtimeName;
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST', credentials: 'include',
    headers,
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json();
  if (!res.ok) {
    if (String(data.message || '').includes('NO_ACTIVE_RUNTIME')) onRuntimeLost?.();
    throw new Error(data.message || data.error || 'خطأ في الخادم');
  }
  return data;
}

async function apiGet(path: string, runtimeName?: string, onRuntimeLost?: () => void) {
  const headers: Record<string, string> = {};
  if (runtimeName) headers['X-Colab-Runtime-Name'] = runtimeName;
  const res = await fetch(`${API_BASE}${path}`, { credentials: 'include', headers });
  const data = await res.json();
  if (!res.ok) {
    if (String(data.message || '').includes('NO_ACTIVE_RUNTIME')) onRuntimeLost?.();
    throw new Error(data.message || data.error || 'خطأ في الخادم');
  }
  return data;
}

async function apiDelete(path: string) {
  const res = await fetch(`${API_BASE}${path}`, { method: 'DELETE', credentials: 'include' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || data.error || 'خطأ في الخادم');
  return data;
}

/** Poll live Colab job logs and stream them into the UI log (returns a stop fn). */
function pollJobLogs(jobId: string, onLog: (m: string) => void, intervalMs = 3000) {
  let since = 0;
  const timer = setInterval(async () => {
    try {
      const st = await apiGet(`/voice/job-logs?jobId=${jobId}&since=${since}`);
      for (const e of st.entries || []) {
        since = e.seq;
        const txt = String(e.text || '').trim();
        if (!txt) continue;
        if (txt.startsWith('{')) {
          try {
            const j = JSON.parse(txt);
            if (j.progress) onLog(`⚙️ ${j.progress}`);
            else if (j.status === 'training_progress') onLog(`⚙️ التدريب: ${j.progress_pct}% — epoch ${j.epoch}/${j.total_epochs}`);
            else if (j.status === 'training_complete') onLog('⚙️ اكتملت حلقة التدريب في Colab — حفظ النموذج…');
          } catch {}
        } else if (e.type === 'stdout' || e.type === 'stderr' || e.type === 'error') {
          onLog(`⚙️ ${txt.slice(0, 300)}`);
        }
      }
    } catch {}
  }, intervalMs);
  return () => clearInterval(timer);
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
  in_colab?: boolean;
  in_drive?: boolean;
  drive_file_id?: string;
}

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
}

type TabId = 'train' | 'infer' | 'models' | 'drive';

const TRAINING_READING_SCRIPTS = [
  'أهلاً وسهلاً بكم. في هذا التسجيل سنتحدث عن قدرة الإنسان على التعبير بالكلام، وكيف تطورت التقنيات الحديثة حتى أصبحت الأجهزة قادرة على فهم أصواتنا ونطق الكلمات بصوت واضح وجميل. إن الصوت البشري يحمل في طياته المشاعر والأفكار، فبه نتواصل مع الآخرين ونروي القصص ونعلّم الأجيال القراءة والكتابة. وقد بذل العلماء جهداً عظيماً في دراسة مخارج الحروف وصفات الأصوات، حتى استطاعوا بناء أنظمة تحاكي النطق الطبيعي بدقة عالية. ومع ذلك يبقى الصوت الإنساني الصادق أعمق أثراً، لأنه يحمل نبرة صاحبه وإحساسه وصدقه. لذلك إذا أردت أن يكون تسجيلك واضحاً ومؤثراً، فاقرأ ببطء وهدوء، وخذ نفساً عميقاً بين الجمل، وانطق كل حرف من مخرجه الصحيح، ولا تستعجل الكلمات مهما كان الموضوع طويلاً. خذ مثلاً هذه الجملة الغنية بالحروف: ذهب القاضي إلى السوق ظهر يوم الخميس، واشترى خبزاً وجبناً وقهوة عربية أصيلة، ثم عاد إلى بيته فرحاً مسروراً. وتأمل أيضاً: في شهر شعبان زار خالد مزرعة عمه في ضواحي المدينة، وقطف العنب والتين، وتذوّق العسل الحر من خلايا النحل. إن التدريب المستمر على قراءة جمل متنوعة كهذه يقوّي اللسان ويصقل النطق ويجعل الصوت أكثر وضوحاً وجاذبية مع كل يوم جديد.',
  'كان في قرية صغيرة على ضفة النهر رجل عجوز يُدعى حافظ، يعمل نجّاراً ماهراً منذ شبابه. كل صباح كان يخرج إلى ورشته الصغيرة، فيشعل النار ويُعدّ القهوة، ثم يبدأ عمله بلا كلل ولا ملل. ذات يوم جاءه شاب طموح يطلب أن يتعلّم المهنة، فقال له الحافظ: يا بُنيّ، إن العمل الجيد يحتاج صبراً ودقة، فلا تستعجل النتيجة، ولا تغضب إن أخطأت مرة أو مرتين. تعلّم الشاب شيئاً فشيئاً، وكان يصغي لنصائح شيخه كل يوم، حتى أصبح صانعاً ماهراً يثق به أهل القرية جميعاً. وفي نهاية كل أسبوع كان الحافظ يجمع تلاميذه حوله ويقول: العلم نور، والعمل شرف، ومن جدّ وجد، ومن زرع حصد. وهكذا مضت السنين، وكبُر الشاب وأصبح أستاذاً للنجارة يعلّم غيره ما تعلّمه من قبل، ويذكر شيخه بالخير والدعاء في كل مجلس. إنها قصة بسيطة، لكنها تحمل حكمة عظيمة: أن النجاح الحقيقي ثمرة الصبر والاستمرار والإخلاص في العمل، مهما كانت الظروف صعبة أو الطريق طويلاً.',
  'في ساعة مبكرة من صباح يوم صيفي نقي، وقفنا على شاطئ البحر نراقب الشمس وهي تصعد من الأفق البعيد. كانت الأمواج تتهادى بلطف نحو الرمال الذهبية، ونسيم البحر العليل يداعب الوجوه ويملأ الصدور برائحة الملح والياسمين. نظر صديقي خالد إلى الأفق وقال مندهشاً: ما أجمل هذا المنظر! وما أرقّ هذا الهدوء! حقاً إن الطبيعة مدرسة عظيمة لمن يتأملها بصدق. ثم أخذنا نمشي صوب المنارة القديمة التي ترشد السفن في الظلام، وتحدّثنا عن البحّارة الذين يعبرون المحيطات بحثاً عن الرزق والمغامرة. كم من قصص عجيبة تخفيها الأعماق! وكم من أسرار لم تكتشفها بعد سُفن العلماء والغوّاصين! عند الظهيرة جلسنا تحت ظل نخلة عالية، نأكل تمراً وخيراً وفيراً، ونشرب ماءً بارداً عذباً. قال والدي وهو يبتسم: يا أبنائي، اشكروا النعم التي حولكم، فالصحة والوقت والعائلة أثمن ما يملك الإنسان في هذه الحياة الدنيا.',
  'إليكم نشرة أخبار الصباح من إذاعتنا المحلية. أولاً: أعلنت وزارة التربية والتعليم عن خطة جديدة لتطوير المناهج الدراسية في جميع المراحل، مؤكدة أن الهدف هو بناء جيل مثقّف واعٍ قادر على التفكير والإبداع. ثانياً: حقق فريق من الباحثين في جامعة العلوم تقدماً ملحوظاً في مجال الطاقة الشمسية، إذ طوّروا ألواحاً أكثر كفاءة وأقلّ كلفة يمكن لها أن تنير القرى النائية. ثالثاً: فاز متنافسون من بلادنا في مسابقة دولية للقراءة العربية، وحصدوا جوائز قيّمة وشهادات تقدير عالمية. وفي الشأن الرياضي، يستعد منتخبنا الوطني لمواجهة مهمة مساء الجمعة القادم، والجماهير تأمل الفوز والتأهّل. ختاماً ننصح مستمعينا الأعزاء باغتنام أوقاتهم في القراءة والمطالعة النافعة، فالعلم نور يهدي العقول، والكلمة الطيبة صدقة يبقى أثرها في النفوس زمناً طويلاً. شكراً لحسن استماعكم، وإلى اللقاء في نشرة أخرى بإذن الله تعالى.',
];

// ─── Tab: Train ────────────────────────────────────────────────
const TrainTab: React.FC<{
  onLog: (m: string) => void;
  onTrained: () => Promise<void>;
  initialModelName?: string;
  initialResume?: boolean;
}> = ({ onLog, onTrained, initialModelName = '', initialResume = false }) => {
  const [sourceMode, setSourceMode] = useState<'local' | 'mic' | 'drive'>('local');
  const [modelName, setModelName] = useState(initialModelName);
  const [resumeExisting, setResumeExisting] = useState(initialResume);
  const [epochs, setEpochs] = useState(100);
  const [file, setFile] = useState<File | null>(null);
  const [scriptIndex, setScriptIndex] = useState(0);
  const [readingText, setReadingText] = useState(TRAINING_READING_SCRIPTS[0]);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micPreviewUrl, setMicPreviewUrl] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [driveFolders, setDriveFolders] = useState<{ id: string; name: string }[]>([]);
  const [driveFolderInput, setDriveFolderInput] = useState('');
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'uploading' | 'preprocessing' | 'training' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialModelName) setModelName(initialModelName);
    setResumeExisting(initialResume);
  }, [initialModelName, initialResume]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (micPreviewUrl) URL.revokeObjectURL(micPreviewUrl);
    };
  }, [micPreviewUrl]);

  const startTrainRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/ogg';
      const recorder = new MediaRecorder(stream, { mimeType });
      recordChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const ext = mimeType.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(recordChunksRef.current, { type: mimeType });
        const recordedFile = new File([blob], `mic_train_${Date.now()}.${ext}`, { type: mimeType });
        setFile(recordedFile);
        if (micPreviewUrl) URL.revokeObjectURL(micPreviewUrl);
        setMicPreviewUrl(URL.createObjectURL(blob));
        onLog(`🎙️ تم تسجيل صوت التدريب بنجاح (${recordedFile.name})`);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch (e: any) {
      setError('تعذر الوصول إلى المايكروفون — يرجى السماح بصلاحية المايك في المتصفح.');
      onLog(`❌ خطأ المايكروفون: ${e.message}`);
    }
  };

  const stopTrainRecording = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const cycleReadingScript = () => {
    const next = (scriptIndex + 1) % TRAINING_READING_SCRIPTS.length;
    setScriptIndex(next);
    setReadingText(TRAINING_READING_SCRIPTS[next]);
  };

  const fetchDriveFolders = async () => {
    setLoadingFolders(true);
    try {
      const res = await apiGet('/drive/folders');
      setDriveFolders(res.folders || []);
    } catch (e: any) {
      onLog(`⚠️ تعذر جلب مجلدات Drive: ${e.message}`);
    } finally {
      setLoadingFolders(false);
    }
  };

  const handleModeSwitch = (mode: 'local' | 'mic' | 'drive') => {
    setSourceMode(mode);
    setError(null);
    if (mode === 'drive' && driveFolders.length === 0) {
      fetchDriveFolders();
    }
  };

  const handleTrain = async () => {
    const cleanModelName = modelName.trim();
    if (!cleanModelName) return setError('أدخل اسم النموذج');
    if (sourceMode === 'local' && !file) return setError('اختر ملف صوتي للتدريب');
    if (sourceMode === 'mic' && !file) return setError('قم بتسجيل صوتك أولاً بقراءة النص الظاهر ثم إيقاف التسجيل');
    if (sourceMode === 'drive' && !driveFolderInput.trim()) return setError('اختر مجلداً أو أدخل مسار/رابط مجلد Google Drive');
    setError(null);
    const jobId = `train-${Date.now()}`;
    let stopPolling: (() => void) | undefined;

    try {
      // 1. Prepare audio in Colab + Drive
      setPhase('uploading'); setProgress(10);
      stopPolling = pollJobLogs(jobId, onLog);

      if ((sourceMode === 'local' || sourceMode === 'mic') && file) {
        onLog(`📤 رفع ${sourceMode === 'mic' ? 'التسجيل الصوتي' : 'الملف المحلي'} "${file.name}" إلى Colab وحفظه في Google Drive/${cleanModelName}…`);
        const b64 = await fileToBase64(file);
        const upRes = await apiPost('/voice/upload', {
          filename: file.name,
          base64: b64,
          purpose: 'train',
          saveToDrive: true,
          modelName: cleanModelName,
          mimeType: file.type || 'audio/wav',
          jobId,
        });
        if (!upRes.success) {
          throw new Error(upRes.message || 'فشل رفع الملف إلى Colab');
        }
        onLog(`✅ تم رفع ${file.name} إلى Colab`);
        if (upRes.driveSaved) {
          onLog(`✅ تم حفظ "${file.name}" في Google Drive داخل abbas-colab-gpu/${cleanModelName}`);
        } else if (upRes.driveError) {
          onLog(`⚠️ تعذر الحفظ في Google Drive (${upRes.driveError})`);
        }
      } else {
        onLog(`☁️ جاري سحب الملفات الصوتية من مجلد Drive "${driveFolderInput.trim()}" إلى Colab…`);
        const loadRes = await apiPost('/drive/load-folder-to-colab', {
          folderIdOrPath: driveFolderInput.trim(),
          clearDataset: true,
        });
        onLog(`✅ تم تحميل ${loadRes.loadedCount} ملف صوتي من Google Drive إلى Colab`);
      }

      // 2. Preprocess
      setPhase('preprocessing'); setProgress(25);
      onLog('🔧 معالجة الصوت وتقطيعه إلى شرائح…');
      const ppRes = await apiPost('/voice/preprocess', { modelName: cleanModelName, jobId });
      if (!ppRes.success || !ppRes.details?.slices) {
        if (ppRes.stdout) onLog(`📄 مخرجات المعالجة:\n${ppRes.stdout}`);
        throw new Error(ppRes.stderr || 'فشلت معالجة الصوت أو لم يتم العثور على شرائح صالحة (تأكد أن مدة الصوت > ثانيتين)');
      }
      onLog(`✅ تم تقطيع الصوت: ${ppRes.details.slices} شريحة`);

      // 3. Train
      setPhase('training'); setProgress(30);
      onLog(`🚀 بدء تدريب نموذج "${cleanModelName}" على T4 GPU…`);
      const trainRes = await apiPost('/voice/train', {
        modelName: cleanModelName, epochs, batchSize: 8, resumeFromExisting: resumeExisting, jobId
      });

      if (trainRes.success) {
        setPhase('done'); setProgress(100);
        const loss = trainRes.finalStatus?.final_loss;
        onLog(`✅ اكتمل التدريب! النموذج: ${cleanModelName}.pth | الخسارة النهائية: ${loss}`);
        if (trainRes.driveSaved) {
          onLog(`☁️ تم حفظ النموذج المدرّب تلقائياً في Google Drive (${trainRes.driveFolder}/${cleanModelName}.pth)`);
        } else if (trainRes.driveError) {
          onLog(`⚠️ تعذر الحفظ التلقائي للنموذج في Drive: ${trainRes.driveError}`);
        }
        await onTrained();
      } else {
        throw new Error(trainRes.finalStatus?.error || trainRes.stderr || 'فشل التدريب');
      }
    } catch (e: any) {
      setPhase('error');
      setError(e.message);
      onLog(`❌ خطأ في التدريب: ${e.message}`);
    } finally {
      stopPolling?.();
    }
  };

  return (
    <div className="space-y-4">
      {/* Training Source Toggle */}
      <div>
        <label className="block text-xs text-slate-400 mb-2">مصدر الصوت للتدريب</label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => handleModeSwitch('local')}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border transition-all cursor-pointer ${
              sourceMode === 'local'
                ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300'
                : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Upload className="w-4 h-4" />
            رفع ملف محلي
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('mic')}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border transition-all cursor-pointer ${
              sourceMode === 'mic'
                ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300'
                : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Mic className="w-4 h-4" />
            التسجيل الصوتي (نص مقروء)
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('drive')}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border transition-all cursor-pointer ${
              sourceMode === 'drive'
                ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300'
                : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <FolderOpen className="w-4 h-4" />
            من مجلد في Google Drive
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-slate-400 mb-1">اسم النموذج (سيُستخدم أيضاً كاسم مجلد في Drive)</label>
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

      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={resumeExisting}
          onChange={e => setResumeExisting(e.target.checked)}
          className="rounded border-slate-600 bg-slate-800 accent-indigo-500"
        />
        تطوير / استكمال التدريب على أوزان النموذج المحفوظ مسبقاً (إذا وُجد بنفس الاسم في Drive أو Colab)
      </label>

      <p className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2 leading-relaxed">
        💡 لنطق عربي واضح: ارفع صوتاً واحداً نظيفاً لمدة <strong>3-5 دقائق</strong> (جملاً متنوعة تشمل كل الحروف). المقاطع القصيرة جداً (15 ثانية) تنتج مرجعاً صوتياً ضعيفاً ونطقاً مشوهاً.
      </p>

      {sourceMode === 'local' ? (
        <div>
          <label className="block text-xs text-slate-400 mb-1">ملف الصوت للتدريب (WAV / MP3 / M4A — يُفضّل 3-5 دقائق بصوت واحد واضح، بلا موسيقى أو صدى)</label>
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
      ) : sourceMode === 'mic' ? (
        <div className="space-y-3 bg-slate-800/50 border border-indigo-500/30 rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium text-white">اقرأ بصوت واضح لمدة 1-3 دقائق أثناء التسجيل (كلما طال التسجيل كان المرجع الصوتي والنطق أفضل)</p>
              <p className="text-xs text-slate-400 mt-0.5">يمكنك تعديل النص أو تغييره قبل بدء التسجيل</p>
            </div>
            <button
              type="button"
              onClick={cycleReadingScript}
              className="text-xs text-indigo-300 hover:text-white bg-indigo-500/10 border border-indigo-500/30 px-3 py-1.5 rounded-lg cursor-pointer transition-all"
            >
              تغيير النص المقترح
            </button>
          </div>

          <textarea
            rows={10}
            value={readingText}
            onChange={e => setReadingText(e.target.value)}
            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-sm text-slate-100 leading-relaxed focus:outline-none focus:border-indigo-500"
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {!isRecording ? (
              <button
                type="button"
                onClick={startTrainRecording}
                className="flex items-center gap-2 bg-rose-600 hover:bg-rose-500 text-white px-4 py-2 rounded-xl text-sm font-medium cursor-pointer transition-all"
              >
                <Mic className="w-4 h-4" /> بدء التسجيل الصوتي
              </button>
            ) : (
              <button
                type="button"
                onClick={stopTrainRecording}
                className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-rose-300 border border-rose-500/40 px-4 py-2 rounded-xl text-sm font-medium cursor-pointer animate-pulse"
              >
                <Square className="w-4 h-4 fill-current" /> إيقاف التسجيل ({String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:{String(recordSeconds % 60).padStart(2, '0')})
              </button>
            )}
            {file && !isRecording && (
              <span className="text-xs text-emerald-400">
                ✅ جاهز للتدريب: {file.name} ({(file.size / 1024).toFixed(0)} KB)
              </span>
            )}
          </div>

          {micPreviewUrl && file && (
            <div className="space-y-1.5 pt-2 border-t border-slate-700">
              <p className="text-xs text-slate-300">استمع لتسجيلك قبل بدء التدريب:</p>
              <audio controls className="w-full" src={micPreviewUrl} />
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 bg-slate-800/50 border border-slate-700 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2">
            <label className="block text-xs text-slate-300">اختر مجلداً من <span className="font-mono text-indigo-300">abbas-colab-gpu</span> أو أدخل رابط/معرّف المجلد</label>
            <button
              type="button"
              onClick={fetchDriveFolders}
              disabled={loadingFolders}
              className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1 cursor-pointer"
            >
              {loadingFolders && <Loader2 className="w-3 h-3 animate-spin" />}
              تحديث المجلدات
            </button>
          </div>
          {driveFolders.length > 0 && (
            <select
              value={driveFolders.some(f => f.id === driveFolderInput) ? driveFolderInput : ''}
              onChange={e => {
                const f = driveFolders.find(item => item.id === e.target.value);
                if (f) {
                  setDriveFolderInput(f.id);
                  if (!modelName.trim()) setModelName(f.name);
                }
              }}
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
            >
              <option value="">— اختر مجلداً موجوداً داخل abbas-colab-gpu —</option>
              {driveFolders.map(f => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
          )}
          <input
            value={driveFolderInput}
            onChange={e => setDriveFolderInput(e.target.value)}
            placeholder="أو الصق رابط مجلد Google Drive أو اسمه أو معرّف المجلد (Folder ID)"
            className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            dir="ltr"
          />
        </div>
      )}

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
const InferTab: React.FC<{
  models: VoiceModel[];
  initialModel?: string;
  onRefreshModels: () => Promise<void>;
  onLog: (m: string) => void;
}> = ({ models, initialModel = '', onRefreshModels, onLog }) => {
  const [selectedModel, setSelectedModel] = useState(initialModel);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (initialModel) setSelectedModel(initialModel);
  }, [initialModel]);

  const handleRefreshList = async () => {
    setRefreshing(true);
    try { await onRefreshModels(); } finally { setRefreshing(false); }
  };
  const [inputMode, setInputMode] = useState<'file' | 'mic' | 'tts'>('file');
  const [pitch, setPitch] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [micPreviewUrl, setMicPreviewUrl] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

const TTS_SUGGESTED_DUAS = [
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

  const [duaIdx, setDuaIdx] = useState(0);
  const [ttsText, setTtsText] = useState(TTS_SUGGESTED_DUAS[0].text);
  const cycleTtsDua = () => {
    const nextIdx = (duaIdx + 1) % TTS_SUGGESTED_DUAS.length;
    setDuaIdx(nextIdx);
    setTtsText(TTS_SUGGESTED_DUAS[nextIdx].text);
  };
  const [ttsVoice, setTtsVoice] = useState('ar-SA-HamedNeural');
  // 'xtts' = Arabic-clarity engine (Whisper/XTTS, native Arabic pronunciation)
  // 'seedvc' = legacy voice conversion (preserves source performance)
  const [engine, setEngine] = useState<'xtts' | 'seedvc' | 'fish-speech'>('xtts');
  const [fishRefText, setFishRefText] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  const [loading, setLoading] = useState(false);
  const [modalLogs, setModalLogs] = useState<string[]>([]);
  const pushLog = (msg: string) => {
    onLog(msg);
    setModalLogs(prev => [...prev, msg]);
  };
  const [audioB64, setAudioB64] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (micPreviewUrl) URL.revokeObjectURL(micPreviewUrl);
      if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      abortRef.current?.abort();
    };
  }, [micPreviewUrl]);

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/ogg';
      const recorder = new MediaRecorder(stream, { mimeType });
      recordChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const ext = mimeType.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(recordChunksRef.current, { type: mimeType });
        const recordedFile = new File([blob], `mic_recording_${Date.now()}.${ext}`, { type: mimeType });
        setFile(recordedFile);
        if (micPreviewUrl) URL.revokeObjectURL(micPreviewUrl);
        setMicPreviewUrl(URL.createObjectURL(blob));
        onLog(`🎙️ تم تسجيل الصوت من المايك (${recordSeconds} ثانية)`);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch (e: any) {
      setError('تعذر الوصول إلى المايكروفون — يرجى السماح بصلاحية المايك في المتصفح.');
      onLog(`❌ خطأ المايكروفون: ${e.message}`);
    }
  };

  const stopRecording = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleInfer = async () => {
    if (!selectedModel) return setError('اختر نموذجاً مدرّباً أولاً');
    setError(null); setLoading(true); setAudioB64(null);

    // Live progress: poll Colab job logs while the (minutes-long) conversion runs,
    // with an elapsed timer and a cancel button so the UI never looks frozen.
    const jobId = `conv-${Date.now()}`;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const startedAt = Date.now();
    setElapsedSec(0);
    if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
    elapsedTimerRef.current = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    let since = 0;
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    pollTimerRef.current = setInterval(async () => {
      try {
        const st = await apiGet(`/voice/job-logs?jobId=${jobId}&since=${since}`);
        for (const e of st.entries || []) {
          since = e.seq;
          const txt = String(e.text || '').trim();
          if (!txt) continue;
          if (txt.startsWith('{')) {
            try {
              const j = JSON.parse(txt);
              if (j.progress) pushLog(`⚙️ ${j.progress}`);
            } catch {}
          } else if (e.type === 'stdout' || e.type === 'stderr' || e.type === 'error') {
            pushLog(`⚙️ ${txt.slice(0, 300)}`);
          }
        }
      } catch {}
    }, 3000);

    try {
      if (inputMode === 'tts') {
        if (!ttsText.trim()) {
          setLoading(false);
          return setError('اكتب النص المراد تحويله إلى صوت');
        }
        const lang = ttsVoice.startsWith('en-') ? 'en' : 'ar';
        pushLog(`📝 توليد الصوت من النص ثم تحويله بصوت نموذج "${selectedModel}" على T4 GPU…`);
        const res = await apiPost('/voice/tts-infer', {
          modelName: selectedModel,
          text: ttsText.trim(),
          voice: ttsVoice,
          lang,
          pitch,
          engine,
          referenceText: fishRefText.trim(),
          jobId,
        }, undefined, undefined, ctrl.signal);
        setAudioB64(res.audioBase64);
        if (res.fallback) pushLog(`⚠️ تعذر المحرك العربي${res.fallbackReason ? ` (${String(res.fallbackReason).slice(0, 160)})` : ''} — تم استخدام Seed-VC. ثبّت المحرك العربي من زر «تثبيت المحرك العربي» في لوحة التحكم أعلاه (بجانب زر مكتبات RVC).`);
        pushLog(`✅ تم إنشاء الصوت من النص وتحويله (${res.engineUsed === 'fish-speech' ? 'Fish Speech 1.5' : res.engineUsed === 'xtts' ? 'المحرك العربي XTTS — نطق عربي أصيل' : 'Seed-VC'})! الحجم: ${res.fileSizeKb} KB`);
      } else {
        if (!file) {
          setLoading(false);
          return setError(inputMode === 'mic' ? 'سجّل صوتك من المايكروفون أولاً' : 'اختر ملف صوت مصدر');
        }
        pushLog(`🎤 تحويل الصوت بنموذج "${selectedModel}" على T4 GPU…`);
        const b64 = await fileToBase64(file);
        const res = await apiPost('/voice/infer', {
          modelName: selectedModel, inputBase64: b64,
          inputFilename: file.name, pitch, engine,
          referenceText: fishRefText.trim(),
          targetText: ttsText.trim(),
          jobId,
        }, undefined, undefined, ctrl.signal);
        setAudioB64(res.audioBase64);
        if (res.transcript) pushLog(`📝 النص المفرّغ (${res.detectedLanguage || ''}): ${res.transcript}`);
        if (res.fallback) pushLog(`⚠️ تعذر المحرك العربي${res.fallbackReason ? ` (${String(res.fallbackReason).slice(0, 160)})` : ''} — تم استخدام Seed-VC. ثبّت المحرك العربي من زر «تثبيت المحرك العربي» في لوحة التحكم أعلاه (بجانب زر مكتبات RVC).`);
        pushLog(`✅ تم تحويل الصوت (${res.engineUsed === 'fish-speech' ? 'Fish Speech 1.5' : res.engineUsed === 'xtts-whisper' ? 'المحرك العربي — تفريغ ثم نطق أصيل' : 'Seed-VC'})! الحجم: ${res.fileSizeKb} KB`);
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        setError('أُلغي انتظار التحويل — قد يستمر التنفيذ في بيئة Colab حتى نهايته في الخلفية، وستحتاج إعادة المحاولة لاحقاً');
        pushLog('🛑 أُلغي انتظار التحويل من قبلك (قد يكمل العمل في Colab دون عرض نتيجته هنا)');
      } else {
        setError(e.message);
        pushLog(`❌ ${e.message}`);
      }
    } finally {
      setLoading(false);
      abortRef.current = null;
      if (elapsedTimerRef.current) { clearInterval(elapsedTimerRef.current); elapsedTimerRef.current = undefined; }
      if (pollTimerRef.current) { clearInterval(pollTimerRef.current); pollTimerRef.current = undefined; }
    }
  };

  const downloadAudio = () => {
    if (!audioB64) return;
    const link = document.createElement('a');
    link.href = `data:audio/wav;base64,${audioB64}`;
    link.download = `converted_${selectedModel}.wav`;
    link.click();
  };

  const [savingDrive, setSavingDrive] = useState(false);
  const saveOutputToDrive = async () => {
    if (!audioB64) return;
    setSavingDrive(true);
    try {
      const filename = `converted_${selectedModel || 'voice'}_${Date.now()}.wav`;
      await apiPost('/drive/upload', { filename, base64: audioB64, mimeType: 'audio/wav' });
      onLog(`✅ تم حفظ ${filename} في مجلد abbas-colab-gpu على Google Drive`);
    } catch (e: any) {
      setError(e.message);
      onLog(`❌ فشل الحفظ في Drive: ${e.message}`);
    } finally {
      setSavingDrive(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-xs text-slate-400">اختر النموذج المدرّب</label>
            <button
              type="button"
              onClick={handleRefreshList}
              disabled={refreshing}
              className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1 cursor-pointer"
            >
              {refreshing && <Loader2 className="w-3 h-3 animate-spin" />}
              تحديث النماذج
            </button>
          </div>
          <select
            value={selectedModel} onChange={e => setSelectedModel(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
          >
            <option value="">— اختر نموذجاً —</option>
            {models.filter(m => m.has_model || m.in_drive).map(m => (
              <option key={m.name} value={m.name}>
                {m.name} {m.in_drive && !m.in_colab ? '(من Google Drive)' : m.in_drive ? '(Colab + Drive)' : '(Colab)'}
              </option>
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

      {/* Conversion engine: Arabic-clarity (XTTS/Whisper) vs Seed-VC */}
      <div>
        <label className="block text-xs text-slate-400 mb-2">محرك التحويل</label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => { setEngine('xtts'); setError(null); }}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border transition-all cursor-pointer ${
              engine === 'xtts'
                ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            عربي واضح (XTTS) — نطق أصيل
          </button>
          <button
            type="button"
            onClick={() => { setEngine('seedvc'); setError(null); }}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border transition-all cursor-pointer ${
              engine === 'seedvc'
                ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300'
                : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Wand2 className="w-4 h-4 shrink-0" />
            Seed-VC — يحافظ على أداء الصوت
          </button>
          <button
            type="button"
            onClick={() => { setEngine('fish-speech'); setError(null); }}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border transition-all cursor-pointer ${
              engine === 'fish-speech'
                ? 'bg-cyan-600/20 border-cyan-500 text-cyan-300'
                : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Volume2 className="w-4 h-4 shrink-0" />
            Fish Speech 1.5 — جودة عالية للعربية الفصحى واستنساخ أدق
          </button>
        </div>
        <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">
          {engine === 'xtts'
            ? 'المحرك العربي: يُفرَّغ الكلام (Whisper) ثم يُنطق من جديد بصوت النموذج (XTTS) — وضوح عربي كامل، لكن دون أدائك الصوتي الأصلي. في وضع النص يُولّد الكلام مباشرةً بصوت النموذج.'
            : engine === 'fish-speech'
              ? 'Fish Speech 1.5: محرك استنساخ ونطق عالي الجودة متوافق مع T4 (15GB VRAM) — يتطلب النص المرجعي المطابق للعينة الصوتية والنص المطلوب تحويله.'
              : 'Seed-VC: يحوّل نبرة صوتك مع الحفاظ على أدائك وانفعالك، لكن النطق العربي قد يبدو مكسّراً (أكثر ملاءمة للإنجليزية).'}
        </p>
        {engine === 'fish-speech' && (
          <div className="mt-3 space-y-3 bg-slate-800/50 border border-cyan-500/30 rounded-xl p-3.5">
            <div>
              <label className="block text-xs text-cyan-300 mb-1">النص المرجعي (ما يُقال في العينة الصوتية المرفوعة)</label>
              <textarea
                rows={2}
                value={fishRefText}
                onChange={e => setFishRefText(e.target.value)}
                placeholder="اكتب هنا النص المطابق تماماً لما يُقال في العينة الصوتية المرجعية..."
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div>
              <label className="block text-xs text-cyan-300 mb-1">النص المطلوب تحويله</label>
              <textarea
                rows={3}
                value={ttsText}
                onChange={e => setTtsText(e.target.value)}
                placeholder="اكتب النص المراد نطقه بصوت النموذج..."
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
              />
              <p className="text-[11px] text-amber-300/90 mt-1">
                💡 تنبيه: يُفضّل وضع النص مشكولاً (بالتشكيل) للحصول على أفضل نطق عربي فصيح مع Fish Speech 1.5.
              </p>
            </div>
          </div>
        )}
        {engine === 'xtts' && (
          <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">
            💡 يُثبّت المحرك العربي من زر «تثبيت المحرك العربي» في لوحة التحكم أعلى الصفحة، بجانب زر «تثبيت مكتبات RVC على T4» — مرة واحدة لكل جلسة Colab.
          </p>
        )}
      </div>

      {/* 3 Voice Input Methods */}
      <div>
        <label className="block text-xs text-slate-400 mb-2">طريقة إنشاء الصوت</label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => { setInputMode('file'); setError(null); }}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border transition-all cursor-pointer ${
              inputMode === 'file'
                ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300'
                : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Upload className="w-4 h-4" />
            1. تحميل ملف صوتي
          </button>
          <button
            type="button"
            onClick={() => { setInputMode('mic'); setError(null); }}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border transition-all cursor-pointer ${
              inputMode === 'mic'
                ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300'
                : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Mic className="w-4 h-4" />
            2. التسجيل من المايك
          </button>
          <button
            type="button"
            onClick={() => { setInputMode('tts'); setError(null); }}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border transition-all cursor-pointer ${
              inputMode === 'tts'
                ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300'
                : 'bg-slate-800/60 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Type className="w-4 h-4" />
            3. كتابة نص (TTS)
          </button>
        </div>
      </div>

      {inputMode === 'file' && (
        <div>
          <label className="block text-xs text-slate-400 mb-1">ملف الصوت المصدر (WAV / MP3 / M4A / OGG)</label>
          <div
            onClick={() => fileRef.current?.click()}
            className="border-2 border-dashed border-slate-700 hover:border-indigo-500 rounded-xl p-6 text-center cursor-pointer transition-colors"
          >
            <Music className="w-6 h-6 text-slate-500 mx-auto mb-2" />
            <p className="text-sm text-slate-400">{file ? file.name : 'اضغط لاختيار ملف صوتي'}</p>
          </div>
          <input ref={fileRef} type="file" accept=".wav,.mp3,.m4a,.ogg,.webm,.flac" className="hidden"
            onChange={e => setFile(e.target.files?.[0] || null)} />
        </div>
      )}

      {inputMode === 'mic' && (
        <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm text-white font-medium">التسجيل المباشر من المايكروفون</p>
              <p className="text-xs text-slate-400 mt-0.5">سجّل صوتك مباشرةً ثم حوّله بنبرة النموذج المدرّب</p>
            </div>
            {!isRecording ? (
              <button
                type="button"
                onClick={startRecording}
                className="flex items-center gap-2 bg-rose-600 hover:bg-rose-500 text-white px-4 py-2 rounded-xl text-sm font-medium cursor-pointer transition-all"
              >
                <Mic className="w-4 h-4" /> بدء التسجيل
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-rose-300 border border-rose-500/40 px-4 py-2 rounded-xl text-sm font-medium cursor-pointer animate-pulse"
              >
                <Square className="w-4 h-4 fill-current" /> إيقاف ({String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:{String(recordSeconds % 60).padStart(2, '0')})
              </button>
            )}
          </div>
          {micPreviewUrl && file && (
            <div className="space-y-2 pt-2 border-t border-slate-700">
              <p className="text-xs text-slate-300">معاينة التسجيل ({file.name}):</p>
              <audio controls className="w-full" src={micPreviewUrl} />
            </div>
          )}
        </div>
      )}

      {inputMode === 'tts' && (
        <div className="bg-slate-800/50 border border-slate-700 rounded-xl p-4 space-y-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">الصوت الأساسي للنطق قبل التحويل</label>
            <select
              value={ttsVoice}
              onChange={e => setTtsVoice(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
            >
              <option value="ar-SA-HamedNeural">عربي — رجالي (فصحى / خليجي)</option>
              <option value="ar-EG-ShakirNeural">عربي — رجالي (مصري)</option>
              <option value="ar-SA-ZariyahNeural">عربي — نسائي</option>
              <option value="en-US-GuyNeural">إنجليزي — رجالي</option>
              <option value="en-US-AriaNeural">إنجليزي — نسائي</option>
            </select>
            {engine === 'xtts' && (
              <p className="text-[11px] text-emerald-400 mt-1">
                مع المحرك العربي يُولّد النص مباشرةً بصوت النموذج المختار بنطق عربي أصيل — هذا الاختيار يُستخدم فقط عند الرجوع التلقائي إلى Seed-VC.
              </p>
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs text-slate-400">
                النص المطلوب تحويله إلى صوت ({TTS_SUGGESTED_DUAS[duaIdx].title})
              </label>
              <button
                type="button"
                onClick={cycleTtsDua}
                className="text-xs text-indigo-300 hover:text-white bg-indigo-500/10 border border-indigo-500/30 px-3 py-1 rounded-lg cursor-pointer transition-all"
              >
                تغيير الدعاء ({duaIdx + 1}/{TTS_SUGGESTED_DUAS.length})
              </button>
            </div>
            <textarea
              rows={5}
              value={ttsText}
              onChange={e => setTtsText(e.target.value)}
              placeholder="اكتب النص هنا ليتم نطقه وتحويله بصوت النموذج المدرّب..."
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>
      )}

      {loading && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-white font-semibold text-sm">
                <Loader2 className="w-5 h-5 text-indigo-400 animate-spin shrink-0" />
                <span>جاري تحويل الصوت على T4 GPU…</span>
              </div>
              <span className="text-xs text-slate-400 bg-slate-800 px-2.5 py-1 rounded-lg">
                {elapsedSec} ثانية
              </span>
            </div>

            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 text-sm text-slate-100 leading-relaxed text-center break-words">
              {modalLogs.length === 0 ? 'جاري إرسال الطلب إلى بيئة Colab…' : modalLogs[modalLogs.length - 1]}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="text-xs text-rose-300 hover:text-white bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 px-3 py-1.5 rounded-lg cursor-pointer transition-all"
              >
                إلغاء الانتظار
              </button>
            </div>
          </div>
        </div>
      )}

      {audioB64 && (
        <div className="bg-slate-800 border border-emerald-500/20 rounded-xl p-4 space-y-3">
          <p className="text-emerald-400 text-sm font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> الصوت المحاكى جاهز للاستماع والتنزيل
          </p>
          <audio controls className="w-full" src={`data:audio/wav;base64,${audioB64}`} />
          <div className="flex flex-wrap gap-2">
            <button onClick={downloadAudio}
              className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white px-4 py-2 rounded-xl text-sm transition-all cursor-pointer"
            >
              <Download className="w-4 h-4" /> تنزيل الصوت المحاكى
            </button>
            <button onClick={saveOutputToDrive} disabled={savingDrive}
              className="flex items-center gap-2 bg-indigo-600/80 hover:bg-indigo-600 disabled:opacity-40 text-white px-4 py-2 rounded-xl text-sm transition-all cursor-pointer"
            >
              {savingDrive ? <Loader2 className="w-4 h-4 animate-spin" /> : <HardDrive className="w-4 h-4" />}
              حفظ في Google Drive
            </button>
          </div>
        </div>
      )}

      {error && <div className="text-rose-400 text-sm bg-rose-500/10 border border-rose-500/20 p-3 rounded-xl">{error}</div>}

      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={handleInfer} disabled={loading}
          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-medium px-5 py-2.5 rounded-xl text-sm transition-all cursor-pointer disabled:cursor-not-allowed"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
          {loading ? `جاري تحويل الصوت… (${elapsedSec} ث) — تابع السجل أدناه` : 'تحويل الصوت بالنموذج'}
        </button>
        {loading && (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="flex items-center gap-2 bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 font-medium px-4 py-2.5 rounded-xl text-sm transition-all cursor-pointer"
          >
            إلغاء الانتظار
          </button>
        )}
      </div>
    </div>
  );
};

// ─── Tab: Models ───────────────────────────────────────────────
const ModelsTab: React.FC<{
  models: VoiceModel[];
  onRefresh: () => Promise<void>;
  onSelectForInfer: (modelName: string) => void;
  onSelectForImprove: (modelName: string) => void;
  onLog: (m: string) => void;
}> = ({ models, onRefresh, onSelectForInfer, onSelectForImprove, onLog }) => {
  const [loading, setLoading] = useState(false);
  const [savingModel, setSavingModel] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    try {
      await onRefresh();
    } finally { setLoading(false); }
  };

  const saveModelToDrive = async (modelName: string) => {
    setSavingModel(modelName);
    onLog(`☁️ جاري حفظ نموذج "${modelName}" إلى Google Drive (abbas-colab-gpu/trained_models)…`);
    try {
      const res = await apiPost('/drive/save-model', { modelName });
      onLog(`✅ تم حفظ ${res.file?.name || modelName} في Google Drive/trained_models!`);
      await onRefresh();
    } catch (e: any) {
      onLog(`❌ فشل حفظ النموذج في Drive: ${e.message}`);
    } finally {
      setSavingModel(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button onClick={refresh} disabled={loading}
          className="flex items-center gap-2 bg-slate-700 hover:bg-slate-600 text-white px-4 py-2 rounded-xl text-sm cursor-pointer transition-all"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <List className="w-4 h-4" />}
          تحديث قائمة النماذج
        </button>
        <span className="text-xs text-slate-400">
          يتم حفظ النماذج المدرّبة تلقائياً في Google Drive داخل <span className="font-mono text-indigo-300">abbas-colab-gpu/trained_models</span>
        </span>
      </div>

      {models.length === 0 && !loading && (
        <p className="text-slate-500 text-sm text-center py-6">لا توجد نماذج مدرّبة بعد</p>
      )}

      <div className="space-y-2">
        {models.map(m => (
          <div key={m.name} className="bg-slate-800 border border-slate-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-white font-medium">{m.name}</p>
                {m.in_drive && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                    محفوظ في Drive
                  </span>
                )}
                {m.in_colab && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    جاهز في Colab
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {m.has_model ? `✅ ملف: ${m.model_file}` : '⏳ لم يكتمل التدريب'}
                {m.training_slices > 0 ? ` · ${m.training_slices} شريحة تدريب` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {m.has_model && (
                <>
                  <button
                    onClick={() => onSelectForInfer(m.name)}
                    className="flex items-center gap-1.5 bg-emerald-600/80 hover:bg-emerald-600 text-white px-3 py-1.5 rounded-lg text-xs cursor-pointer transition-all"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    محاكاة الصوت
                  </button>
                  <button
                    onClick={() => onSelectForImprove(m.name)}
                    className="flex items-center gap-1.5 bg-amber-600/80 hover:bg-amber-600 text-white px-3 py-1.5 rounded-lg text-xs cursor-pointer transition-all"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    تطوير النموذج
                  </button>
                </>
              )}
              {m.in_colab && !m.in_drive && (
                <button
                  onClick={() => saveModelToDrive(m.name)}
                  disabled={savingModel === m.name}
                  className="flex items-center gap-1.5 bg-indigo-600/80 hover:bg-indigo-600 disabled:opacity-40 text-white px-3 py-1.5 rounded-lg text-xs cursor-pointer transition-all"
                >
                  {savingModel === m.name ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <HardDrive className="w-3.5 h-3.5" />}
                  حفظ في Drive
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ─── Tab: Google Drive (abbas-colab-gpu) ───────────────────────
const DriveTab: React.FC<{ onLog: (m: string) => void; onModelsChanged: () => Promise<void> }> = ({ onLog, onModelsChanged }) => {
  const [folder, setFolder] = useState<{ id: string; name: string; webViewLink?: string } | null>(null);
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busyFileId, setBusyFileId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadFiles = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiGet('/drive/files');
      setFolder(res.folder);
      setFiles(res.files || []);
      onLog(`📁 تم فتح مجلد Google Drive (${res.folder?.name}) — ${res.files?.length || 0} ملف`);
    } catch (e: any) {
      setError(e.message);
      onLog(`❌ خطأ Google Drive: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleUploadToDrive = async (file: File) => {
    setUploading(true); setError(null);
    onLog(`☁️ جاري رفع "${file.name}" إلى مجلد abbas-colab-gpu في Google Drive…`);
    try {
      const b64 = await fileToBase64(file);
      await apiPost('/drive/upload', {
        filename: file.name,
        base64: b64,
        mimeType: file.type || 'audio/wav',
      });
      onLog(`✅ تم رفع "${file.name}" إلى Google Drive بنجاح!`);
      await loadFiles();
    } catch (e: any) {
      setError(e.message);
      onLog(`❌ فشل الرفع إلى Drive: ${e.message}`);
    } finally {
      setUploading(false);
    }
  };

  const handleLoadToColab = async (file: DriveFile) => {
    setBusyFileId(file.id); setError(null);
    const isModel = file.name.toLowerCase().endsWith('.pth');
    onLog(`⬇️ جاري نقل "${file.name}" من Google Drive إلى بيئة Colab T4…`);
    try {
      await apiPost('/drive/load-to-colab', {
        fileId: file.id,
        purpose: isModel ? 'model' : 'train',
      });
      onLog(`✅ تم نقل "${file.name}" إلى Colab بنجاح!`);
      if (isModel) await onModelsChanged();
    } catch (e: any) {
      setError(e.message);
      onLog(`❌ فشل النقل إلى Colab: ${e.message}`);
    } finally {
      setBusyFileId(null);
    }
  };

  const handleDelete = async (file: DriveFile) => {
    setBusyFileId(file.id); setError(null);
    try {
      await apiDelete(`/drive/files/${file.id}`);
      setFiles(prev => prev.filter(f => f.id !== file.id));
      onLog(`🗑️ تم حذف "${file.name}" من Google Drive`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyFileId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-slate-800/60 border border-slate-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-white flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-indigo-400" />
            مجلد Google Drive الخاص بالتطبيق: <span className="font-mono text-indigo-300">abbas-colab-gpu</span>
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            احفظ النماذج المدرّبة والملفات الصوتية في حسابك على Drive، واسترجعها إلى Colab في أي وقت.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {folder?.webViewLink && (
            <a href={folder.webViewLink} target="_blank" rel="noreferrer"
              className="flex items-center gap-1.5 bg-slate-700 hover:bg-slate-600 text-white px-3 py-2 rounded-xl text-xs transition-all"
            >
              <ExternalLink className="w-3.5 h-3.5" /> فتح في Drive
            </a>
          )}
          <button onClick={loadFiles} disabled={loading}
            className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white px-4 py-2 rounded-xl text-sm cursor-pointer transition-all"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <HardDrive className="w-4 h-4" />}
            {folder ? 'تحديث الملفات' : 'اتصال وإنشاء المجلد'}
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button onClick={() => fileRef.current?.click()} disabled={uploading}
          className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white px-4 py-2 rounded-xl text-sm cursor-pointer transition-all"
        >
          {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          {uploading ? 'جاري الرفع…' : 'رفع ملف صوتي إلى Google Drive'}
        </button>
        <input ref={fileRef} type="file" accept=".wav,.mp3,.m4a,.ogg,.pth" className="hidden"
          onChange={e => {
            const f = e.target.files?.[0];
            if (f) handleUploadToDrive(f);
            e.target.value = '';
          }}
        />
      </div>

      {error && (
        <div className="text-rose-400 text-sm bg-rose-500/10 border border-rose-500/20 p-3 rounded-xl">
          {error}
        </div>
      )}

      {files.length === 0 && folder && !loading && (
        <p className="text-slate-500 text-sm text-center py-6">المجلد فارغ حالياً — يمكنك رفع ملفات صوتية أو حفظ النماذج هنا.</p>
      )}

      <div className="space-y-2">
        {files.map(f => (
          <div key={f.id} className="bg-slate-800 border border-slate-700 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm text-white font-medium">{f.name}</p>
              <p className="text-xs text-slate-400">
                {f.size ? `${(Number(f.size) / 1024).toFixed(1)} KB` : ''}
                {f.modifiedTime ? ` · ${new Date(f.modifiedTime).toLocaleString('ar-SA')}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => handleLoadToColab(f)} disabled={busyFileId === f.id}
                className="flex items-center gap-1.5 bg-indigo-600/80 hover:bg-indigo-600 disabled:opacity-40 text-white px-3 py-1.5 rounded-lg text-xs cursor-pointer transition-all"
              >
                {busyFileId === f.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                إرسال إلى Colab
              </button>
              <button onClick={() => handleDelete(f)} disabled={busyFileId === f.id}
                className="flex items-center gap-1 bg-rose-600/20 hover:bg-rose-600/40 text-rose-400 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-all"
                title="حذف من Drive"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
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
  runtimeName?: string;
  onRuntimeLost?: () => void;
}

export const VoiceStudio: React.FC<VoiceStudioProps> = ({ authenticated, hasRuntime, runtimeName, onRuntimeLost }) => {
  const [activeTab, setActiveTab] = useState<TabId>('train');
  const [models, setModels] = useState<VoiceModel[]>([]);
  const [inferModelName, setInferModelName] = useState('');
  const [trainModelName, setTrainModelName] = useState('');
  const [trainResume, setTrainResume] = useState(false);
  const [consoleLogs, setConsoleLogs] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState(false);

  const appendLog = useCallback((msg: string) => {
    const ts = new Date().toLocaleTimeString('ar-SA');
    setConsoleLogs(prev => [...prev.slice(-199), `[${ts}] ${msg}`]);
  }, []);

  const refreshModels = useCallback(async () => {
    try {
      const res = await apiGet('/voice/models', runtimeName, onRuntimeLost);
      setModels(res.models || []);
      appendLog(`📋 عُثر على ${res.models?.length || 0} نموذج`);
    } catch (e: any) {
      appendLog(`❌ ${e.message}`);
    }
  }, [appendLog, runtimeName, onRuntimeLost]);

  // Auto-load trained models on mount and when switching to models/infer tabs
  useEffect(() => {
    if (authenticated && hasRuntime) {
      refreshModels();
    }
  }, [authenticated, hasRuntime, refreshModels]);

  const handleTabChange = (tabId: TabId) => {
    setActiveTab(tabId);
    if (tabId === 'models' || tabId === 'infer') {
      refreshModels();
    }
  };

  const handleSelectForInfer = (name: string) => {
    setInferModelName(name);
    setActiveTab('infer');
  };

  const handleSelectForImprove = (name: string) => {
    setTrainModelName(name);
    setTrainResume(true);
    setActiveTab('train');
  };

  if (!authenticated || !hasRuntime) {
    return (
      <div className="glass-card-indigo rounded-2xl p-5 md:p-6">
        <h2 className="text-lg font-bold text-white flex items-center gap-2 mb-3">
          <Mic className="w-5 h-5 text-indigo-400" /> استوديو محاكاة الأصوات (Voice Studio)
        </h2>
        <div className="flex items-center gap-2 text-amber-400 bg-amber-500/10 border border-amber-500/20 p-3 rounded-xl text-sm">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {!authenticated ? 'يرجى ربط حساب Google أولاً.' : 'يرجى تخصيص بيئة T4 GPU أولاً.'}
        </div>
      </div>
    );
  }

  const tabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: 'train', label: 'تدريب نموذج', icon: <Mic className="w-4 h-4" /> },
    { id: 'infer', label: 'محاكاة الصوت', icon: <Wand2 className="w-4 h-4" /> },
    { id: 'models', label: 'النماذج', icon: <List className="w-4 h-4" /> },
    { id: 'drive', label: 'Google Drive', icon: <HardDrive className="w-4 h-4" /> },
  ];

  return (
    <div className="glass-card-indigo rounded-2xl overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 pb-4 border-b border-slate-800/60">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Mic className="w-5 h-5 text-indigo-400" />
            استوديو محاكاة الأصوات — Seed-VC على T4 GPU
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            رفع أصوات، تدريب نماذج، حفظها في Google Drive، ومحاكاة أي صوت مباشرةً من داخل بيئة Colab T4
          </p>
        </div>
        <span className="text-xs px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-medium">
          أداء فائق على T4
        </span>
      </div>

      {/* Tabs */}
      <div className="tabs-scroll gap-1.5 p-2.5 border-b border-slate-800/60 bg-slate-950/30">
        {tabs.map(t => (
          <button key={t.id} onClick={() => handleTabChange(t.id)}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer
              ${activeTab === t.id
                ? 'btn-glow-indigo text-white'
                : 'text-slate-400 hover:text-white bg-slate-800/50 border border-slate-700/60'}`}
          >
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="p-5">
        {activeTab === 'train' && (
          <TrainTab
            onLog={appendLog}
            onTrained={refreshModels}
            initialModelName={trainModelName}
            initialResume={trainResume}
          />
        )}
        {activeTab === 'infer' && (
          <InferTab
            models={models}
            initialModel={inferModelName}
            onRefreshModels={refreshModels}
            onLog={appendLog}
          />
        )}
        {activeTab === 'models' && (
          <ModelsTab
            models={models}
            onRefresh={refreshModels}
            onSelectForInfer={handleSelectForInfer}
            onSelectForImprove={handleSelectForImprove}
            onLog={appendLog}
          />
        )}
        {activeTab === 'drive' && <DriveTab onLog={appendLog} onModelsChanged={refreshModels} />}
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
              : [...consoleLogs].reverse().map((l, i) => (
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
