# বাংলাদেশ প্রবীণ আলেম পরিচিতি

বাংলাদেশের প্রবীণ আলেমদের পরিচয়, জীবন ও দ্বীনি অবদান সম্মানের সঙ্গে সংরক্ষণের জন্য একটি বাংলা ওয়েব উদ্যোগ।

## বর্তমান কাজ

- [x] Premium, responsive Bengali public homepage
- [x] Live scholar directory API (approved profiles only)
- [x] Public information submission form → Pending record
- [x] Private admin login and review dashboard
- [x] Approve/reject workflow
- [x] Google Sheets-backed records API
- [x] Render free web service Blueprint
- [x] Private Google Drive file upload and listing API (admin-only)
- [ ] Individual scholar PDF request workflow
- [ ] Production deployment and end-to-end verification

## Privacy principles

- Only approved, publication-safe information appears publicly.
- Private home addresses, private phone numbers, submitter details and sensitive information must not be exposed.
- Submitter contact is visible only in the private admin dashboard.
- Do not add real scholar information without reliable verification and appropriate permission.
- PDF requests will be handled individually; there is no bulk public export.

## Technology

- Node.js + Express API
- Google Sheets as the current structured record store
- Render free web service (may sleep when inactive)
- Private Google Drive upload API is implemented; it becomes active after Drive API credentials and folder permissions are configured.

## Setup

Follow [SETUP.md](./SETUP.md) to create the Google Sheet, configure a Google Cloud service account, and deploy the Render Blueprint.

Required Render environment variables:
- GOOGLE_SERVICE_ACCOUNT_JSON
- GOOGLE_SHEET_ID\n- GOOGLE_DRIVE_FOLDER_ID
- ADMIN_PASSWORD
- SESSION_SECRET

Never commit service-account credentials or passwords to GitHub, and never send them in chat.

## Routes

- Public site: /
- Admin dashboard: /admin.html
- Public approved directory API: /api/scholars
- Public submission API: /api/submissions
- Health check: /api/health

The app is not production-ready until Google credentials are configured, the Records sheet is prepared, and the deployed workflow is tested end-to-end.
