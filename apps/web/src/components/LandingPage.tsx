import React, { useRef, useState } from 'react';
import {
  Mic,
  Music,
  Wand2,
  Type,
  HardDrive,
  ShieldCheck,
  Cpu,
  Rocket,
  CheckCircle2,
  FolderOpen,
  Lock,
} from 'lucide-react';
import { TERMS_VERSION, type TermsAcceptance } from '../termsAcceptance';

interface LandingPageProps {
  /** Existing acceptance record, if the visitor already agreed in this browser. */
  existingAcceptance: TermsAcceptance | null;
  /** Persist acceptance and navigate to the dashboard. */
  onAccept: () => void;
  /** Navigate to the dashboard (already-accepted visitors). */
  onEnterApp: () => void;
}

const FEATURES = [
  {
    icon: Wand2,
    title: 'تحويل الأصوات',
    text: 'حوّل صوتك إلى أصوات أخرى لحظياً عبر نماذج RVC وSeed-VC المشغّلة على بطاقة NVIDIA T4.',
  },
  {
    icon: Mic,
    title: 'تسجيل وتدريب النماذج الصوتية',
    text: 'ارفع ملفات صوتية أو سجّل من الميكروفون أو اختر من Google Drive لتدريب نموذج صوتي خاص بك.',
  },
  {
    icon: Type,
    title: 'تحويل النص إلى كلام',
    text: 'أنشئ مقاطع صوتية من النصوص المكتوبة باستخدام النماذج الصوتية المدرّبة.',
  },
  {
    icon: FolderOpen,
    title: 'حفظ آمن في Google Drive',
    text: 'تُحفظ ملفاتك الصوتية والنماذج المدرّبة في مجلد abbas-colab-gpu الخاص بحسابك على Google Drive.',
  },
];

const STEPS = [
  {
    icon: Lock,
    title: 'اربط حساب Google',
    text: 'سجّل الدخول بحسابك الشخصي عبر Google OAuth وامنح صلاحيتي Colab وDrive.',
  },
  {
    icon: Cpu,
    title: 'خصّص بيئة T4',
    text: 'أنشئ بيئة عمل Google Colab ببطاقة NVIDIA T4 عبر Colab REST API v1beta.',
  },
  {
    icon: Rocket,
    title: 'درّب وحوّل وحمّل',
    text: 'درّب نموذجك الصوتي، حوّل الأصوات أو النصوص، ثم حمّل النتائج أو احفظها في Drive.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  existingAcceptance,
  onAccept,
  onEnterApp,
}) => {
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [agreedToVoiceRights, setAgreedToVoiceRights] = useState(false);
  const termsSectionRef = useRef<HTMLElement | null>(null);

  const alreadyAccepted = existingAcceptance !== null;
  const canEnter = alreadyAccepted || (agreedToTerms && agreedToVoiceRights);

  const scrollToTerms = () => {
    termsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="landing">
      {/* ── Hero ─────────────────────────────────────────── */}
      <header className="glass-header sticky top-0 z-50 px-4 md:px-6 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/logo.png"
              alt="Abbas Colab GPU"
              className="w-12 h-12 rounded-xl object-contain shrink-0"
            />
            <div>
              <div className="text-lg font-bold text-white leading-tight">Abbas Colab GPU</div>
              <div className="text-[11px] text-slate-400">منصة المعالجة الصوتية عبر Google Colab T4</div>
            </div>
          </div>
          <button
            type="button"
            onClick={alreadyAccepted ? onEnterApp : scrollToTerms}
            className="btn-glow-indigo text-white font-bold px-4 py-2 rounded-xl text-sm transition-all cursor-pointer shrink-0"
          >
            {alreadyAccepted ? 'الدخول إلى لوحة التحكم' : 'الموافقة والدخول'}
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 md:px-6 pb-10">
        {/* ── Intro ──────────────────────────────────────── */}
        <section className="landing-hero text-center">
          <div className="landing-badge">
            <Music className="w-4 h-4" />
            تطبيق صوتيات فقط — Audio-Only Voice Processing
          </div>
          <img src="/logo.png" alt="Abbas Colab GPU" className="landing-hero-logo" />
          <h1 className="landing-title">Abbas Colab GPU</h1>
          <p className="landing-subtitle">
            منصة ويب عربية لمعالجة الأصوات بالذكاء الاصطناعي: حوّل الأصوات ودرّب النماذج الصوتية وحوّل
            النص إلى كلام، بتشغيل فعلي على بطاقة <span className="font-mono text-indigo-300">NVIDIA T4</span> في
            بيئة <span className="font-mono text-indigo-300">Google Colab</span> الخاصة بحسابك، مع حفظ ملفاتك في مجلد{' '}
            <span className="font-mono text-indigo-300">abbas-colab-gpu</span> على{' '}
            <span className="font-mono text-indigo-300">Google Drive</span>.
          </p>
          <div className="landing-cta-row">
            <button
              type="button"
              onClick={scrollToTerms}
              className="btn-glow-emerald text-white font-bold px-6 py-3 rounded-xl text-md transition-all cursor-pointer"
            >
              {alreadyAccepted ? 'مراجعة شروط الاستخدام' : 'قراءة الشروط والموافقة عليها'}
            </button>
            <a href="/terms.html" target="_blank" rel="noreferrer" className="landing-ghost-btn">
              شروط الاستخدام كاملة
            </a>
          </div>
          <p className="text-xs text-slate-500 mt-4">
            التطبيق مخصص للصوتيات فقط — لا يُنشئ صوراً أو مقاطع فيديو.
          </p>
        </section>

        {/* ── Features ───────────────────────────────────── */}
        <section className="landing-section">
          <h2 className="landing-section-title">ماذا يفعل التطبيق؟</h2>
          <p className="landing-section-sub">
            Abbas Colab GPU is an audio-only speech synthesis and voice conversion tool that connects your
            own Google account to your authorized Google Colab T4 GPU runtime and Google Drive.
          </p>
          <div className="landing-features">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="glass-card rounded-2xl p-5">
                <div className="landing-feature-icon">
                  <Icon className="w-6 h-6" />
                </div>
                <h3 className="text-md font-bold text-white mb-1.5">{title}</h3>
                <p className="text-sm text-slate-400 leading-relaxed">{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── How it works ───────────────────────────────── */}
        <section className="landing-section">
          <h2 className="landing-section-title">كيف يعمل؟</h2>
          <div className="landing-steps">
            {STEPS.map(({ icon: Icon, title, text }, i) => (
              <div key={title} className="glass-card-indigo rounded-2xl p-5 relative">
                <div className="landing-step-num">{i + 1}</div>
                <div className="landing-feature-icon">
                  <Icon className="w-6 h-6" />
                </div>
                <h3 className="text-md font-bold text-white mb-1.5">{title}</h3>
                <p className="text-sm text-slate-400 leading-relaxed">{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Compliance note ────────────────────────────── */}
        <section className="glass-card-emerald rounded-2xl p-5 flex items-start gap-4">
          <div className="landing-feature-icon landing-feature-icon-emerald shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-md font-bold text-white mb-1.5">استخدام آمن ومتوافق مع سياسات Google</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              يعمل التطبيق بحسابك أنت فقط ويخضع لسياسات وحدود استخدام Google Colab وGoogle Drive. يُحظر تماماً
              استخدام التطبيق لأي محتوى حميمي غير توافقي مولّد بالذكاء الاصطناعي (AI NCII) أو انتحال الهوية أو
              الاحتيال أو أي نشاط غير قانوني. أنت وحدك المسؤول عن الملفات الصوتية التي ترفعها أو تدرب النماذج
              عليها، ويلزم أن تمتلك الحقوق أو الإذن الصريح من أصحاب الأصوات.
            </p>
          </div>
        </section>

        {/* ── Terms acceptance ───────────────────────────── */}
        <section ref={termsSectionRef} className="landing-section landing-terms" id="terms-acceptance">
          <div className="glass-card rounded-2xl p-5 md:p-6">
            <h2 className="landing-section-title">شروط الاستخدام والموافقة عليها</h2>
            <p className="text-sm text-slate-400 leading-relaxed mb-4">
              قبل الدخول إلى لوحة التحكم، يُرجى قراءة ملخص الشروط التالي والموافقة عليه. النسخة الكاملة ملزمة
              أيضاً: <a href="/terms.html" target="_blank" rel="noreferrer" className="text-indigo-400 hover:underline">شروط الاستخدام</a>{' '}
              و<a href="/privacy.html" target="_blank" rel="noreferrer" className="text-indigo-400 hover:underline">سياسة الخصوصية</a>{' '}
              (إصدار الشروط: <span className="font-mono">{TERMS_VERSION}</span>).
            </p>

            <div className="landing-terms-box" tabIndex={0} aria-label="ملخص شروط الاستخدام">
              <h3>ملخص شروط الاستخدام — Abbas Colab GPU</h3>
              <ol>
                <li>
                  <strong>قبول الشروط:</strong> بدخولك إلى التطبيق واستخدامك له فإنك توافق على شروط الاستخدام
                  هذه وعلى سياسة الخصوصية.
                </li>
                <li>
                  <strong>حساب Google وسياسات الأطراف الثالثة:</strong> يعمل التطبيق بحسابك الشخصي المصرّح به
                  فقط، ويخضع لشروط خدمة Google وسياسات وحدود استخدام Google Colaboratory وGoogle Drive. يُحظر
                  استخدام الخدمة للالتفاف على حصص أو حدود Google Colab.
                </li>
                <li>
                  <strong>نطاق الصوت فقط وحظر المحتوى الحميمي غير التوافقي:</strong> التطبيق مخصص حصراً
                  لمعالجة الصوت وتوليد الكلام، ولا ينشئ صوراً أو فيديو. أنت المسؤول الوحيد عن التسجيلات الصوتية
                  التي ترفعها أو تدرب النماذج عليها أو تولّدها، ويجب أن تمتلك الحقوق أو الإذن الصريح لأي بيانات
                  صوتية تعالجها. يُحظر منعاً باتاً استخدام التطبيق أو أي من Google APIs في المحتوى الحميمي غير
                  التوافقي المولّد بالذكاء الاصطناعي (AI NCII) أو المحتوى الجنسي الصريح أو انتحال الهوية أو
                  الاحتيال أو المضايقة أو أي نشاط غير قانوني.
                </li>
                <li>
                  <strong>إخلاء المسؤولية والتوفر:</strong> تُقدَّم الخدمة «كما هي» دون أي ضمانات. تعتمد
                  إتاحة بيئات التشغيل على سعة Google Colab وحصص الاستخدام المتاحة.
                </li>
                <li>
                  <strong>التواصل:</strong> لأي استفسار حول هذه الشروط راسلنا على{' '}
                  <a href="mailto:dharymax@gmail.com" className="text-indigo-400 hover:underline">
                    dharymax@gmail.com
                  </a>
                  .
                </li>
              </ol>
              <p className="landing-terms-en" dir="ltr">
                By accessing or using Abbas Colab GPU you agree to the Terms of Service and the Privacy Policy.
                The app is audio-only, uses only your own authorized Google account (Colab T4 + Drive), and
                strictly prohibits AI NCII, impersonation, and unlawful content. The service is provided
                &ldquo;as is&rdquo; and availability depends on Google Colab quotas.
              </p>
            </div>

            {alreadyAccepted ? (
              <div className="landing-accepted-note">
                <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" />
                <span>
                  لقد وافقت على شروط الاستخدام وسياسة الخصوصية في هذا المتصفح بتاريخ{' '}
                  {new Date(existingAcceptance.acceptedAt).toLocaleString('ar-EG')} (إصدار الشروط{' '}
                  <span className="font-mono">{existingAcceptance.version}</span>). يمكنك الدخول مباشرة، أو
                  مراجعة الشروط الكاملة من الروابط أعلاه في أي وقت.
                </span>
              </div>
            ) : (
              <div className="landing-checks">
                <label className="landing-check">
                  <input
                    type="checkbox"
                    checked={agreedToTerms}
                    onChange={(e) => setAgreedToTerms(e.target.checked)}
                  />
                  <span>
                    قرأت وأوافق على{' '}
                    <a href="/terms.html" target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                      شروط الاستخدام
                    </a>{' '}
                    و<a href="/privacy.html" target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                      سياسة الخصوصية
                    </a>{' '}
                    الخاصة بالتطبيق.
                  </span>
                </label>
                <label className="landing-check">
                  <input
                    type="checkbox"
                    checked={agreedToVoiceRights}
                    onChange={(e) => setAgreedToVoiceRights(e.target.checked)}
                  />
                  <span>
                    أقرّ بأن لديّ الحقوق أو الإذن الصريح لمعالجة الأصوات التي سأستخدمها في التطبيق، ولن
                    أستخدمه في انتحال الهوية أو أي محتوى غير قانوني أو حميمي غير توافقي.
                  </span>
                </label>
              </div>
            )}

            <button
              type="button"
              disabled={!canEnter}
              onClick={alreadyAccepted ? onEnterApp : onAccept}
              className="btn-glow-emerald landing-accept-btn text-white font-bold px-6 py-3 rounded-xl text-md transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <CheckCircle2 className="w-5 h-5" />
              {alreadyAccepted ? 'الدخول إلى لوحة التحكم' : 'أوافق — الدخول إلى التطبيق'}
            </button>
            {!alreadyAccepted && !canEnter && (
              <p className="text-[11px] text-slate-500 mt-2">
                لتفعيل زر الدخول، ضع علامة صح على الموافقتين أعلاه.
              </p>
            )}
            <p className="text-[11px] text-slate-500 mt-3 flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5" />
              تُحفظ موافقتك في متصفحك فقط لتخطي هذه الخطوة في الزيارات التالية.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-900 py-5 px-6 text-center text-xs text-slate-400 space-y-2">
        <div className="font-mono text-slate-500">
          Abbas Colab GPU — Google Colaboratory REST API v1beta &amp; NVIDIA T4 Developer Platform
        </div>
        <div className="flex items-center justify-center gap-4 flex-wrap">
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

export default LandingPage;
