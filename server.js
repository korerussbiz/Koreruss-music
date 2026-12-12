const express = require('express');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3000;
const COMMENTS_FILE = path.join(__dirname, 'comments.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Health & Bot Status Endpoint (required for Koyeb health checks)
let botStatus = { running: false, pid: null, lastStart: null, lastExit: null };

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    bot: botStatus,
    dbConfigured: Boolean(process.env.DATABASE_URL)
  });
});

// Clean Routes for Monetization & Signals Hub
app.get('/signals', (req, res) => res.sendFile(path.join(__dirname, 'public', 'signals.html')));
app.get('/pay', (req, res) => res.sendFile(path.join(__dirname, 'public', 'pay.html')));

// Existing Comments API
app.get('/api/comments', (req, res) => {
  fs.readFile(COMMENTS_FILE, 'utf8', (err, data) => {
    if (err) return res.json([]);
    try { res.json(JSON.parse(data)); } catch (e) { res.json([]); }
  });
});

app.post('/api/comments', (req, res) => {
  const { name, message } = req.body;
  if (!name || !message) return res.status(400).json({ error: 'Required' });
  fs.readFile(COMMENTS_FILE, 'utf8', (err, data) => {
    let comments = [];
    if (!err) try { comments = JSON.parse(data); } catch (e) {}
    comments.unshift({
      name: String(name).substring(0, 50),
      message: String(message).substring(0, 500),
      date: new Date().toISOString()
    });
    comments = comments.slice(0, 100);
    fs.writeFile(COMMENTS_FILE, JSON.stringify(comments, null, 2), (err) => {
      if (err) return res.status(500).json({ error: 'Error' });
      res.json({ success: true });
    });
  });
});

// Optional Background Worker Runner (set BOT_CMD in Koyeb env vars, e.g. "python3 worker.py")
function startWorker() {
  const cmd = process.env.BOT_CMD;
  if (!cmd) return;
  const [bin, ...args] = cmd.split(' ');
  const child = spawn(bin, args, { stdio: 'inherit', env: process.env });
  botStatus = { running: true, pid: child.pid, lastStart: new Date().toISOString(), lastExit: null };
  child.on('exit', (code) => {
    botStatus.running = false;
    botStatus.lastExit = { code, time: new Date().toISOString() };
    setTimeout(startWorker, 10000); // Auto-restart after 10s
  });
}

startWorker();
app.listen(PORT, '0.0.0.0', () => console.log('Koreruss Hub live on port ' + PORT));
