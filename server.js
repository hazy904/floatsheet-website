const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = 3000;
const DB_FILE = path.join(__dirname, 'data', 'db.json');

function readDB() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
      fs.writeFileSync(DB_FILE, JSON.stringify({ users: [], contacts: [] }));
    }
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch(e) { return { users: [], contacts: [] }; }
}

function writeDB(data) {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: 'floatsheet-secret-2024',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 }
}));

const requireAuth = (req, res, next) => req.session.userId ? next() : res.status(401).json({ error: 'Not authenticated' });

app.post('/api/register', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.json({ error: 'All fields required' });
  if (password.length < 6) return res.json({ error: 'Password must be 6+ characters' });
  const db = readDB();
  if (db.users.find(u => u.email === email)) return res.json({ error: 'Email already registered' });
  const hash = await bcrypt.hash(password, 10);
  const user = { id: Date.now().toString(), name, email, password: hash, plan: 'free', createdAt: new Date().toISOString(), downloads: 0 };
  db.users.push(user);
  writeDB(db);
  req.session.userId = user.id;
  res.json({ success: true, user: { id: user.id, name: user.name, email: user.email, plan: user.plan } });
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  const db = readDB();
  const user = db.users.find(u => u.email === email);
  if (!user) return res.json({ error: 'No account with that email' });
  const valid = await bcrypt.compare(password, user.password);
  if (!valid) return res.json({ error: 'Incorrect password' });
  req.session.userId = user.id;
  res.json({ success: true, user: { id: user.id, name: user.name, email: user.email, plan: user.plan, downloads: user.downloads, licenseKey: user.licenseKey } });
});

app.post('/api/logout', (req, res) => { req.session.destroy(); res.json({ success: true }); });

app.get('/api/me', (req, res) => {
  if (!req.session.userId) return res.json({ user: null });
  const db = readDB();
  const user = db.users.find(u => u.id === req.session.userId);
  if (!user) return res.json({ user: null });
  res.json({ user: { id: user.id, name: user.name, email: user.email, plan: user.plan, downloads: user.downloads, licenseKey: user.licenseKey, createdAt: user.createdAt } });
});

app.post('/api/download', requireAuth, (req, res) => {
  const db = readDB();
  const user = db.users.find(u => u.id === req.session.userId);
  if (!user) return res.status(401).json({ error: 'Not found' });
  user.downloads = (user.downloads || 0) + 1;
  writeDB(db);
  // Copy zip if available
  const zipSrc = '/mnt/user-data/outputs/FloatSheet-Chrome-Extension.zip';
  const zipDst = path.join(__dirname, 'public', 'FloatSheet-Chrome-Extension.zip');
  if (!fs.existsSync(zipDst) && fs.existsSync(zipSrc)) {
    try { fs.copyFileSync(zipSrc, zipDst); } catch(e) {}
  }
  res.json({ success: true, downloadUrl: '/FloatSheet-Chrome-Extension.zip', plan: user.plan,
    message: user.plan === 'free' ? 'Free version — CSV only, 50 rows' : 'Pro version — all features!' });
});

app.post('/api/upgrade', requireAuth, (req, res) => {
  const { plan } = req.body;
  const db = readDB();
  const user = db.users.find(u => u.id === req.session.userId);
  if (!user) return res.status(401).json({ error: 'Not found' });
  user.plan = plan || 'pro';
  user.licenseKey = 'FS-' + Math.random().toString(36).substr(2,8).toUpperCase() + '-' + Math.random().toString(36).substr(2,4).toUpperCase();
  writeDB(db);
  res.json({ success: true, plan: user.plan, licenseKey: user.licenseKey });
});

app.post('/api/contact', (req, res) => {
  const { name, email, message, subject } = req.body;
  if (!name || !email || !message) return res.json({ error: 'All fields required' });
  const db = readDB();
  db.contacts.push({ name, email, subject, message, createdAt: new Date().toISOString() });
  writeDB(db);
  res.json({ success: true, message: "Thanks! We'll reply within 24 hours." });
});

app.get('/api/stats', (req, res) => {
  const db = readDB();
  res.json({ users: db.users.length, downloads: db.users.reduce((a,u) => a+(u.downloads||0), 0), proUsers: db.users.filter(u=>u.plan!=='free').length });
});

app.get('/{*path}', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => console.log(`FloatSheet site running → http://localhost:${PORT}`));
