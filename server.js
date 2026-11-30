const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const crypto = require('node:crypto');
const path = require('node:path');
const { google } = require('googleapis');
const multer = require('multer');

const app = express();
const PORT = process.env.PORT || 10000;
const COOKIE_NAME = 'alem_admin';
const SESSION_TTL = 8 * 60 * 60 * 1000;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 }, fileFilter: (req, file, cb) => cb(null, ['application/pdf','image/jpeg','image/png','image/webp'].includes(file.mimetype)) });
const REQUIRED_ENV = ['GOOGLE_SERVICE_ACCOUNT_JSON', 'GOOGLE_SHEET_ID', 'ADMIN_PASSWORD', 'SESSION_SECRET'];

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 180, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use(express.static(path.join(__dirname, 'public')));

let sheetsClient;
function getSheets() {
  if (sheetsClient) return sheetsClient;
  for (const key of REQUIRED_ENV) if (!process.env[key]) throw new Error('Server configuration missing: ' + key);
  const credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets', 'https://www.googleapis.com/auth/drive']
  });
  sheetsClient = google.sheets({ version: 'v4', auth });
  return sheetsClient;
}
const spreadsheetId = () => process.env.GOOGLE_SHEET_ID;
const range = 'recoreds!A:U';
const headers = ['id','status','name','division','district','upazila','institution','bio','submitterContact','createdAt','approvedAt','recordType','photoFileId','photoUrl','institutionAddress','meetingAvailability','meetingContact','meetingContactPublicConsent','scholarTypes','meetingContactName','meetingContactRole'];

function sign(value) {
  return crypto.createHmac('sha256', process.env.SESSION_SECRET).update(value).digest('hex');
}
function makeToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_TTL })).toString('base64url');
  return payload + '.' + sign(payload);
}
function isAdmin(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME] || (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(COOKIE_NAME + '='))?.slice(COOKIE_NAME.length + 1);
  if (!token) return res.status(401).json({ error: 'অ্যাডমিন লগইন প্রয়োজন।' });
  const [payload, signature] = token.split('.');
  const expectedSignature = payload ? sign(payload) : '';
  if (!payload || !signature || signature.length !== expectedSignature.length || !crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(signature))) return res.status(401).json({ error: 'লগইন সেশন সঠিক নয়।' });
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (data.exp < Date.now()) return res.status(401).json({ error: 'সেশনের মেয়াদ শেষ। আবার লগইন করুন।' });
  } catch { return res.status(401).json({ error: 'লগইন সেশন সঠিক নয়।' }); }
  next();
}
async function readRows() {
  const api = getSheets();
  const result = await api.spreadsheets.values.get({ spreadsheetId: spreadsheetId(), range });
  const rows = result.data.values || [];
  if (rows.length && headers.some((h, i) => rows[0][i] !== h)) {
    await api.spreadsheets.values.update({ spreadsheetId: spreadsheetId(), range: 'recoreds!A1:U1', valueInputOption: 'RAW', requestBody: { values: [headers] } });
    rows[0] = headers;
  }
  return rows;
}
async function appendRecord(record) {
  const api = getSheets();
  await api.spreadsheets.values.append({
    spreadsheetId: spreadsheetId(), range, valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS', requestBody: { values: [[
      record.id, record.status, record.name, record.division, record.district,
      record.upazila, record.institution, record.bio, record.submitterContact,
      record.createdAt, record.approvedAt || '', record.recordType || 'SCHOLAR', record.photoFileId || '', record.photoUrl || '', record.institutionAddress || '', record.meetingAvailability || '', record.meetingContact || '', record.meetingContactPublicConsent || '', record.scholarTypes || '', record.meetingContactName || '', record.meetingContactRole || ''
    ]] }
  });
}
async function updateRow(rowNumber, values) {
  const api = getSheets();
  await api.spreadsheets.values.update({
    spreadsheetId: spreadsheetId(), range: 'recoreds!A' + rowNumber + ':U' + rowNumber,
    valueInputOption: 'USER_ENTERED', requestBody: { values: [values] }
  });
}


// Member accounts use a separate worksheet and cookie from the administrator.
const MEMBER_COOKIE = 'alem_member';
const MEMBER_TTL = 7 * 24 * 60 * 60 * 1000;
const memberHeaders = ['id','status','name','phone','passwordHash','createdAt','approvedAt','bookmarks'];
async function ensureMemberSheet() {
  const api = getSheets();
  const meta = await api.spreadsheets.get({ spreadsheetId: spreadsheetId(), fields: 'sheets.properties.title' });
  const exists = (meta.data.sheets || []).some(x => x.properties?.title === 'members');
  if (!exists) {
    await api.spreadsheets.batchUpdate({ spreadsheetId: spreadsheetId(), requestBody: { requests: [{ addSheet: { properties: { title: 'members' } } }] } });
    await api.spreadsheets.values.update({ spreadsheetId: spreadsheetId(), range: 'members!A1:H1', valueInputOption: 'RAW', requestBody: { values: [memberHeaders] } });
  } else {
    const head = await api.spreadsheets.values.get({ spreadsheetId: spreadsheetId(), range: 'members!A1:H1' });
    if (!head.data.values?.length) await api.spreadsheets.values.update({ spreadsheetId: spreadsheetId(), range: 'members!A1:H1', valueInputOption: 'RAW', requestBody: { values: [memberHeaders] } });
  }
}
async function readMembers() {
  await ensureMemberSheet();
  const result = await getSheets().spreadsheets.values.get({ spreadsheetId: spreadsheetId(), range: 'members!A:H' });
  return result.data.values || [];
}
async function appendMember(row) {
  await ensureMemberSheet();
  await getSheets().spreadsheets.values.append({ spreadsheetId: spreadsheetId(), range: 'members!A:H', valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS', requestBody: { values: [row] } });
}
async function updateMember(rowNumber, row) {
  await getSheets().spreadsheets.values.update({ spreadsheetId: spreadsheetId(), range: 'members!A'+rowNumber+':H'+rowNumber, valueInputOption: 'RAW', requestBody: { values: [row] } });
}
function memberToken(id) {
  const payload = Buffer.from(JSON.stringify({ id, exp: Date.now() + MEMBER_TTL })).toString('base64url');
  return payload + '.' + sign('member:' + payload);
}
function getCookie(req, name) {
  return (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(name + '='))?.slice(name.length + 1) || '';
}
function isMember(req, res, next) {
  const token = getCookie(req, MEMBER_COOKIE);
  if (!token) return res.status(401).json({ error: 'সদস্য হিসেবে লগইন করুন।' });
  const [payload, signature] = token.split('.');
  const expected = payload ? sign('member:' + payload) : '';
  if (!payload || !signature || signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return res.status(401).json({ error: 'সদস্য সেশন সঠিক নয়।' });
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!data.id || data.exp < Date.now()) return res.status(401).json({ error: 'সদস্য সেশনের মেয়াদ শেষ। আবার লগইন করুন।' });
    req.memberId = data.id;
    next();
  } catch { return res.status(401).json({ error: 'সদস্য সেশন সঠিক নয়।' }); }
}
async function currentMember(req) {
  const rows = await readMembers();
  const index = rows.findIndex((r,i) => i > 0 && r[0] === req.memberId);
  if (index < 1) return null;
  return { rowNumber:index+1, row:rows[index] };
}
function normalizePhone(value) {
  let p = String(value || '').replace(/[\\s().-]/g, '');
  if (p.startsWith('+88')) p = p.slice(3);
  else if (p.startsWith('0088')) p = p.slice(4);
  return p;
}
app.post('/api/member/register', rateLimit({ windowMs: 60*60*1000, limit: 5 }), async (req,res) => {
  try {
    const name = String(req.body?.name || '').trim().slice(0,100);
    const phone = normalizePhone(req.body?.phone);
    const password = String(req.body?.password || '');
    if (!name || !/^01[3-9]\\d{8}$/.test(phone)) return res.status(400).json({error:'সঠিক নাম ও বাংলাদেশের ১১ সংখ্যার মোবাইল নম্বর দিন।'});
    if (password.length < 8 || password.length > 128) return res.status(400).json({error:'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।'});
    const rows = await readMembers();
    if (rows.slice(1).some(r => normalizePhone(r[3]) === phone)) return res.status(409).json({error:'এই মোবাইল নম্বর দিয়ে ইতিমধ্যে অ্যাকাউন্ট খোলা হয়েছে।'});
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    const id = crypto.randomUUID();
    await appendMember([id,'PENDING',name,phone,salt+':'+hash,new Date().toISOString(),'','[]']);
    res.status(201).json({ok:true,message:'নিবন্ধন জমা হয়েছে। অ্যাডমিন অনুমোদন করলে লগইন করতে পারবেন।'});
  } catch(err) { console.error('Member register:',err); res.status(503).json({error:'নিবন্ধন করা যাচ্ছে না। পরে আবার চেষ্টা করুন।'}); }
});
app.post('/api/member/login', rateLimit({windowMs:15*60*1000,limit:8}), async (req,res) => {
  try {
    const phone=normalizePhone(req.body?.phone), password=String(req.body?.password || '');
    const rows=await readMembers();
    const index=rows.findIndex((r,i)=>i>0 && normalizePhone(r[3])===phone);
    if(index<1) return res.status(401).json({error:'মোবাইল নম্বর বা পাসওয়ার্ড সঠিক নয়।'});
    const row=rows[index], parts=String(row[4]||'').split(':');
    if(parts.length!==2) return res.status(401).json({error:'মোবাইল নম্বর বা পাসওয়ার্ড সঠিক নয়।'});
    const actual=crypto.scryptSync(password,parts[0],64);
    const expected=Buffer.from(parts[1],'hex');
    if(actual.length!==expected.length || !crypto.timingSafeEqual(actual,expected)) return res.status(401).json({error:'মোবাইল নম্বর বা পাসওয়ার্ড সঠিক নয়।'});
    if(row[1]!=='APPROVED') return res.status(403).json({error:row[1]==='REJECTED'?'আপনার নিবন্ধন অনুমোদিত হয়নি। Admin-এর সঙ্গে যোগাযোগ করুন।':'আপনার অ্যাকাউন্ট এখনো অ্যাডমিন অনুমোদনের অপেক্ষায় আছে।'});
    res.setHeader('Set-Cookie',MEMBER_COOKIE+'='+memberToken(row[0])+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=604800');
    res.json({ok:true});
  } catch(err) { console.error('Member login:',err); res.status(503).json({error:'লগইন করা যাচ্ছে না। পরে চেষ্টা করুন।'}); }
});
app.post('/api/member/logout',(req,res)=>{res.setHeader('Set-Cookie',MEMBER_COOKIE+'=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');res.json({ok:true});});
app.get('/api/member/me',isMember,async(req,res)=>{
  try{const m=await currentMember(req);if(!m||m.row[1]!=='APPROVED')return res.status(401).json({error:'সদস্য অ্যাকাউন্ট পাওয়া যায়নি।'});res.set('Cache-Control','no-store');res.json({member:{id:m.row[0],name:m.row[2],phone:m.row[3],createdAt:m.row[5],bookmarks:JSON.parse(m.row[7]||'[]')}});}
  catch(err){console.error(err);res.status(503).json({error:'সদস্য তথ্য লোড করা যায়নি।'});}
});
app.put('/api/member/profile',isMember,async(req,res)=>{
  try{const m=await currentMember(req);if(!m||m.row[1]!=='APPROVED')return res.status(401).json({error:'সদস্য অ্যাকাউন্ট পাওয়া যায়নি।'});const name=String(req.body?.name||'').trim().slice(0,100);if(!name)return res.status(400).json({error:'নাম ফাঁকা রাখা যাবে না।'});m.row[2]=name;await updateMember(m.rowNumber,m.row.slice(0,8));res.json({ok:true,message:'প্রোফাইল আপডেট হয়েছে।'});}
  catch(err){console.error(err);res.status(503).json({error:'প্রোফাইল আপডেট করা যায়নি।'});}
});
app.put('/api/member/bookmarks',isMember,async(req,res)=>{
  try{const m=await currentMember(req);if(!m||m.row[1]!=='APPROVED')return res.status(401).json({error:'সদস্য অ্যাকাউন্ট পাওয়া যায়নি।'});const ids=Array.isArray(req.body?.ids)?[...new Set(req.body.ids.map(x=>String(x).slice(0,80)))].slice(0,200):[];const rows=await readRows();const live=new Set(rows.slice(1).filter(r=>r[1]==='APPROVED'&&(r[11]||'SCHOLAR')==='SCHOLAR').map(r=>r[0]));const valid=ids.filter(id=>live.has(id));m.row[7]=JSON.stringify(valid);await updateMember(m.rowNumber,m.row.slice(0,8));res.json({ok:true,bookmarks:valid});}
  catch(err){console.error(err);res.status(503).json({error:'সংরক্ষিত আলেম আপডেট করা যায়নি।'});}
});
app.get('/api/member/activity',isMember,async(req,res)=>{
  try{const m=await currentMember(req);if(!m||m.row[1]!=='APPROVED')return res.status(401).json({error:'সদস্য অ্যাকাউন্ট পাওয়া যায়নি।'});const rows=await readRows();const phone=normalizePhone(m.row[3]);const submissions=rows.slice(1).filter(r=>(r[11]||'SCHOLAR')==='SCHOLAR'&&normalizePhone(String(r[8]||'').split('|')[0])===phone).map(r=>({id:r[0],name:r[2],status:r[1],createdAt:r[9]}));const meetings=rows.slice(1).filter(r=>r[11]==='MEETING_REQUEST'&&normalizePhone(r[8])===phone).map(r=>({id:r[0],scholarName:r[2],status:r[1],createdAt:r[9]}));res.set('Cache-Control','no-store');res.json({submissions,meetings});}
  catch(err){console.error(err);res.status(503).json({error:'সদস্য কার্যক্রম লোড করা যায়নি।'});}
});
app.get('/api/admin/members',isAdmin,async(req,res)=>{
  try{const rows=await readMembers();const members=rows.slice(1).map((r,i)=>({rowNumber:i+2,id:r[0],status:r[1],name:r[2],phone:r[3],createdAt:r[5]})).filter(m=>m.id);res.json({members});}
  catch(err){console.error(err);res.status(503).json({error:'সদস্য তালিকা লোড করা যায়নি।'});}
});
app.post('/api/admin/members/:rowNumber/status',isAdmin,async(req,res)=>{
  try{const n=Number(req.params.rowNumber),status=req.body?.status;if(!Number.isInteger(n)||n<2||!['APPROVED','REJECTED','SUSPENDED'].includes(status))return res.status(400).json({error:'সদস্যের অবস্থা সঠিক নয়।'});const rows=await readMembers(),row=rows[n-1];if(!row||!row[0])return res.status(404).json({error:'সদস্য পাওয়া যায়নি।'});while(row.length<8)row.push('');row[1]=status;if(status==='APPROVED'&&!row[6])row[6]=new Date().toISOString();await updateMember(n,row.slice(0,8));res.json({ok:true,message:status==='APPROVED'?'সদস্য অ্যাকাউন্ট অনুমোদিত হয়েছে।':status==='SUSPENDED'?'সদস্য অ্যাকাউন্ট স্থগিত করা হয়েছে।':'নিবন্ধন বাতিল করা হয়েছে।'});}
  catch(err){console.error(err);res.status(503).json({error:'সদস্যের অবস্থা পরিবর্তন করা যায়নি।'});}
});

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'alem-archive', sheetsConfigured: Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON && process.env.GOOGLE_SHEET_ID), driveConfigured: Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON && process.env.GOOGLE_DRIVE_FOLDER_ID) }));

app.get('/api/scholars', async (req, res) => {
  try {
    const rows = await readRows();
    const records = rows.slice(1).filter(r => r[1] === 'APPROVED' && (r[11] || 'SCHOLAR') === 'SCHOLAR')
      .map(r => ({ id:r[0], name:r[2], division:r[3], district:r[4], upazila:r[5], institution:r[6], bio:r[7], approvedAt:r[10], photoUrl:r[12] ? '/api/photo/' + encodeURIComponent(r[12]) : (r[13] || ''), institutionAddress:r[14] || '', meetingAvailability:r[15] || 'ASK', meetingContact:(r[16] && r[17] === 'YES' && r[15] === 'YES') ? r[16] : '', meetingContactName:(r[19] && r[17] === 'YES' && r[15] === 'YES') ? r[19] : '', meetingContactRole:(r[20] && r[17] === 'YES' && r[15] === 'YES') ? r[20] : '', scholarTypes:r[18] || '' }));
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ scholars: records });
  } catch (err) { console.error(err); res.status(503).json({ error: 'তথ্যভান্ডার এখন পাওয়া যাচ্ছে না।' }); }
});

app.post('/api/submissions', rateLimit({ windowMs: 60 * 60 * 1000, limit: 8 }), upload.single('photo'), async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.name || '').trim().slice(0, 120);
    if (!name) return res.status(400).json({ error: 'আলেমের নাম দেওয়া আবশ্যক।' });
    if (req.file && (!['image/jpeg','image/png','image/webp'].includes(req.file.mimetype) || req.file.size > 5 * 1024 * 1024)) return res.status(400).json({ error: 'শুধু JPG, PNG বা WebP ছবি দিন; সর্বোচ্চ ৫ MB।' });
    let photoFileId = '';
    let photoUploadWarning = false;
    if (req.file) {
      try {
        const drive = getDriveOAuth();
        const photo = await drive.files.create({ requestBody: { name: 'scholar-' + crypto.randomUUID() + path.extname(req.file.originalname).toLowerCase(), mimeType: req.file.mimetype, parents: [process.env.GOOGLE_DRIVE_FOLDER_ID], description: 'Private scholar photo; pending admin approval' }, media: { mimeType: req.file.mimetype, body: require('stream').Readable.from(req.file.buffer) }, fields: 'id', supportsAllDrives: true });
        photoFileId = photo.data.id;
      } catch (photoErr) {
        photoUploadWarning = true;
        console.error('Scholar photo upload failed; saving text submission without photo:', photoErr.message);
      }
    }
    const record = {
      id: crypto.randomUUID(), status: 'PENDING', name, photoFileId,
      division: String(body.division || '').trim().slice(0, 80),
      district: String(body.district || '').trim().slice(0, 80),
      upazila: String(body.upazila || '').trim().slice(0, 80),
      institution: String(body.institution || '').trim().slice(0, 180),
      institutionAddress: String(body.institutionAddress || '').trim().slice(0, 300),
      meetingAvailability: ['YES','NO','ASK'].includes(body.meetingAvailability) ? body.meetingAvailability : 'ASK',
      meetingContact: String(body.meetingContact || '').trim().slice(0, 40),
      meetingContactPublicConsent: body.meetingContactPublicConsent === 'YES' ? 'YES' : 'NO',
      meetingContactName: String(body.meetingContactName || '').trim().slice(0, 120),
      meetingContactRole: String(body.meetingContactRole || '').trim().slice(0, 120),
      bio: String(body.bio || '').trim().slice(0, 5000),
      submitterContact: [String(body.submitterContact || '').trim(), String(body.helperAddress || '').trim() ? 'সহযোগীর ঠিকানা: ' + String(body.helperAddress).trim().slice(0,300) : ''].filter(Boolean).join(' | ').slice(0, 480),
      createdAt: new Date().toISOString(), recordType: 'SCHOLAR', scholarTypes: Array.isArray(body.scholarTypes) ? body.scholarTypes.filter(x => ['ইমাম','ওয়ায়েজ','উস্তাদ','লেখক','মুফতি','মুহাদ্দিস','মুফাসসির','খতিব','শিক্ষাবিদ','অন্যান্য'].includes(x)).join(', ') : String(body.scholarTypes || '').slice(0,200), photoFileId
    };
    await appendRecord(record);
    res.status(201).json({ ok: true, message: photoUploadWarning ? 'তথ্য জমা হয়েছে। তবে ছবিটি সংরক্ষণ হয়নি; পরে Admin ছবিটি যোগ করবেন।' : 'তথ্য জমা হয়েছে। যাচাই শেষে প্রকাশ করা হবে।', photoUploadWarning, id: record.id });
  } catch (err) { console.error(err); res.status(503).json({ error: 'এখন তথ্য জমা নেওয়া যাচ্ছে না। পরে আবার চেষ্টা করুন।' }); }
});


app.post('/api/meeting-requests', rateLimit({ windowMs: 60 * 60 * 1000, limit: 5 }), async (req, res) => {
  try {
    const body = req.body || {};
    const scholarName = String(body.scholarName || '').trim().slice(0, 120);
    const visitorName = String(body.visitorName || '').trim().slice(0, 120);
    const phone = String(body.phone || '').trim().slice(0, 40);
    if (!scholarName || !visitorName || !phone) return res.status(400).json({ error: 'আলেমের নাম, আপনার নাম ও যোগাযোগ নম্বর আবশ্যক।' });
    const record = {
      id: crypto.randomUUID(), status: 'PENDING', name: scholarName,
      division: '', district: '', upazila: '', institution: '',
      bio: 'সাক্ষাতের অনুরোধকারী: ' + visitorName + '\nউদ্দেশ্য/বার্তা: ' + String(body.message || '').trim().slice(0, 1000),
      submitterContact: phone, createdAt: new Date().toISOString(),
      recordType: 'MEETING_REQUEST'
    };
    await appendRecord(record);
    res.status(201).json({ ok: true, id: record.id, message: 'সাক্ষাতের অনুরোধ জমা হয়েছে। অনুরোধ নম্বরটি সংরক্ষণ করুন: ' + record.id });
  } catch (err) { console.error(err); res.status(503).json({ error: 'অনুরোধ জমা নেওয়া যাচ্ছে না। পরে চেষ্টা করুন।' }); }
});

app.post('/api/admin/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 8 }), (req, res) => {
  const password = String(req.body?.password || '');
  const expected = process.env.ADMIN_PASSWORD || '';
  const a = Buffer.from(password), b = Buffer.from(expected);
  if (!expected || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'পাসওয়ার্ড সঠিক নয়।' });
  res.setHeader('Set-Cookie', COOKIE_NAME + '=' + makeToken() + '; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800');
  res.json({ ok: true });
});
app.post('/api/admin/logout', (req, res) => {
  res.setHeader('Set-Cookie', COOKIE_NAME + '=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/admin/submissions', isAdmin, async (req, res) => {
  try {
    const rows = await readRows();
    const submissions = rows.slice(1).map((r, i) => ({ rowNumber: i + 2, id:r[0], status:r[1], name:r[2], division:r[3], district:r[4], upazila:r[5], institution:r[6], institutionAddress:r[14] || '', meetingAvailability:r[15] || 'ASK', meetingContact:r[16] || '', meetingContactPublicConsent:r[17] || 'NO', meetingContactName:r[19] || '', meetingContactRole:r[20] || '', bio:r[7], submitterContact:r[8], createdAt:r[9], recordType:r[11] || 'SCHOLAR', photoFileId:r[12] || '' })).filter(r => r.status === 'PENDING' && (r.recordType || 'SCHOLAR') === 'SCHOLAR');
    res.json({ submissions });
  } catch (err) { console.error(err); res.status(503).json({ error: 'তালিকা লোড করা যায়নি।' }); }
});

app.get('/api/admin/scholars', isAdmin, async (req, res) => {
  try {
    const rows = await readRows();
    const scholars = rows.slice(1).map((r, i) => ({
      rowNumber: i + 2, id:r[0], status:r[1], name:r[2], division:r[3], district:r[4],
      upazila:r[5], institution:r[6], bio:r[7], createdAt:r[9],
      institutionAddress:r[14] || '', meetingAvailability:r[15] || 'ASK',
      meetingContact:r[16] || '', meetingContactPublicConsent:r[17] || 'NO',
      scholarTypes:r[18] || '', meetingContactName:r[19] || '', meetingContactRole:r[20] || ''
    })).filter(r => r.status === 'APPROVED' && (rows[r.rowNumber - 1]?.[11] || 'SCHOLAR') === 'SCHOLAR' && r.id && r.name);
    res.json({ scholars });
  } catch (err) { console.error(err); res.status(503).json({ error: 'প্রকাশিত পরিচিতি লোড করা যায়নি।' }); }
});
app.put('/api/admin/scholars/:id', isAdmin, async (req, res) => {
  try {
    const rows = await readRows();
    const index = rows.findIndex((r, i) => i > 0 && r[0] === req.params.id && r[1] === 'APPROVED' && (r[11] || 'SCHOLAR') === 'SCHOLAR');
    if (index < 1) return res.status(404).json({ error: 'প্রকাশিত আলেমের তথ্য পাওয়া যায়নি।' });
    const current = rows[index];
    while (current.length < headers.length) current.push('');
    const b = req.body || {};
    const fields = [
      ['name',2,120],['division',3,80],['district',4,80],['upazila',5,80],
      ['institution',6,180],['bio',7,5000],['institutionAddress',14,300],
      ['meetingAvailability',15,3],['meetingContact',16,40],
      ['meetingContactPublicConsent',17,3],['scholarTypes',18,200],
      ['meetingContactName',19,120],['meetingContactRole',20,120]
    ];
    for (const [key,col,max] of fields) {
      if (Object.prototype.hasOwnProperty.call(b,key)) {
        let value = String(b[key] ?? '').trim().slice(0,max);
        if (key === 'meetingAvailability' && !['YES','NO','ASK'].includes(value)) value = 'ASK';
        if (key === 'meetingContactPublicConsent' && !['YES','NO'].includes(value)) value = 'NO';
        current[col] = value;
      }
    }
    if (!current[2]) return res.status(400).json({ error: 'আলেমের নাম ফাঁকা রাখা যাবে না।' });
    await updateRow(index + 1, current.slice(0, headers.length));
    res.json({ ok:true, message:'আলেমের তথ্য আপডেট হয়েছে।' });
  } catch (err) { console.error(err); res.status(503).json({ error:'তথ্য আপডেট করা যায়নি।' }); }
});
app.delete('/api/admin/scholars/:id', isAdmin, async (req, res) => {
  try {
    const rows = await readRows();
    const index = rows.findIndex((r, i) => i > 0 && r[0] === req.params.id && r[1] === 'APPROVED' && (r[11] || 'SCHOLAR') === 'SCHOLAR');
    if (index < 1) return res.status(404).json({ error:'প্রকাশিত আলেমের তথ্য পাওয়া যায়নি।' });
    const current = rows[index];
    while (current.length < headers.length) current.push('');
    current[1] = 'DELETED';
    await updateRow(index + 1, current.slice(0, headers.length));
    res.json({ ok:true, message:'পরিচিতিটি প্রকাশনা থেকে সরানো হয়েছে।' });
  } catch (err) { console.error(err); res.status(503).json({ error:'পরিচিতি মুছে ফেলা যায়নি।' }); }
});

app.get('/api/admin/meeting-requests', isAdmin, async (req, res) => {
  try {
    const rows = await readRows();
    const requests = rows.slice(1).map((r, i) => ({
      rowNumber: i + 2, id: r[0], status: r[1], scholarName: r[2],
      visitorDetails: r[7] || '', phone: r[8] || '', createdAt: r[9] || ''
    })).filter(r => r.id && rows[r.rowNumber - 1]?.[11] === 'MEETING_REQUEST');
    res.json({ requests });
  } catch (err) { console.error(err); res.status(503).json({ error: 'সাক্ষাৎ অনুরোধের তালিকা লোড করা যায়নি।' }); }
});
app.post('/api/admin/meeting-requests/:rowNumber/status', isAdmin, async (req, res) => {
  try {
    const rowNumber = Number(req.params.rowNumber);
    const status = req.body?.status;
    if (!Number.isInteger(rowNumber) || rowNumber < 2) return res.status(400).json({ error: 'রেকর্ড নম্বর সঠিক নয়।' });
    if (!['APPROVED','REJECTED','COMPLETED'].includes(status)) return res.status(400).json({ error: 'সাক্ষাৎ অনুরোধের অবস্থা সঠিক নয়।' });
    const rows = await readRows();
    const current = rows[rowNumber - 1];
    if (!current || current[11] !== 'MEETING_REQUEST') return res.status(404).json({ error: 'সাক্ষাৎ অনুরোধ পাওয়া যায়নি।' });
    while (current.length < headers.length) current.push('');
    current[1] = status;
    current[10] = new Date().toISOString();
    await updateRow(rowNumber, current.slice(0, headers.length));
    res.json({ ok: true, message: status === 'APPROVED' ? 'সাক্ষাৎ অনুরোধ গ্রহণ করা হয়েছে।' : status === 'COMPLETED' ? 'সাক্ষাৎ সম্পন্ন হিসেবে চিহ্নিত হয়েছে।' : 'সাক্ষাৎ অনুরোধ বাতিল করা হয়েছে।' });
  } catch (err) { console.error(err); res.status(503).json({ error: 'সাক্ষাৎ অনুরোধের অবস্থা সংরক্ষণ করা যায়নি।' }); }
});
app.get('/api/meeting-requests/:id/status', async (req, res) => {
  try {
    const phone = String(req.query.phone || '').trim();
    if (!phone) return res.status(400).json({ error: 'অনুরোধের সময় দেওয়া ফোন নম্বর দিন।' });
    const rows = await readRows();
    const row = rows.slice(1).find(r => r[0] === req.params.id && r[11] === 'MEETING_REQUEST' && String(r[8] || '').trim() === phone);
    if (!row) return res.status(404).json({ error: 'অনুরোধ নম্বর বা ফোন নম্বর মেলেনি।' });
    const labels = { PENDING: 'পর্যালোচনায় আছে', APPROVED: 'অনুরোধ গ্রহণ করা হয়েছে; যোগাযোগের ব্যবস্থা করা হবে', REJECTED: 'অনুরোধ গ্রহণ করা সম্ভব হয়নি', COMPLETED: 'সাক্ষাৎ সম্পন্ন হয়েছে' };
    res.set('Cache-Control', 'no-store');
    res.json({ id: row[0], scholarName: row[2], status: row[1], statusText: labels[row[1]] || 'অবস্থা আপডেট হয়নি', createdAt: row[9] });
  } catch (err) { console.error(err); res.status(503).json({ error: 'অবস্থা যাচাই করা যাচ্ছে না।' }); }
});

app.post('/api/admin/submissions/:rowNumber/decision', isAdmin, async (req, res) => {
  try {
    const rowNumber = Number(req.params.rowNumber);
    if (!Number.isInteger(rowNumber) || rowNumber < 2) return res.status(400).json({ error: 'রেকর্ড নম্বর সঠিক নয়।' });
    const decision = req.body?.decision;
    if (!['APPROVED','REJECTED'].includes(decision)) return res.status(400).json({ error: 'সিদ্ধান্ত সঠিক নয়।' });
    const rows = await readRows();
    const current = rows[rowNumber - 1];
    if (!current || current[1] !== 'PENDING' || (current[11] || 'SCHOLAR') !== 'SCHOLAR') return res.status(409).json({ error: 'এই পরিচিতিটি আর Pending অবস্থায় নেই। তালিকা রিফ্রেশ করুন।' });
    current[1] = decision;
    current[10] = decision === 'APPROVED' ? new Date().toISOString() : '';
    while (current.length < headers.length) current.push('');
    if (decision === 'APPROVED' && current[12]) current[13] = '/api/photo/' + encodeURIComponent(current[12]);
    while (current.length < headers.length) current.push('');
    await updateRow(rowNumber, current.slice(0, headers.length));
    res.json({ ok: true, message: decision === 'APPROVED' ? 'পরিচিতি অনুমোদিত হয়েছে।' : 'তথ্যটি বাতিল করা হয়েছে।' });
  } catch (err) { console.error(err); res.status(503).json({ error: 'সিদ্ধান্ত সংরক্ষণ করা যায়নি।' }); }
});


function getDriveOAuth() {
  for (const key of ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_OAUTH_REFRESH_TOKEN', 'GOOGLE_DRIVE_FOLDER_ID']) {
    if (!process.env[key]) throw new Error('Google Drive OAuth configuration missing: ' + key);
  }
  const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI || ('https://' + process.env.RENDER_EXTERNAL_HOSTNAME + '/api/admin/google/callback');
  const auth = new google.auth.OAuth2(process.env.GOOGLE_OAUTH_CLIENT_ID, process.env.GOOGLE_OAUTH_CLIENT_SECRET, redirectUri);
  auth.setCredentials({ refresh_token: process.env.GOOGLE_OAUTH_REFRESH_TOKEN });
  return google.drive({ version: 'v3', auth });
}
function oauthState() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + 10 * 60 * 1000 })).toString('base64url');
  return payload + '.' + sign('google:' + payload);
}
function validOauthState(value) {
  const [payload, signature] = String(value || '').split('.');
  const expected = payload ? sign('google:' + payload) : '';
  if (!payload || !signature || signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return false;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now(); } catch { return false; }
}
app.get('/api/admin/google/connect', isAdmin, (req, res) => {
  try {
    for (const key of ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET']) if (!process.env[key]) throw new Error(key + ' is not configured');
    const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI || ('https://' + process.env.RENDER_EXTERNAL_HOSTNAME + '/api/admin/google/callback');
    const auth = new google.auth.OAuth2(process.env.GOOGLE_OAUTH_CLIENT_ID, process.env.GOOGLE_OAUTH_CLIENT_SECRET, redirectUri);
    const url = auth.generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: ['https://www.googleapis.com/auth/drive'], state: oauthState() });
    res.redirect(url);
  } catch (err) { console.error('Google OAuth connect error:', err.message); res.status(503).send('Google OAuth credentials are not configured in Render yet.'); }
});
app.get('/api/admin/google/callback', async (req, res) => {
  try {
    if (!validOauthState(req.query.state)) return res.status(400).send('নিরাপত্তা যাচাই ব্যর্থ হয়েছে। Admin panel থেকে আবার Connect করুন।');
    if (!req.query.code) return res.status(400).send('Google অনুমতি পাওয়া যায়নি। আবার চেষ্টা করুন।');
    const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI || ('https://' + process.env.RENDER_EXTERNAL_HOSTNAME + '/api/admin/google/callback');
    const auth = new google.auth.OAuth2(process.env.GOOGLE_OAUTH_CLIENT_ID, process.env.GOOGLE_OAUTH_CLIENT_SECRET, redirectUri);
    const { tokens } = await auth.getToken(String(req.query.code));
    if (!tokens.refresh_token) return res.status(400).send('Google refresh token দেয়নি। Google Account থেকে app access revoke করে আবার Connect করুন।');
    const token = String(tokens.refresh_token).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
    res.setHeader('Cache-Control', 'no-store');
    res.send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Drive connection</title><main style="font:16px system-ui;max-width:760px;margin:40px auto;padding:20px"><h2>Google Drive অনুমতি সফল হয়েছে</h2><p>নিচের Refresh Token কপি করে Render → Environment-এ <b>GOOGLE_OAUTH_REFRESH_TOKEN</b> নামে Secret হিসেবে যোগ করুন। এটি কাউকে দেবেন না, GitHub-এ রাখবেন না।</p><textarea id="t" style="width:100%;height:110px" readonly>' + token + '</textarea><p><button onclick="navigator.clipboard.writeText(document.getElementById(\'t\').value)">Copy token</button></p><p>তারপর Render-এ Save Changes দিন। Deploy/Restart হলে Drive upload চালু হবে।</p><a href="/admin.html">Admin Panel</a></main>');
  } catch (err) { console.error('Google OAuth callback failed:', err.message); res.status(503).send('Google Drive সংযোগ সম্পন্ন হয়নি। Admin panel থেকে আবার চেষ্টা করুন।'); }
});
app.post('/api/admin/files', isAdmin, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'PDF, JPG বা PNG ফাইল নির্বাচন করুন (সর্বোচ্চ ১২ MB)।' });
    const drive = getDriveOAuth();
    const safeName = req.file.originalname.replace(/[\\/\\\\]/g, '_').slice(0, 150);
    const result = await drive.files.create({
      requestBody: { name: safeName, mimeType: req.file.mimetype, parents: [process.env.GOOGLE_DRIVE_FOLDER_ID], description: 'Private archive upload; uploaded via admin panel' },
      media: { mimeType: req.file.mimetype, body: require('stream').Readable.from(req.file.buffer) },
      fields: 'id,name,mimeType,size,createdTime,webViewLink', supportsAllDrives: true
    });
    res.status(201).json({ ok: true, file: { id: result.data.id, name: result.data.name, mimeType: result.data.mimeType, size: result.data.size, createdTime: result.data.createdTime } });
  } catch (err) { console.error(err); res.status(503).json({ error: 'Drive-এ ফাইল সংরক্ষণ করা যায়নি। Drive folder permission ও credentials পরীক্ষা করুন।' }); }
});
app.get('/api/admin/files', isAdmin, async (req, res) => {
  try {
    const drive = getDriveOAuth();
    const result = await drive.files.list({
      q: "'" + process.env.GOOGLE_DRIVE_FOLDER_ID + "' in parents and trashed=false and description = 'Private archive upload; uploaded via admin panel'",
      pageSize: 50, orderBy: 'createdTime desc',
      fields: 'files(id,name,mimeType,size,createdTime,description,parents)', includeItemsFromAllDrives: true, supportsAllDrives: true
    });
    res.json({ files: result.data.files || [] });
  } catch (err) { console.error(err); res.status(503).json({ error: 'Drive ফাইলের তালিকা পাওয়া যায়নি।' }); }
});

app.delete('/api/admin/files/:fileId', isAdmin, async (req, res) => {
  try {
    const drive = getDriveOAuth();
    const meta = await drive.files.get({
      fileId: req.params.fileId,
      fields: 'id,name,description,parents,trashed',
      supportsAllDrives: true
    });
    const parents = meta.data.parents || [];
    if (!parents.includes(process.env.GOOGLE_DRIVE_FOLDER_ID) || meta.data.description !== 'Private archive upload; uploaded via admin panel' || meta.data.trashed) {
      return res.status(404).json({ error: 'এই ফাইলটি অ্যাডমিনের ব্যক্তিগত আপলোড তালিকায় পাওয়া যায়নি।' });
    }
    await drive.files.delete({ fileId: req.params.fileId, supportsAllDrives: true });
    res.json({ ok: true, message: 'ফাইলটি Google Drive থেকে স্থায়ীভাবে মুছে ফেলা হয়েছে।' });
  } catch (err) {
    console.error('Drive file delete failed:', err.message);
    res.status(503).json({ error: 'Google Drive থেকে ফাইল মুছতে পারেনি। অনুমতি ও ফাইলের অবস্থা পরীক্ষা করুন।' });
  }
});

app.get('/api/photo/:fileId', async (req, res) => {
  try {
    const drive = getDriveOAuth();
    const meta = await drive.files.get({ fileId: req.params.fileId, fields: 'mimeType', supportsAllDrives: true });
    if (!String(meta.data.mimeType || '').startsWith('image/')) return res.status(404).end();
    const result = await drive.files.get({ fileId: req.params.fileId, alt: 'media', supportsAllDrives: true }, { responseType: 'stream' });
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Content-Type', meta.data.mimeType);
    result.data.pipe(res);
  } catch (err) { console.error('Public scholar photo error:', err.message); res.status(404).end(); }
});

app.get('/api/admin/photo/:fileId', isAdmin, async (req, res) => {
  try {
    const drive = getDriveOAuth();
    const result = await drive.files.get({ fileId: req.params.fileId, alt: 'media', supportsAllDrives: true }, { responseType: 'stream' });
    res.setHeader('Content-Type', result.headers['content-type'] || 'image/jpeg');
    result.data.pipe(res);
  } catch (err) { console.error(err); res.status(404).end(); }
});

app.get('/api/admin/session', isAdmin, (req, res) => res.json({ ok: true }));
app.get(/.*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.listen(PORT, () => console.log('Archive server listening on ' + PORT));
