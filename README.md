# Abbas Colab GPU

مشروع مطور ومصمم لربط تطبيقات الويب بـ Google Colab REST API v1beta وتخصيص بيئة عمل تدعم بطاقة NVIDIA Tesla T4 مع اختبار CUDA حقيقي وواجهة عربية حديثة (RTL).

## المتطلبات الأساسية
- Node.js >= 20
- حساب Google Cloud مع تفعيل `colaboratory.googleapis.com`
- إعداد OAuth Client ID و Secret

## تثبيت وتشغيل المشروع
1. انسخ ملف الإعدادات:
   ```bash
   cp .env.example .env
   ```
2. قم بتعبئة بيانات OAuth في `.env`.
3. تثبيت الاعتماديات:
   ```bash
   npm install
   ```
4. تشغيل الواجهة الخلفية والواجهة الأمامية:
   ```bash
   npm run dev:api
   npm run dev:web
   ```
5. افتح `http://localhost:5173` للوصول إلى لوحة التحكم.
