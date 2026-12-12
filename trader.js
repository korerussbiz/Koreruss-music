const ccxt = require('ccxt');

class AutoTrader {
  constructor() {
    this.mode = (process.env.EXCHANGE_API_KEY && process.env.EXCHANGE_SECRET) ? 'LIVE' : 'PAPER';
    this.running = true;
    this.strategy = 'EMA_MOMENTUM_SCALP';
    this.symbols = ['BTC/USDT', 'ETH/USDT', 'BNB/USDT', 'SOL/USDT'];
    this.balanceUSDT = 1000.00; // Paper starting balance if no live keys
    this.positions = {};
    this.tradeHistory = [];
    this.marketData = {};
    this.lastScan = null;
    this.lastError = null;
    this.exchange = null;

    this.initExchange();
  }

  initExchange() {
    const exchangeId = process.env.EXCHANGE_ID || 'binance';
    const ExchangeClass = ccxt[exchangeId] || ccxt.binance;
    const config = { enableRateLimit: true };
    if (this.mode === 'LIVE') {
      config.apiKey = process.env.EXCHANGE_API_KEY;
      config.secret = process.env.EXCHANGE_SECRET;
    }
    this.exchange = new ExchangeClass(config);
  }

  async scanAndTrade() {
    if (!this.running) return;
    try {
      for (const symbol of this.symbols) {
        const ticker = await this.exchange.fetchTicker(symbol);
        const ohlcv = await this.exchange.fetchOHLCV(symbol, '15m', undefined, 20);
        const closes = ohlcv.map(c => c[4]);
        const emaShort = this.calcEMA(closes.slice(-7), 7);
        const emaLong = this.calcEMA(closes, 20);
        const price = ticker.last;

        let signal = 'HOLD';
        if (emaShort > emaLong * 1.0015) signal = 'BUY';
        else if (emaShort < emaLong * 0.9985) signal = 'SELL';

        this.marketData[symbol] = {
          price,
          change24h: ticker.percentage || 0,
          ema7: Number(emaShort.toFixed(4)),
          ema20: Number(emaLong.toFixed(4)),
          signal
        };

        await this.evaluateExecution(symbol, price, signal);
      }
      this.lastScan = new Date().toISOString();
      this.lastError = null;
    } catch (err) {
      this.lastError = `${new Date().toISOString()}: ${err.message}`;
    }
  }

  calcEMA(prices, period) {
    if (!prices.length) return 0;
    const k = 2 / (period + 1);
    return prices.reduce((acc, val, idx) => (idx === 0 ? val : val * k + acc * (1 - k)), prices[0]);
  }

  async evaluateExecution(symbol, price, signal) {
    const pos = this.positions[symbol];
    const tradeSizeUSDT = Number(process.env.TRADE_SIZE_USDT || 50);

    // Entry logic
    if (signal === 'BUY' && !pos && this.balanceUSDT >= tradeSizeUSDT) {
      const qty = Number((tradeSizeUSDT / price).toFixed(6));
      if (this.mode === 'LIVE') {
        await this.exchange.createMarketBuyOrder(symbol, qty);
      } else {
        this.balanceUSDT = Number((this.balanceUSDT - tradeSizeUSDT).toFixed(2));
      }
      this.positions[symbol] = { entryPrice: price, qty, openedAt: new Date().toISOString() };
      this.recordTrade('BUY', symbol, price, qty, 0);
    }

    // Exit logic (Take Profit +1.5% or Stop Loss -1.0% or SELL crossover)
    if (pos) {
      const pnlPct = ((price - pos.entryPrice) / pos.entryPrice) * 100;
      if (signal === 'SELL' || pnlPct >= 1.5 || pnlPct <= -1.0) {
        const proceeds = pos.qty * price;
        const pnl = Number((proceeds - pos.qty * pos.entryPrice).toFixed(2));
        if (this.mode === 'LIVE') {
          await this.exchange.createMarketSellOrder(symbol, pos.qty);
        } else {
          this.balanceUSDT = Number((this.balanceUSDT + proceeds).toFixed(2));
        }
        delete this.positions[symbol];
        this.recordTrade('SELL', symbol, price, pos.qty, pnl);
      }
    }
  }

  recordTrade(side, symbol, price, qty, pnl) {
    this.tradeHistory.unshift({
      side,
      symbol,
      price,
      qty,
      pnl,
      mode: this.mode,
      time: new Date().toISOString()
    });
    this.tradeHistory = this.tradeHistory.slice(0, 50);
  }

  getStatus() {
    return {
      running: this.running,
      mode: this.mode,
      strategy: this.strategy,
      balanceUSDT: this.balanceUSDT,
      openPositions: this.positions,
      marketData: this.marketData,
      recentTrades: this.tradeHistory.slice(0, 10),
      lastScan: this.lastScan,
      lastError: this.lastError
    };
  }
}

module.exports = AutoTrader;
