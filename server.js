const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { initDB, saveDB, nextID, getUserByUsername, getUserByID, now, store } = require('./db');
const { generateToken, validateToken, authRequired } = require('./auth');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/api/chat/ws' });

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const uploadDir = process.env.UPLOAD_DIR || './uploads';
['', '/avatars', '/images', '/videos', '/audios', '/files'].forEach(d => {
  fs.mkdirSync(path.join(uploadDir, d), { recursive: true });
});
app.use('/uploads', express.static(uploadDir));

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    let sub = '/files';
    if (file.mimetype.startsWith('image/')) sub = '/images';
    else if (file.mimetype.startsWith('video/')) sub = '/videos';
    else if (file.mimetype.startsWith('audio/')) sub = '/audios';
    cb(null, path.join(uploadDir, sub));
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, req.userID + '_' + Date.now() + ext);
  }
});
const upload = multer({ storage });

initDB();

const onlineUsers = new Map();

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.json({ error: '请输入账号密码' });
  const user = getUserByUsername(username);
  if (!user || user.password !== password) return res.json({ error: '账号或密码错误' });
  const token = generateToken(user.id);
  res.json({ token, user_id: user.id, nickname: user.nickname, avatar: user.avatar || '', level: user.level || 1, exp: user.exp || 0 });
});

app.get('/api/users', authRequired, (req, res) => {
  res.json(store.users.map(u => ({ id: u.id, username: u.username, nickname: u.nickname, avatar: u.avatar || '', bio: u.bio || '', level: u.level || 1, exp: u.exp || 0 })));
});

app.get('/api/me', authRequired, (req, res) => {
  const u = req.user;
  res.json({ id: u.id, username: u.username, nickname: u.nickname, avatar: u.avatar || '', bio: u.bio || '', level: u.level || 1, exp: u.exp || 0 });
});

app.put('/api/profile', authRequired, (req, res) => {
  const u = req.user;
  if (req.body.nickname) u.nickname = req.body.nickname;
  if (req.body.bio !== undefined) u.bio = req.body.bio;
  saveDB();
  res.json({ nickname: u.nickname, bio: u.bio });
});

app.post('/api/upload/avatar', authRequired, upload.single('avatar'), (req, res) => {
  if (!req.file) return res.json({ error: '请选择图片' });
  const u = req.user;
  u.avatar = '/uploads/avatars/' + req.file.filename;
  saveDB();
  res.json({ avatar: u.avatar });
});

app.post('/api/upload', authRequired, upload.single('file'), (req, res) => {
  if (!req.file) return res.json({ error: '请选择文件' });
  const up = { id: nextID(), user_id: req.userID, file_name: req.file.originalname, file_path: req.file.path, file_url: '/uploads/' + (req.file.mimetype.startsWith('image/') ? 'images' : req.file.mimetype.startsWith('video/') ? 'videos' : req.file.mimetype.startsWith('audio/') ? 'audios' : 'files') + '/' + req.file.filename, file_type: req.file.mimetype, created_at: now(), author: req.user.nickname, is_image: req.file.mimetype.startsWith('image/') };
  store.uploads.push(up);
  saveDB();
  res.json(up);
});

app.get('/api/uploads', authRequired, (req, res) => {
  res.json({ uploads: store.uploads });
});

app.get('/api/messages', authRequired, (req, res) => {
  res.json({ messages: store.messages });
});

app.post('/api/messages', authRequired, (req, res) => {
  const msg = { id: nextID(), user_id: req.userID, content: req.body.content || '', image_url: req.body.image_url || '', created_at: now(), author: req.user.nickname };
  store.messages.push(msg);
  saveDB();
  res.json(msg);
});

app.get('/api/chat/history', authRequired, (req, res) => {
  res.json({ messages: store.chat_messages });
});

app.get('/api/anniversaries', authRequired, (req, res) => {
  res.json(store.anniversaries || []);
});

app.post('/api/anniversaries', authRequired, (req, res) => {
  const a = { id: nextID(), date: req.body.date, name: req.body.name };
  if (!store.anniversaries) store.anniversaries = [];
  store.anniversaries.push(a);
  saveDB();
  res.json(a);
});

app.post('/api/chat/ai', authRequired, async (req, res) => {
  const apiKey = process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY;
  if (!apiKey) return res.json({ reply: '喵？AI还没配置好呢~' });
  try {
    const fetch = (await import('node-fetch')).default;
    const body = JSON.stringify({ system_instruction: { parts: [{ text: '你是一个可爱的助手。请用中文回复，每次回复不超过100字。' }] }, contents: [{ parts: [{ text: req.body.message || '' }] }], generationConfig: { maxOutputTokens: 150, temperature: 0.85 } });
    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    const data = await resp.json();
    const reply = data.candidates?.[0]?.content?.parts?.[0]?.text || '喵？我不太明白你在说什么...';
    res.json({ reply });
  } catch (e) {
    res.json({ reply: '喵？AI服务出了点问题...' });
  }
});

app.get('/api/site/config', (req, res) => {
  res.json({ siteName: 'Love Space', description: '属于我们的小小世界', version: '1.0.0' });
});

wss.on('connection', (ws, req) => {
  const params = new URL(req.url, 'http://localhost').searchParams;
  const token = params.get('token');
  const { userID, valid } = validateToken(token);
  if (!valid) { ws.close(); return; }

  const user = getUserByID(userID);
  if (!user) { ws.close(); return; }

  onlineUsers.set(userID, ws);
  broadcastOnline();

  ws.on('message', (data) => {
    try {
      let content = data.toString();
      let msgData = { type: 'text', content: content };

      try {
        const parsed = JSON.parse(content);
        if (parsed.type) msgData = parsed;
      } catch (e) {}

      const chatMsg = {
        id: nextID(),
        user_id: userID,
        content: typeof content === 'string' ? content : JSON.stringify(msgData),
        created_at: now(),
        author: user.nickname,
        avatar: user.avatar || '',
        is_read: false,
      };
      store.chat_messages.push(chatMsg);
      saveDB();

      const broadcast = { type: 'chat', ...chatMsg, time: chatMsg.created_at.split(' ')[1]?.substring(0, 5) || '' };
      wss.clients.forEach(client => {
        if (client.readyState === 1) client.send(JSON.stringify(broadcast));
      });
    } catch (e) {}
  });

  ws.on('close', () => {
    onlineUsers.delete(userID);
    broadcastOnline();
  });
});

function broadcastOnline() {
  const onlineIds = {};
  onlineUsers.forEach((ws, id) => { onlineIds[id] = true; });
  const msg = JSON.stringify({ type: 'online', online_ids: onlineIds });
  wss.clients.forEach(client => {
    if (client.readyState === 1) client.send(msg);
  });
}

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log('Love Space 服务器运行在端口 ' + PORT);
});