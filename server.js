const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const AutoTrader = require('./trader');

const app = express();
const PORT = process.env.PORT || 3000;
const COMMENTS_FILE = path.join(__dirname, 'comments.json');

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const trader = new AutoTrader();
const watchdog = {
  startedAt: new Date().toISOString(),
  checksRun: 0,
  lastCheck: null,
  errorsLogged: []
};

// Public Routes
app.get('/signals', (req, res) => res.sendFile(path.join(__dirname, 'public', 'signals.html')));
app.get('/pay', (req, res) => res.sendFile(path.join(__dirname, 'public', 'pay.html')));
app.get('/referrals', (req, res) => res.sendFile(path.join(__dirname, 'public', 'referrals.html')));

// Health & Watchdog API
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    uptimeSeconds: Math.floor(process.uptime()),
    memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
    traderMode: trader.mode,
    traderRunning: trader.running,
    watchdog
  });
});

// Live AutoTrader Telemetry API
app.get('/api/trader/status', (req, res) => {
  res.json(trader.getStatus());
});

// Protected Trader Start/Stop Control
app.post('/api/trader/control', (req, res) => {
  const adminToken = process.env.ADMIN_TOKEN;
  if (adminToken && req.headers['x-admin-token'] !== adminToken) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const { action } = req.body;
  if (action === 'start') trader.running = true;
  if (action === 'stop') trader.running = false;
  res.json({ success: true, running: trader.running });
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

// Run Trader Scan Every 30 Seconds
trader.scanAndTrade();
setInterval(() => {
  watchdog.checksRun += 1;
  watchdog.lastCheck = new Date().toISOString();
  trader.scanAndTrade();
}, 30000);

app.listen(PORT, '0.0.0.0', () => console.log('KorerussBiz Engine + AutoTrader live on port ' + PORT));
