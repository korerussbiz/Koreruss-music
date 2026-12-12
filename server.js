const express = require('express');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3000;
const COMMENTS_FILE = path.join(__dirname, 'comments.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Watchdog & Self-Monitoring State
const watchdog = {
  startedAt: new Date().toISOString(),
  checksRun: 0,
  lastCheck: null,
  errorsLogged: [],
  worker: { running: false, pid: null, restarts: 0, lastExit: null }
};

// Front-Page & Monetization Routes
app.get('/signals', (req, res) => res.sendFile(path.join(__dirname, 'public', 'signals.html')));
app.get('/pay', (req, res) => res.sendFile(path.join(__dirname, 'public', 'pay.html')));
app.get('/referrals', (req, res) => res.sendFile(path.join(__dirname, 'public', 'referrals.html')));

// Affiliate Redirect Tracker
app.get('/go/binance', (req, res) => {
  res.redirect(302, 'https://www.binance.com/referral/earn-together/refer2earn-usdc/claim?hl=en&ref=GRO_28502_7C64B&utm_source=referral_entrance');
});

// Live Health & Watchdog Endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    uptimeSeconds: Math.floor(process.uptime()),
    memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
    watchdog
  });
});

// Comments API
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

// Auto-Restarting Background Worker (if BOT_CMD env var is set)
function startWorker() {
  const cmd = process.env.BOT_CMD;
  if (!cmd) return;
  const [bin, ...args] = cmd.split(' ');
  const child = spawn(bin, args, { stdio: 'inherit', env: process.env });
  watchdog.worker.running = true;
  watchdog.worker.pid = child.pid;
  child.on('exit', (code) => {
    watchdog.worker.running = false;
    watchdog.worker.restarts += 1;
    watchdog.worker.lastExit = { code, time: new Date().toISOString() };
    watchdog.errorsLogged.unshift(`Worker exited (${code}) at ${watchdog.worker.lastExit.time}`);
    watchdog.errorsLogged = watchdog.errorsLogged.slice(0, 20);
    setTimeout(startWorker, 10000);
  });
}

// Continuous 60-Second Self-Check Loop
setInterval(() => {
  watchdog.checksRun += 1;
  watchdog.lastCheck = new Date().toISOString();
  const requiredPages = ['index.html', 'signals.html', 'pay.html'];
  for (const page of requiredPages) {
    if (!fs.existsSync(path.join(__dirname, 'public', page))) {
      watchdog.errorsLogged.unshift(`Missing page: ${page} at ${watchdog.lastCheck}`);
      watchdog.errorsLogged = watchdog.errorsLogged.slice(0, 20);
    }
  }
}, 60000);

startWorker();
app.listen(PORT, '0.0.0.0', () => console.log('KorerussBiz Hub + Watchdog live on port ' + PORT));
