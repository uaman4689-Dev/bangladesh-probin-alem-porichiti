# বাংলাদেশ প্রবীণ আলেম পরিচিতি

বাংলাদেশের প্রবীণ আলেমদের পরিচয়, জীবন ও দ্বীনি অবদান সম্মানের সঙ্গে সংরক্ষণের জন্য একটি বাংলা ওয়েব উদ্যোগ।

## বর্তমান অবস্থা

- [x] Premium, responsive Bengali homepage UI
- [x] Name and location filter interaction (demo data only)
- [x] Profile preview modal
- [x] Scholar information submission form UI
- [ ] Secure admin login and review workflow
- [ ] Google OAuth + private Google Drive storage
- [ ] Google Sheets register for submitted/approved records
- [ ] Individual scholar PDF request and admin fulfillment
- [ ] Deployment and production verification

## Privacy principles

- Only approved, publication-safe information appears publicly.
- Private home addresses, private phone numbers, submitter details and sensitive information must not be exposed.
- Do not add real scholar information without reliable verification and appropriate permission.
- PDF requests are handled individually by the administrator; there is no bulk public export.

## Run locally

This first UI milestone is a static page. Open `index.html` in a browser, or serve the repository with any static web server.

The current forms and sample profiles are **demo-only**. No data is transmitted or stored yet. Google Drive/Sheets integration must be configured before accepting real submissions.

## Free-first deployment plan

Start with a free static hosting tier and Google Drive/Sheets APIs. Free hosting may sleep or have usage limits. Google OAuth credentials must be created by the project owner and stored only as hosting environment secrets; never commit credentials to this repository.
