# Google Sheets ও Render সংযোগ — সেটআপ নির্দেশনা

এই অ্যাপের বর্তমান ব্যাকএন্ড Google Sheets-এ জমা দেওয়া পরিচিতি রাখে। Google Drive-এ PDF/ছবি ফাইল সংরক্ষণের অংশ পরবর্তী ধাপে যুক্ত হবে; এখনো Drive upload সক্রিয় নয়।

## ১) Google Sheet তৈরি
1. Google Sheets-এ একটি নতুন spreadsheet তৈরি করুন।
2. প্রথম sheet/tab-এর নাম ঠিক Records রাখুন।
3. প্রথম row-তে নিচের header-গুলো একই ক্রমে বসান:

id | status | name | division | district | upazila | institution | bio | submitterContact | createdAt | approvedAt | recordType

4. Spreadsheet URL থেকে /d/ এবং /edit-এর মাঝের অংশটি কপি করুন। এটিই GOOGLE_SHEET_ID।

## ২) Google Cloud service account
1. Google Cloud Console-এ একটি project তৈরি করুন।
2. Google Sheets API enable করুন।
3. একটি Service Account তৈরি করে JSON key download করুন।
4. JSON key কখনো GitHub-এ commit করবেন না এবং চ্যাটে পাঠাবেন না।
5. Service Account-এর client_email-কে Google Sheet-এর Share অপশন থেকে Editor access দিন।

## ৩) Render-এ deploy
1. Render-এ New → Blueprint বেছে এই GitHub repository connect করুন।
2. Render render.yaml থেকে free web service তৈরি করবে।
3. Environment variables-এ যোগ করুন:
   - GOOGLE_SERVICE_ACCOUNT_JSON: service account JSON-এর সম্পূর্ণ এক লাইনের content
   - GOOGLE_SHEET_ID: spreadsheet ID
   - ADMIN_PASSWORD: শক্তিশালী, অন্য কোথাও ব্যবহার না করা admin password
   - SESSION_SECRET: দীর্ঘ random secret (কমপক্ষে 32 অক্ষর)
4. Deploy শেষ হলে /api/health খুলে ok: true এবং storageConfigured: true দেখুন।

## ৪) ব্যবহার
- Public form: ওয়েবসাইটের “পরিচিতি জমা দিন”।
- Admin: /admin.html।
- Pending তথ্য যাচাই করে “অনুমোদন ও প্রকাশ” করলে তবেই পাবলিক তালিকায় আসবে।
- Admin login password শুধু Render Environment-এ রাখবেন।

## নিরাপত্তা
- ব্যক্তিগত ফোন, বাসার ঠিকানা, জমাদানকারীর যোগাযোগ বা অনুমতিহীন তথ্য পাবলিক করবেন না।
- অনুমোদনের আগে তথ্য প্রকাশ হয় না।
- Render Free service নিষ্ক্রিয় থাকলে প্রথম request-এ চালু হতে কিছুটা সময় লাগতে পারে।
- এই পর্যায়ে admin session server restart/deploy হলে শেষ হয়ে যাবে; আবার login করলেই হবে।
\n\n## Private file upload\n- Admin dashboard-এ PDF/JPG/PNG সর্বোচ্চ 12 MB ফাইল আপলোড করা যায়।\n- ফাইল private Drive folder-এ থাকবে; public sharing স্বয়ংক্রিয়ভাবে চালু করা হয় না।\n- Drive upload/list API: `/api/admin/files` (admin login required)।\n