# 🎓 Agentiq Academy — دليل الرفع الكامل

## المتطلبات
- Node.js 18+
- PostgreSQL 14+
- حساب على [Railway](https://railway.app) (مجاني)
- حساب على [Resend](https://resend.com) (إيميل — مجاني)
- حساب على [Twilio](https://twilio.com) (واتساب)

---

## 🚀 خطوات الرفع على Railway (أسهل طريقة)

### 1. جهّز الملفات
```bash
# افتح فولدر المشروع وشغّل
npm install
```

### 2. ارفع على GitHub
```bash
git init
git add .
git commit -m "Agentiq Academy v1"
# اعمل repo جديد على github.com وربطه
git remote add origin https://github.com/USERNAME/agentiq-academy.git
git push -u origin main
```

### 3. Railway
1. روح [railway.app](https://railway.app) وسجّل بحساب GitHub
2. اضغط **New Project → Deploy from GitHub repo**
3. اختار الـ repo
4. اضغط **Add Plugin → PostgreSQL** — هيعملك داتابيز تلقائياً
5. روح **Variables** وأضف المتغيرات دي:

```
DATABASE_URL         = (بتيجي تلقائياً من PostgreSQL plugin)
JWT_SECRET           = اكتب كلمة عشوائية صعبة هنا
JWT_EXPIRES_IN       = 7d
NODE_ENV             = production
RESEND_API_KEY       = re_xxxxxxxxxxxx
EMAIL_FROM           = noreply@agentiq.academy
PLATFORM_NAME        = Agentiq Academy
PLATFORM_URL         = https://YOUR-APP.railway.app
TWILIO_ACCOUNT_SID   = ACxxxxxxxx
TWILIO_AUTH_TOKEN    = xxxxxxxx
TWILIO_WHATSAPP_FROM = whatsapp:+14155238886
OWNER_WHATSAPP       = +201XXXXXXXXX
PAYMENT_NUMBER       = 01XXXXXXXXX
```

### 4. إعداد الداتابيز
بعد ما الـ app يشتغل، روح **Railway → PostgreSQL → Query** وانسخ محتوى `schema.sql` والصقه وشغّله.

أو من terminal:
```bash
railway run npm run db:setup
```

### 5. جرّب الدخول
- افتح رابط الـ app من Railway
- إيميل: `admin@agentiq.com`
- باسورد: `Admin@2025`
- **⚠️ غيّر الباسورد فوراً من الإعدادات**

---

## 📧 إعداد Resend (إيميل)

1. روح [resend.com](https://resend.com) وسجّل
2. اضغط **Add Domain** وأضف دومينك
3. روح **API Keys → Create API Key**
4. انسخ الـ key وحطه في `RESEND_API_KEY`

---

## 💬 إعداد Twilio (واتساب)

1. روح [twilio.com](https://twilio.com) وسجّل
2. من Dashboard خد `Account SID` و `Auth Token`
3. روح **Messaging → Try it out → Send a WhatsApp message**
4. اتبع خطوات تفعيل WhatsApp Sandbox
5. رقم الإرسال الافتراضي: `whatsapp:+14155238886`

> لما تجهز WhatsApp Business الرسمي، غيّر الرقم

---

## 📁 هيكل المشروع

```
agentiq-academy/
├── server/
│   ├── index.js              ← Express server
│   ├── db.js                 ← PostgreSQL
│   ├── routes/
│   │   ├── auth.js           ← تسجيل دخول
│   │   ├── teachers.js       ← مدرسين + أسعار
│   │   ├── students.js       ← طلاب + تفعيل
│   │   └── courses.js        ← كورسات + دروس
│   ├── middleware/
│   │   └── auth.js           ← JWT
│   └── services/
│       ├── email.js          ← Resend
│       └── whatsapp.js       ← Twilio
├── public/
│   └── index.html            ← الفرونت
├── schema.sql                ← جداول الداتابيز
├── package.json
├── .env.example
└── README.md
```

---

## 🔐 API Endpoints

| Method | URL | الوظيفة |
|--------|-----|---------|
| POST | /api/auth/login | تسجيل دخول |
| GET | /api/auth/me | بيانات المستخدم الحالي |
| PUT | /api/auth/change-password | تغيير الباسورد |
| GET | /api/stats | إحصائيات الداشبورد |
| GET | /api/teachers | كل المدرسين |
| POST | /api/teachers | إضافة مدرس |
| PUT | /api/teachers/:id | تعديل مدرس |
| DELETE | /api/teachers/:id | حذف مدرس |
| GET | /api/teachers/pricing | أسعار المدرسين |
| POST | /api/teachers/pricing/propose | المدرس يقترح سعر |
| PUT | /api/teachers/pricing/:id/approve | المالك يوافق |
| GET | /api/students | الطلاب |
| GET | /api/students/pending | طلبات التفعيل |
| POST | /api/students/register | تسجيل طالب جديد |
| POST | /api/students/subscriptions/:id/activate | تفعيل اشتراك |
| POST | /api/students/subscriptions/activate-all | تفعيل الكل |
| GET | /api/students/expiring | اشتراكات تنتهي قريباً |
| POST | /api/students/:id/remind | إرسال تذكير |
| GET | /api/courses | الكورسات |
| POST | /api/courses | إضافة كورس |
| POST | /api/courses/:id/lessons | إضافة درس |

---

## ⚠️ ملاحظات مهمة

1. **غيّر `JWT_SECRET`** لكلمة صعبة جداً قبل الرفع
2. **غيّر باسورد المالك** بعد أول دخول
3. الـ **renewal reminders** بتشتغل تلقائياً كل 24 ساعة
4. في الـ production استخدم **HTTPS** دايماً

---

بالتوفيق! 🚀
