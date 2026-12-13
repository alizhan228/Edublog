const express = require('express');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const UPLOADS = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

const db = new Database(path.join(__dirname, 'data.db'));
db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student'
);
CREATE TABLE IF NOT EXISTS videos(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  category TEXT NOT NULL,
  topic TEXT DEFAULT '',
  level INTEGER NOT NULL DEFAULT 1,
  duration REAL DEFAULT 0,
  file TEXT NOT NULL,
  thumb TEXT,
  views INTEGER DEFAULT 0,
  tutor_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);

const app = express();
app.use(express.json());
app.use('/uploads', express.static(UPLOADS)); // supports Range requests for video seeking
app.use(express.static(path.join(__dirname, 'public')));

// ---------- auth ----------
const sign = u => jwt.sign({ id: u.id, role: u.role }, SECRET, { expiresIn: '7d' });
const pub = u => ({ id: u.id, name: u.name, email: u.email, role: u.role });

function auth(req, _res, next) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) {
    try {
      const p = jwt.verify(h.slice(7), SECRET);
      req.user = db.prepare('SELECT * FROM users WHERE id=?').get(p.id);
    } catch {}
  }
  next();
}
const need = (req, res, next) => req.user ? next() : res.status(401).json({ error: 'Please log in' });
const needTutor = (req, res, next) =>
  req.user && req.user.role === 'tutor' ? next() : res.status(403).json({ error: 'Tutor account required' });
app.use(auth);

app.post('/api/register', (req, res) => {
  const { name, email, password, role } = req.body || {};
  if (!name || !email || !password || password.length < 6)
    return res.status(400).json({ error: 'Name, email and a password of 6+ characters are required' });
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email.toLowerCase()))
    return res.status(409).json({ error: 'Email already registered' });
  const r = db.prepare('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)')
    .run(name.trim(), email.toLowerCase(), bcrypt.hashSync(password, 10), role === 'tutor' ? 'tutor' : 'student');
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid);
  res.json({ token: sign(u), user: pub(u) });
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE email=?').get((email || '').toLowerCase());
  if (!u || !bcrypt.compareSync(password || '', u.password_hash))
    return res.status(401).json({ error: 'Wrong email or password' });
  res.json({ token: sign(u), user: pub(u) });
});

app.get('/api/me', need, (req, res) => res.json({ user: pub(req.user) }));

// ---------- videos ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (_r, f, cb) => cb(null, crypto.randomBytes(12).toString('hex') + path.extname(f.originalname).toLowerCase())
  }),
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (_r, f, cb) => {
    const ok = f.fieldname === 'video' ? f.mimetype.startsWith('video/') : f.mimetype.startsWith('image/');
    cb(ok ? null : new Error('Invalid file type'), ok);
  }
});

const SELECT = `SELECT v.*, u.name AS tutor FROM videos v JOIN users u ON u.id=v.tutor_id`;

app.get('/api/videos', (req, res) => {
  const { category, level, q, tutor } = req.query;
  const where = [], args = [];
  if (category) { where.push('v.category=?'); args.push(category); }
  if (level) { where.push('v.level=?'); args.push(+level); }
  if (tutor) { where.push('v.tutor_id=?'); args.push(+tutor); }
  if (q) { where.push('(v.title LIKE ? OR v.description LIKE ? OR v.topic LIKE ?)'); args.push(...Array(3).fill(`%${q}%`)); }
  const sql = `${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY v.created_at DESC, v.id DESC`;
  res.json(db.prepare(sql).all(...args));
});

app.get('/api/videos/:id', (req, res) => {
  const v = db.prepare(`${SELECT} WHERE v.id=?`).get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Not found' });
  if (!req.query.noview) {
    db.prepare('UPDATE videos SET views=views+1 WHERE id=?').run(v.id);
    v.views += 1;
  }
  res.json(v);
});

app.post('/api/videos', needTutor, upload.fields([{ name: 'video', maxCount: 1 }, { name: 'thumb', maxCount: 1 }]), (req, res) => {
  const vf = req.files?.video?.[0], tf = req.files?.thumb?.[0];
  const { title, description, category, topic, level, duration } = req.body;
  if (!vf || !title || !category) {
    [vf, tf].filter(Boolean).forEach(f => fs.unlink(f.path, () => {}));
    return res.status(400).json({ error: 'Title, category and a video file are required' });
  }
  const lvl = Math.min(4, Math.max(1, +level || 1));
  const r = db.prepare(`INSERT INTO videos(title,description,category,topic,level,duration,file,thumb,tutor_id)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(title.trim(), description || '', category, topic || '', lvl, +duration || 0,
    '/uploads/' + vf.filename, tf ? '/uploads/' + tf.filename : null, req.user.id);
  res.json(db.prepare(`${SELECT} WHERE v.id=?`).get(r.lastInsertRowid));
});

app.put('/api/videos/:id', need, upload.single('thumb'), (req, res) => {
  const v = db.prepare('SELECT * FROM videos WHERE id=?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Not found' });
  if (v.tutor_id !== req.user.id) return res.status(403).json({ error: 'Not your video' });
  const b = req.body || {};
  const title = (b.title ?? v.title).trim();
  if (!title) return res.status(400).json({ error: 'Title cannot be empty' });
  const oldThumb = v.thumb;
  const thumb = req.file ? '/uploads/' + req.file.filename : (b.thumb === 'keep' ? v.thumb : v.thumb);
  db.prepare('UPDATE videos SET title=?, description=?, category=?, topic=?, level=?, thumb=? WHERE id=?').run(
    title, b.description ?? v.description, b.category || v.category, b.topic ?? v.topic,
    Math.min(4, Math.max(1, +b.level || v.level)), thumb, v.id);
  if (req.file && oldThumb) fs.unlink(path.join(__dirname, oldThumb), () => {});
  res.json(db.prepare(`${SELECT} WHERE v.id=?`).get(v.id));
});

app.delete('/api/videos/:id', need, (req, res) => {
  const v = db.prepare('SELECT * FROM videos WHERE id=?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Not found' });
  if (v.tutor_id !== req.user.id) return res.status(403).json({ error: 'Not your video' });
  [v.file, v.thumb].filter(Boolean).forEach(f => fs.unlink(path.join(__dirname, f), () => {}));
  db.prepare('DELETE FROM videos WHERE id=?').run(v.id);
  res.json({ ok: true });
});

app.use((err, _req, res, _next) => res.status(400).json({ error: err.message }));
app.listen(PORT, () => console.log(`TutorHub running → http://localhost:${PORT}`));
