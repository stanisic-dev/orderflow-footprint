import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  buildFootprint,
  decimalsOf,
  findImbalances,
  findStackedImbalances,
  parseBinanceAggTrades,
  regroupRows,
  rowKey,
  rowPrice,
  type FootprintCandle,
  type Imbalance,
  type Trade,
} from "../src/index.js";

const buy = (time: number, price: number, qty: number): Trade => ({ time, price, qty, isBuyerMaker: false });
const sell = (time: number, price: number, qty: number): Trade => ({ time, price, qty, isBuyerMaker: true });

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("rowKey / rowPrice survive floating point edges", () => {
  assert.equal(rowKey(100.3, 0.1), 1003);
  assert.equal(rowKey(0.3, 0.1), 3); // 0.3 / 0.1 = 2.9999999999999996
  assert.equal(rowPrice(1003, 0.1), 100.3);
  assert.equal(rowKey(43_067, 10), 4306);
  assert.equal(rowPrice(4306, 10), 43_060);
  assert.equal(rowKey(-0.05, 0.1), -1);
  assert.equal(decimalsOf(0.1), 1);
  assert.equal(decimalsOf(0.25), 2);
  assert.equal(decimalsOf(1e-7), 7);
  assert.equal(decimalsOf(10), 0);
  assert.equal(decimalsOf(Number.NaN), 0);
});

test("buildFootprint: OHLC, bid/ask per row, delta, POC", () => {
  const trades = [
    buy(1_000, 100.0, 1),
    sell(2_000, 100.1, 2),
    buy(3_000, 100.2, 4),
    sell(4_000, 99.9, 0.5),
    buy(59_999, 100.1, 1),
    sell(60_000, 101.0, 3), // next minute
  ];
  const c = buildFootprint(trades, { timeframe: 60_000, rowSize: 0.1 });
  assert.equal(c.length, 2);
  const a = c[0]!;
  assert.equal(a.openTime, 0);
  assert.equal(a.closeTime, 60_000);
  assert.deepEqual([a.open, a.high, a.low, a.close], [100.0, 100.2, 99.9, 100.1]);
  assert.equal(a.trades, 5);
  near(a.volume, 8.5);
  near(a.buyVolume, 6);
  near(a.sellVolume, 2.5);
  near(a.delta, 3.5);
  assert.deepEqual(
    a.levels.map((l) => [l.price, l.bid, l.ask]),
    [
      [99.9, 0.5, 0],
      [100, 0, 1],
      [100.1, 2, 1],
      [100.2, 0, 4],
    ],
  );
  assert.equal(a.poc, 100.2);
  // running delta: +1, -1, +3, +2.5, +3.5
  near(a.minDelta, -1);
  near(a.maxDelta, 3.5);
  assert.equal(c[1]!.openTime, 60_000);
  near(c[1]!.delta, -3);
});

test("buildFootprint: POC tie goes to the lower row; skips bad trades; empty input", () => {
  const c = buildFootprint([buy(0, 10, 1), sell(1, 11, 1), buy(2, 12, 0), buy(3, Number.NaN, 1)], {
    timeframe: 60_000,
    rowSize: 1,
  });
  assert.equal(c[0]!.poc, 10);
  assert.equal(c[0]!.trades, 2);
  assert.deepEqual(buildFootprint([], { timeframe: 60_000, rowSize: 1 }), []);
});

test("buildFootprint validates input", () => {
  assert.throws(() => buildFootprint([], { timeframe: 0, rowSize: 1 }), RangeError);
  assert.throws(() => buildFootprint([], { timeframe: 1, rowSize: -1 }), RangeError);
  assert.throws(() => buildFootprint([buy(5, 1, 1), buy(4, 1, 1)], { timeframe: 1, rowSize: 1 }), /sorted/);
});

test("buildFootprint: gaps in time produce no empty candles", () => {
  const c = buildFootprint([buy(0, 1, 1), buy(300_000, 1, 1)], { timeframe: 60_000, rowSize: 1 });
  assert.deepEqual(
    c.map((x) => x.openTime),
    [0, 300_000],
  );
});

function candle(levels: [number, number, number][]): FootprintCandle {
  const trades: Trade[] = [];
  let t = 0;
  for (const [p, bid, ask] of levels) {
    if (bid) trades.push(sell(t++, p, bid));
    if (ask) trades.push(buy(t++, p, ask));
  }
  return buildFootprint(trades, { timeframe: 1e9, rowSize: 1 })[0]!;
}

test("findImbalances compares diagonally", () => {
  //  price  bid  ask
  //   12     1   30    ask 30 vs bid@11 (2)  -> buy 15x
  //   11     2    5    ask 5 vs bid@10 (10) -> no; bid 2 vs ask@12 (30) -> no
  //   10    10    1    bid 10 vs ask@11 (5) -> 2x, below 3x -> no
  //    9    40    0    bid 40 vs ask@10 (1) -> sell 40x
  const c = candle([
    [12, 1, 30],
    [11, 2, 5],
    [10, 10, 1],
    [9, 40, 0],
  ]);
  const im = findImbalances(c, { rowSize: 1, ratio: 3 });
  assert.deepEqual(
    im.map((i) => [i.price, i.side, i.ratio]),
    [
      [9, "sell", 40],
      [12, "buy", 15],
      [12, "sell", Infinity], // nothing traded above the top row, so its bid has no diagonal opponent
    ],
  );
  // top row has no ask above it: a bid-only extreme would be Infinity; check with a lower ratio
  const im2 = findImbalances(c, { rowSize: 1, ratio: 2 });
  assert.ok(im2.some((i) => i.price === 10 && i.side === "sell" && i.ratio === 2));
});

test("findImbalances: missing diagonal row is Infinity, minVolume filters thin rows", () => {
  const c = candle([
    [5, 0, 4],
    [7, 3, 0],
  ]);
  const im = findImbalances(c, { rowSize: 1 });
  assert.deepEqual(
    im.map((i) => [i.price, i.side, i.ratio]),
    [
      [5, "buy", Infinity],
      [7, "sell", Infinity],
    ],
  );
  assert.deepEqual(findImbalances(c, { rowSize: 1, minVolume: 5 }), []);
});

test("findStackedImbalances finds runs per side", () => {
  const im: Imbalance[] = [10, 11, 12, 14, 15].map((p) => ({ price: p, side: "buy", ratio: 4, volume: 1 }));
  im.push(...[20, 21, 22, 23].map((p) => ({ price: p, side: "sell" as const, ratio: 4, volume: 1 })));
  im.push({ price: 13, side: "sell", ratio: 4, volume: 1 }); // different side does not join the buy run
  const st = findStackedImbalances(im, 1, 3);
  assert.deepEqual(st, [
    { side: "buy", from: 10, to: 12, count: 3 },
    { side: "sell", from: 20, to: 23, count: 4 },
  ]);
  assert.deepEqual(findStackedImbalances(im, 1, 5), []);
  assert.deepEqual(findStackedImbalances([], 1), []);
});

test("regroupRows merges rows into a coarser grid", () => {
  const c = candle([
    [10, 1, 2],
    [11, 3, 0],
    [12, 0, 5],
    [13, 1, 1],
  ]);
  const r = regroupRows(c, 1, 2);
  assert.deepEqual(
    r.levels.map((l) => [l.price, l.bid, l.ask]),
    [
      [10, 4, 2],
      [12, 1, 6],
    ],
  );
  assert.equal(r.poc, 12);
  assert.throws(() => regroupRows(c, 1, 2.5), RangeError);
  assert.throws(() => regroupRows(c, 2, 1), RangeError);
});

test("real Binance aggTrades sample: totals add up", () => {
  const csv = readFileSync(new URL("../../test/fixtures/btcusdt-aggtrades-300.csv", import.meta.url), "utf8");
  const trades = parseBinanceAggTrades(csv);
  assert.equal(trades.length, 300);
  const candles = buildFootprint(trades, { timeframe: 1_000, rowSize: 0.5 });
  const vol = trades.reduce((s, t) => s + t.qty, 0);
  const sum = candles.reduce((s, c) => s + c.volume, 0);
  near(sum, vol, 1e-6);
  for (const c of candles) {
    const rows = c.levels.reduce((s, l) => s + l.bid + l.ask, 0);
    near(rows, c.volume, 1e-6);
    near(c.buyVolume - c.sellVolume, c.delta, 1e-9);
    assert.ok(c.low <= c.open && c.open <= c.high && c.low <= c.close && c.close <= c.high);
    assert.ok(c.levels.every((l, i) => i === 0 || l.price > c.levels[i - 1]!.price));
    assert.ok(c.minDelta <= Math.min(0, c.delta) + 1e-12 && c.maxDelta >= Math.max(0, c.delta) - 1e-12);
  }
});
