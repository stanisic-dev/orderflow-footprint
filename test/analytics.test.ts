import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildFootprint,
  buildLadder,
  cumulativeDelta,
  decodeCompact,
  findAbsorption,
  findDivergences,
  parseBinanceAggTrades,
  volumeProfile,
  withTraded,
  type FootprintCandle,
  type Trade,
} from "../src/index.js";

const buy = (time: number, price: number, qty: number): Trade => ({ time, price, qty, isBuyerMaker: false });
const sell = (time: number, price: number, qty: number): Trade => ({ time, price, qty, isBuyerMaker: true });

function minuteCandles(spec: { o: number; h: number; l: number; c: number; buy: number; sell: number }[]): FootprintCandle[] {
  const trades: Trade[] = [];
  spec.forEach((s, i) => {
    const t = i * 60_000;
    trades.push(buy(t, s.o, s.buy / 2));
    trades.push(sell(t + 1, s.h, s.sell / 2));
    trades.push(buy(t + 2, s.l, s.buy / 2));
    trades.push(sell(t + 3, s.c, s.sell / 2));
  });
  return buildFootprint(trades, { timeframe: 60_000, rowSize: 1 });
}

test("cumulativeDelta sums candle deltas and keeps the intra-candle range", () => {
  const c = buildFootprint([buy(0, 10, 2), sell(1, 10, 5), buy(60_000, 10, 4), sell(120_000, 10, 1)], {
    timeframe: 60_000,
    rowSize: 1,
  });
  const cvd = cumulativeDelta(c);
  assert.deepEqual(
    cvd.map((p) => [p.delta, p.cvd, p.low, p.high]),
    [
      [-3, -3, -3, 2],
      [4, 1, -3, 1],
      [-1, 0, 0, 1],
    ],
  );
});

test("cumulativeDelta resets per session", () => {
  const day = 86_400_000;
  const c = buildFootprint([buy(0, 1, 1), buy(60_000, 1, 1), buy(day, 1, 5)], { timeframe: 60_000, rowSize: 1 });
  assert.deepEqual(
    cumulativeDelta(c, { sessionMs: day }).map((p) => p.cvd),
    [1, 2, 5],
  );
  assert.deepEqual(
    cumulativeDelta(c).map((p) => p.cvd),
    [1, 2, 7],
  );
});

test("findDivergences: new price high without a new CVD high is bearish", () => {
  const spec = [];
  for (let i = 0; i < 5; i++) spec.push({ o: 100 + i, h: 101 + i, l: 99 + i, c: 100 + i, buy: 10, sell: 2 });
  spec.push({ o: 104, h: 110, l: 103, c: 109, buy: 1, sell: 30 }); // higher high, CVD drops
  spec.push({ o: 100, h: 101, l: 80, c: 82, buy: 40, sell: 1 }); // lower low, CVD rises
  const c = minuteCandles(spec);
  const d = findDivergences(c, cumulativeDelta(c), 5);
  assert.deepEqual(
    d.map((x) => [x.index, x.kind]),
    [
      [5, "bearish"],
      [6, "bullish"],
    ],
  );
  assert.deepEqual(findDivergences(c, cumulativeDelta(c), 50), []);
});

test("volumeProfile: POC and a 70 % value area", () => {
  // volumes by row: 10:1 11:2 12:10 13:4 14:3  (total 20)
  const trades = [
    buy(0, 10, 1),
    buy(1, 11, 2),
    sell(2, 12, 6),
    buy(3, 12, 4),
    buy(4, 13, 4),
    sell(5, 14, 3),
  ];
  const c = buildFootprint(trades, { timeframe: 60_000, rowSize: 1 });
  const p = volumeProfile(c, 1);
  assert.equal(p.total, 20);
  assert.equal(p.poc, 12);
  // 10 -> +13 (4) = 14 -> +14 (3, ties go up: 3 vs 2) = 17 >= 14 -> stop at 70 %? target 14: after +13 acc=14 -> stop
  assert.equal(p.val, 12);
  assert.equal(p.vah, 13);
  const all = volumeProfile(c, 1, 1);
  assert.equal(all.val, 10);
  assert.equal(all.vah, 14);
  const coarse = volumeProfile(c, 2);
  assert.deepEqual(
    coarse.levels.map((l) => [l.price, l.bid + l.ask]),
    [
      [10, 3],
      [12, 14],
      [14, 3],
    ],
  );
  assert.throws(() => volumeProfile(c, 1, 0), RangeError);
  assert.ok(Number.isNaN(volumeProfile([], 1).poc));
});

test("findAbsorption: heavy selling at the low that holds", () => {
  const trades: Trade[] = [];
  // candle 0: rows 100..104, big selling into 100-101, close up at 103
  trades.push(sell(0, 100, 30), sell(1, 101, 20), buy(2, 102, 2), buy(3, 103, 2), sell(4, 104, 1), buy(5, 103, 1));
  // next three candles never trade below 100
  for (let k = 1; k <= 3; k++) trades.push(buy(k * 60_000, 101 + k, 1), sell(k * 60_000 + 1, 100 + k, 1));
  const c = buildFootprint(trades, { timeframe: 60_000, rowSize: 1 });
  const ev = findAbsorption(c, { rowSize: 1, confirmBars: 3 });
  assert.equal(ev.length, 1);
  assert.equal(ev[0]!.side, "bid");
  assert.equal(ev[0]!.price, 100);
  assert.equal(ev[0]!.volume, 50);
  assert.equal(ev[0]!.confirmed, true);
  // with too few later candles the event is kept but unconfirmed
  const short = findAbsorption(c.slice(0, 2), { rowSize: 1, confirmBars: 3 });
  assert.equal(short[0]!.confirmed, false);
  // if a later candle breaks the low, there is no absorption
  const broke = buildFootprint([...trades, sell(4 * 60_000, 98, 1)], { timeframe: 60_000, rowSize: 1 });
  assert.equal(findAbsorption(broke, { rowSize: 1, confirmBars: 4 }).length, 0);
  // minVolume filter
  assert.equal(findAbsorption(c, { rowSize: 1, minVolume: 100 }).length, 0);
});

test("findAbsorption: heavy buying at the high that holds, tolerance rows", () => {
  const trades: Trade[] = [buy(0, 104, 40), buy(1, 103, 25), sell(2, 102, 1), sell(3, 101, 2), sell(4, 100, 1)];
  trades.push(buy(60_000, 105, 1)); // one row above the high
  const c = buildFootprint(trades, { timeframe: 60_000, rowSize: 1 });
  assert.equal(findAbsorption(c, { rowSize: 1, confirmBars: 1 }).length, 0);
  const tol = findAbsorption(c, { rowSize: 1, confirmBars: 1, toleranceRows: 1 });
  assert.equal(tol.length, 1);
  assert.equal(tol[0]!.side, "ask");
  assert.equal(tol[0]!.price, 104);
  // a candle with only edge rows is ignored
  const tiny = buildFootprint([sell(0, 1, 100), buy(1, 2, 100)], { timeframe: 60_000, rowSize: 1 });
  assert.deepEqual(findAbsorption(tiny, { rowSize: 1 }), []);
});

test("buildLadder groups the book around the mid", () => {
  const book = {
    bids: [
      [99.5, 2],
      [99.0, 3],
      [98.2, 1],
      [90, 50],
    ] as [number, number][],
    asks: [
      [100.5, 1],
      [101.1, 4],
      [101.9, 2],
    ] as [number, number][],
  };
  const l = buildLadder(book, { rowSize: 1, depth: 2 });
  assert.equal(l.bestBid, 99.5);
  assert.equal(l.bestAsk, 100.5);
  assert.equal(l.spread, 1);
  assert.deepEqual(
    l.rows.map((r) => [r.price, r.bid, r.ask]),
    [
      [102, 0, 0],
      [101, 0, 6],
      [100, 0, 1],
      [99, 5, 0],
      [98, 1, 0],
    ],
  );
  assert.equal(l.maxSize, 6);
  near(l.imbalance, (6 - 7) / 13);
  const t = withTraded(l, [{ price: 99, bid: 3, ask: 1 }, { price: 50, bid: 9, ask: 9 }], 1);
  assert.deepEqual(t.rows.find((r) => r.price === 99)!.traded, { bid: 3, ask: 1 });
  assert.throws(() => buildLadder({ bids: [[101, 1]], asks: [[100, 1]] }, { rowSize: 1 }), /crossed/);
  assert.throws(() => buildLadder({ bids: [], asks: [[100, 1]] }, { rowSize: 1 }), /both sides/);
  assert.equal(buildLadder(book, { rowSize: 1, depth: 0 }).rows.length, 1);
});

test("decodeCompact round-trips the demo format", () => {
  const text = ["#v1 base=1000 p0=430615 tick=0.1 lot=0.001", "0,0,14", "12,-1,-234", "0,3,5", ""].join("\n");
  const t = decodeCompact(text);
  assert.deepEqual(t, [
    { time: 1000, price: 43061.5, qty: 0.014, isBuyerMaker: false },
    { time: 1012, price: 43061.4, qty: 0.234, isBuyerMaker: true },
    { time: 1012, price: 43061.7, qty: 0.005, isBuyerMaker: false },
  ]);
  assert.throws(() => decodeCompact("hello"), /not a compact/);
  assert.throws(() => decodeCompact("#v1 tick=0"), /bad compact header/);
});

test("parseBinanceAggTrades skips header, blanks and bad rows", () => {
  const csv = "agg_trade_id,price,quantity,first_trade_id,last_trade_id,transact_time,is_buyer_maker\r\n1,10.5,2,1,1,5,True\r\n\r\nbad\r\n2,x,1,1,1,6,false\n";
  assert.deepEqual(parseBinanceAggTrades(csv), [{ time: 5, price: 10.5, qty: 2, isBuyerMaker: true }]);
});

function near(a: number, b: number, eps = 1e-9) {
  assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
}
