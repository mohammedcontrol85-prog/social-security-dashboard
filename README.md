# موقع الضمان الاجتماعي

موقع ثابت (HTML فقط) ينشر على GitHub Pages. ما بيه أي بيانات موظفين:
كل البيانات تنقرا وتنكتب بالدرايف بعد تسجيل الدخول بحساب Google.

## وين تروح البيانات
- `hr-data.json` بالفولدر الرئيسي بالدرايف: بيانات الموظفين والمستمسكات (قاعدة البيانات).
- فولدر لكل موظف داخل الفولدر الرئيسي: المستمسكات تنتقل له تلقائياً.
- `مرفقات الموقع`: مكان مؤقت للملفات المرفوعة قبل ما تنتقل لفولدر الموظف، وصور الموظفين.
- الشيت المربوط: يتحدث تلقائياً بكل تعديل (تبويبات الشركة، المنظمة، الملخص).

## الإعداد (مرة وحدة)
1. افتح https://console.cloud.google.com وسوّي مشروع جديد.
2. من APIs & Services > Library فعّل **Google Drive API** و **Google Sheets API**.
3. من OAuth consent screen اختار External، واكتب اسم التطبيق، وضيف إيميلك بـ Test users.
4. من Credentials > Create credentials > OAuth client ID اختار **Web application**،
   وبـ Authorized JavaScript origins ضيف:
   - `https://<اسم-حسابك>.github.io`
   - `http://localhost:8000` (للتجربة على الحاسبة)
5. انسخ الـ Client ID وحطه بملف `config.js` مكان `PUT_YOUR_CLIENT_ID...`.

## التجربة على الحاسبة
```
cd ~/Documents/social-security-site
python3 -m http.server 8000
```
وافتح http://localhost:8000

## النشر على GitHub Pages
من إعدادات المستودع: Settings > Pages > Deploy from a branch > main / root.

## تنبيه
لا ترفع `hr-data.json` أو أي ملف بيه أسماء أو أرقام أو صور هويات للمستودع.
