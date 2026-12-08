import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cellMode,
  clampOffset,
  fitPrice,
  formatVolume,
  indexAt,
  niceStep,
  pan,
  priceAt,
  visibleRange,
  xOf,
  yOf,
  zoomX,
  zoomY,
  MAX_CANDLE_WIDTH,
  MIN_CANDLE_WIDTH,
  type View,
} from "../src/index.js";

const v: View = { offset: 10, candleWidth: 50, top: 110, bottom: 100 };
const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("x / y mapping and inverses", () => {
  assert.equal(xOf(v, 12), 100);
  assert.equal(indexAt(v, 99), 11);
  assert.equal(indexAt(v, 100), 12);
  assert.equal(yOf(v, 110, 200), 0);
  assert.equal(yOf(v, 100, 200), 200);
  near(priceAt(v, yOf(v, 104.3, 200), 200), 104.3);
});

test("visibleRange clips to the data", () => {
  assert.deepEqual(visibleRange(v, 100, 500), { from: 10, to: 20 });
  assert.deepEqual(visibleRange(v, 15, 500), { from: 10, to: 14 });
  // panned completely left of the data: empty range
  assert.deepEqual(visibleRange({ ...v, offset: -3.5 }, 100, 100), { from: 0, to: -1 });
});

test("zoomX keeps the candle under the cursor and respects limits", () => {
  const z = zoomX(v, 2, 125); // 125 px = index 12.5
  assert.equal(z.candleWidth, 100);
  near(z.offset + 125 / z.candleWidth, 12.5);
  assert.equal(zoomX(v, 1000, 0).candleWidth, MAX_CANDLE_WIDTH);
  assert.equal(zoomX(v, 0.0001, 0).candleWidth, MIN_CANDLE_WIDTH);
});

test("zoomY keeps the price under the cursor", () => {
  const z = zoomY(v, 2, 50, 200); // price at y=50 is 107.5
  near(priceAt(z, 50, 200), 107.5);
  near(z.top - z.bottom, 5);
});

test("pan moves both axes; clampOffset keeps data on screen", () => {
  const p = pan(v, 100, 20, 200); // right by 2 candles, down 1 price unit
  near(p.offset, 8);
  near(p.top, 111);
  near(p.bottom, 101);
  assert.equal(clampOffset({ ...v, offset: 500 }, 100, 500, 3).offset, 97);
  assert.equal(clampOffset({ ...v, offset: -500 }, 100, 500, 3).offset, -7);
  assert.equal(clampOffset(v, 100, 500).offset, 10);
});

test("fitPrice pads and handles flat or empty input", () => {
  const f = fitPrice([100, 101], [105, 110], 0.1);
  near(f.top, 111);
  near(f.bottom, 99);
  const flat = fitPrice([5], [5], 0);
  assert.deepEqual(flat, { top: 6, bottom: 4 });
  assert.deepEqual(fitPrice([], []), { top: 1, bottom: 0 });
});

test("cellMode: text only when it is readable", () => {
  assert.equal(cellMode(14, 90), "text");
  assert.equal(cellMode(10, 90), "bars");
  assert.equal(cellMode(14, 40), "bars");
  assert.equal(cellMode(1, 90), "candle");
  assert.equal(cellMode(14, 6), "candle");
});

test("formatVolume and niceStep", () => {
  assert.equal(formatVolume(0), "0");
  assert.equal(formatVolume(0.1234), "0.12");
  assert.equal(formatVolume(12.34), "12.3");
  assert.equal(formatVolume(-123.4), "-123");
  assert.equal(formatVolume(1234), "1.2k");
  assert.equal(formatVolume(54_321), "54k");
  assert.equal(formatVolume(2_500_000), "2.5M");
  assert.equal(niceStep(100, 10), 10);
  assert.equal(niceStep(37, 8), 5);
  assert.equal(niceStep(0.9, 8), 0.2);
  assert.equal(niceStep(24, 10), 2.5);
  assert.equal(niceStep(95, 10), 10);
});
