# Google Sheets, Google Drive ও Render সেটআপ

## ১. Google Sheet
1. Google Sheets-এ নতুন spreadsheet তৈরি করুন।
2. প্রথম tab-এর নাম দিন Records।
3. প্রথম row-তে এই header-গুলো একই ক্রমে বসান:

id | status | name | division | district | upazila | institution | bio | submitterContact | createdAt | approvedAt | recordType | photoFileId | photoUrl | institutionAddress | meetingAvailability | meetingContact | meetingContactPublicConsent | scholarTypes | meetingContactName | meetingContactRole

4. Spreadsheet URL থেকে /d/ এবং /edit-এর মাঝের অংশটি কপি করুন। এটিই GOOGLE_SHEET_ID।

## ২. Google Drive folder
1. Google Drive-এ একটি আলাদা folder তৈরি করুন; ব্যক্তিগত archive files এখানে থাকবে।
2. Folder-টি Public করবেন না।
3. Folder URL থেকে folders/ এর পরের ID কপি করুন। এটিই GOOGLE_DRIVE_FOLDER_ID।

## ৩. Google Cloud service account
1. Google Cloud Console-এ একটি project তৈরি করুন।
2. Google Sheets API এবং Google Drive API enable করুন।
3. একটি Service Account তৈরি করে JSON key download করুন।
4. JSON key কখনো GitHub-এ commit করবেন না এবং চ্যাটে পাঠাবেন না।
5. Service Account-এর client_email-কে Google Sheet-এ Editor হিসেবে Share করুন।
6. একই client_email-কে Drive folder-এ Editor হিসেবে Share করুন।

## ৪. Render deploy
1. Render-এ New → Blueprint বেছে এই GitHub repository connect করুন।
2. Render render.yaml থেকে free web service তৈরি করবে।
3. Render Environment-এ এই variables যোগ করুন:
   - GOOGLE_SERVICE_ACCOUNT_JSON: Service Account JSON-এর সম্পূর্ণ content
   - GOOGLE_SHEET_ID: spreadsheet ID
   - GOOGLE_DRIVE_FOLDER_ID: private Drive folder ID
   - ADMIN_PASSWORD: শক্তিশালী, অন্য কোথাও ব্যবহার না করা password
   - SESSION_SECRET: কমপক্ষে 32 অক্ষরের random secret
4. Deploy শেষে /api/health খুলে ok true, sheetsConfigured true, driveConfigured true দেখুন।

## ৫. ব্যবহার
- Public site: /
- Admin dashboard: /admin.html
- Pending তথ্য যাচাই করে “অনুমোদন ও প্রকাশ” করলে তবেই পাবলিক সাইটে দেখা যাবে।
- Admin dashboard-এর Private file storage অংশে PDF/JPG/PNG (সর্বোচ্চ 12 MB) আপলোড করা যাবে।
- ফাইল Drive folder-এ private থাকবে; public sharing স্বয়ংক্রিয়ভাবে চালু হয় না।

## নিরাপত্তা
- ব্যক্তিগত ফোন, বাসার ঠিকানা, জমাদানকারীর যোগাযোগ বা অনুমতিহীন তথ্য পাবলিক করবেন না।
- Admin password ও service-account JSON কেবল Render Environment-এ রাখবেন।
- Render Free service নিষ্ক্রিয় থাকলে প্রথম request-এ চালু হতে কিছুটা সময় লাগতে পারে।
- Server restart/deploy হলে admin session শেষ হবে; আবার login করুন।

## বর্তমান সীমাবদ্ধতা
- Drive-এ private file upload ও file listing API তৈরি হয়েছে।
- ফাইল কোনো নির্দিষ্ট আলেমের প্রোফাইলের সঙ্গে attach করার workflow এবং individual PDF request system এখনো তৈরি হয়নি।
- Google credentials ও folder permission যোগ না করা পর্যন্ত Sheets/Drive সংযোগ কার্যকর হবে না।
