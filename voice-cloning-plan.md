# خطة تطوير ميزة محاكاة الأصوات — Abbas Colab GPU

## الوضع الحالي
- ✅ T4 GPU متصل ويعمل (RUNNING)
- ❌ خطأ: `Failed to initialize Jupyter kernel: timeout of 10000ms exceeded`
- ❌ لا توجد بعد ميزة رفع الأصوات أو التدريب

---

## المكتبة المقترحة: RVC (Retrieval-based Voice Conversion)

> [!IMPORTANT]
> **Applio** (المُشار إليه في طلبك) هو في جوهره واجهة على **RVC v2** — وهو الخيار الأمثل لمحاكاة الأصوات بجودة عالية مع NVIDIA T4.

### لماذا RVC؟
| الميزة | التفصيل |
|--------|---------|
| الجودة | أعلى جودة في محاكاة الأصوات مفتوحة المصدر |
| سرعة التدريب | 10–30 دقيقة على T4 (مقابل ساعات على CPU) |
| حجم النماذج | صغير (50–200 MB) |
| دعم العربية | ممتاز (يعمل مع أي لغة) |
| المكتبات المطلوبة | `torch`, `torchaudio`, `faiss-gpu`, `librosa`, `soundfile` |

---

## البنية المقترحة للميزة

```mermaid
flowchart TD
    A["المستخدم يرفع صوت (WAV/MP3)"] --> B["Backend Render: /api/voice/upload"]
    B --> C["تحويل إلى WAV 16kHz مؤقتاً"]
    C --> D["إرسال الملف كـ base64 إلى Jupyter kernel"]
    D --> E["تنفيذ Python في Colab T4 GPU"]
    E --> F1["مرحلة التدريب (Training)"]
    E --> F2["مرحلة المحاكاة (Inference)"]
    F1 --> G["استلام ملف نموذج .pth"]
    F2 --> H["استلام ملف صوت محاكى .wav"]
    G --> I["إرجاع النموذج للمستخدم"]
    H --> J["تشغيل الصوت مباشرة في المتصفح"]
```

---

## مراحل التطوير

### المرحلة 1: إصلاح Jupyter Kernel Timeout
المشكلة: `timeout of 10000ms exceeded` — رفع المهلة من 10 ثانية إلى 60 ثانية في `jupyter.ts`.

### المرحلة 2: Backend — نقاط نهاية الصوت الجديدة

| Endpoint | الوصف |
|----------|-------|
| `POST /api/voice/setup` | تثبيت مكتبات RVC على Colab (مرة واحدة) |
| `POST /api/voice/upload` | رفع ملف صوتي (Base64 → Colab) |
| `POST /api/voice/train` | بدء تدريب نموذج صوت جديد |
| `GET /api/voice/train/status` | متابعة تقدم التدريب |
| `POST /api/voice/infer` | محاكاة صوت بنموذج موجود |
| `GET /api/voice/models` | قائمة النماذج المحفوظة |

### المرحلة 3: Frontend — شاشة محاكاة الأصوات

**تبويبات الشاشة الجديدة:**
1. **الإعداد (Setup):** تثبيت مكتبات RVC على Colab بضغطة زر.
2. **رفع الصوت:** Drag & Drop لملف WAV/MP3 (10 ثوان–10 دقائق).
3. **التدريب:** ضبط معاملات (Epochs، Batch Size، Pitch) → بدء التدريب → شريط تقدم.
4. **المحاكاة (Inference):** رفع صوت مصدر + اختيار نموذج → تشغيل فوري.
5. **النماذج المحفوظة:** إدارة النماذج المدربة.

---

## الكود Python لـ Colab T4

### تثبيت RVC (مرة واحدة)
```python
import subprocess, sys
subprocess.run([sys.executable, "-m", "pip", "install", "-q",
  "torch", "torchaudio", "faiss-gpu", "librosa",
  "soundfile", "praat-parselmouth", "pyworld",
  "ffmpeg-python"
], check=True)
print("✅ RVC dependencies installed")
```

### التدريب
```python
# سيتم توليده ديناميكياً من Backend بناءً على معاملات المستخدم
```

### المحاكاة (Inference)
```python
# تحويل الصوت باستخدام النموذج المدرّب
```

---

## تقدير الأوقات على T4 GPU

| العملية | الوقت التقريبي |
|---------|--------------|
| تثبيت المكتبات | 2–4 دقائق |
| تدريب 100 epoch (5 دقائق صوت) | 10–20 دقيقة |
| محاكاة صوت (30 ثانية) | 5–15 ثانية |

> [!WARNING]
> بيئة Colab T4 المجانية قد تنتهي صلاحيتها (Runtime disconnects) بعد 12 ساعة. 
> النماذج المدربة يجب تنزيلها أو حفظها في Google Drive.

> [!NOTE]
> في الوقت الحالي (Phase 1 شخصي) كل مستخدم يستخدم حساب Google الخاص به — 
> مطابق لشروط استخدام Colab.

---

## ملفات ستُضاف/تُعدَّل

```
services/api/src/
├── voice/
│   ├── router.ts        # نقاط نهاية /api/voice/*
│   ├── python-scripts.ts # كود Python لـ RVC
│   └── file-handler.ts  # رفع ومعالجة الملفات الصوتية
apps/web/src/
├── components/
│   └── VoiceStudio.tsx  # شاشة محاكاة الأصوات الجديدة
└── App.tsx              # إضافة تبويب Voice Studio
```


---

## محرك Fish Speech 1.5 (`fishaudio/fish-speech-1.5`)

تمت إضافة **Fish Speech 1.5** كمحرك ثالث ومستقل بجانب `XTTS-v2` و `Seed-VC`:
- **التوافق مع العتاد:** يعمل بنموذج `fishaudio/fish-speech-1.5` مع خيار `--half` (FP16) ليتناسب تماماً مع ذاكرة بطاقة **NVIDIA Tesla T4 (15GB VRAM)** في Google Colab.
- **التثبيت الذكي:** يتم استنساخ `https://github.com/fishaudio/fish-speech.git` وتثبيت الاعتماديات وتحميل الأوزان إلى `/content/fish-speech/checkpoints/fish-speech-1.5` مرة واحدة فقط لكل جلسة Colab.
- **آلية العمل:** يستقبل **العينة الصوتية المرجعية** و**النص المرجعي المطابق لها** و**النص المراد نطقه** (ويُفضّل أن يكون مشكولاً للعربية الفصحى)، ثم يولّد ملف WAV ويعيده بنفس آلية `XTTS` و `Seed-VC`.
