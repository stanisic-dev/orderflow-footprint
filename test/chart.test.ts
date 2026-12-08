import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFootprint, buildLadder, drawLadder, FootprintChart, LIGHT, withTraded, DARK, type HoverInfo, type Trade } from "../src/index.js";

/** A recording stand-in for CanvasRenderingContext2D: every call is logged, every property settable. */
function fakeContext() {
  const calls: { name: string; args: unknown[] }[] = [];
  const target: Record<string, unknown> = { calls };
  const ctx = new Proxy(target, {
    get(t, key: string) {
      if (key in t) return t[key];
      return (...args: unknown[]) => {
        calls.push({ name: key, args });
      };
    },
    set(t, key: string, value) {
      t[key] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

function fakeCanvas(width = 900, height = 520) {
  const { ctx, calls } = fakeContext();
  const listeners = new Map<string, (e: unknown) => void>();
  const style: Record<string, string> = {};
  const canvas = {
    width: 0,
    height: 0,
    style,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    addEventListener: (k: string, f: (e: unknown) => void) => listeners.set(k, f),
    removeEventListener: (k: string) => listeners.delete(k),
    setPointerCapture: () => {},
  };
  const fire = (k: string, e: Record<string, unknown>) => listeners.get(k)?.({ preventDefault() {}, pointerId: 1, ...e });
  return { canvas: canvas as unknown as HTMLCanvasElement, calls, fire, listeners };
}

function sampleTrades(): Trade[] {
  const out: Trade[] = [];
  let p = 100;
  for (let i = 0; i < 3000; i++) {
    p += Math.sin(i * 0.37) * 0.6 + (i % 7 === 0 ? 0.4 : -0.1);
    out.push({ time: i * 1_000, price: Math.round(p * 10) / 10, qty: 0.1 + (i % 5) * 0.3, isBuyerMaker: i % 3 === 0 });
  }
  return out;
}

// run the chart synchronously
globalThis.requestAnimationFrame = ((f: FrameRequestCallback) => {
  f(0);
  return 1;
}) as typeof requestAnimationFrame;

test("FootprintChart draws every cell mode and reacts to input", () => {
  const { canvas, calls, fire, listeners } = fakeCanvas();
  const hovers: (HoverInfo | null)[] = [];
  const chart = new FootprintChart(canvas, { rowSize: 1, onHover: (h) => hovers.push(h) });
  assert.equal(canvas.style.touchAction, "none");

  // empty state
  chart.draw();
  assert.ok(calls.some((c) => c.name === "fillText" && c.args[0] === "No data"));

  const candles = buildFootprint(sampleTrades(), { timeframe: 60_000, rowSize: 1 });
  chart.setData(candles);
  const texts = () => calls.filter((c) => c.name === "fillText").map((c) => String(c.args[0]));
  assert.ok(texts().includes("Profile"));
  assert.ok(texts().some((t) => t.startsWith("Δ ")), "text mode shows per-candle delta");

  // zoom out until bars, then plain candles
  calls.length = 0;
  for (let i = 0; i < 6; i++) fire("wheel", { clientX: 300, clientY: 200, deltaY: 400 });
  chart.draw();
  calls.length = 0;
  for (let i = 0; i < 10; i++) fire("wheel", { clientX: 300, clientY: 200, deltaY: 400 });
  chart.draw();
  assert.ok(texts().includes("CVD"));

  // price zoom (shift) and over the axis
  fire("wheel", { clientX: 300, clientY: 200, deltaY: -300, shiftKey: true });
  fire("wheel", { clientX: 880, clientY: 200, deltaY: -300 });

  // drag pans, hover reports the candle under the pointer
  fire("pointerdown", { clientX: 300, clientY: 200 });
  fire("pointermove", { clientX: 340, clientY: 230 });
  fire("pointerup", {});
  fire("pointermove", { clientX: 200, clientY: 150 });
  const last = hovers.filter(Boolean).at(-1);
  assert.ok(last && last.candle && Number.isFinite(last.cvd));

  // two-finger pinch
  fire("pointerdown", { clientX: 100, clientY: 100, pointerId: 1 });
  fire("pointerdown", { clientX: 300, clientY: 100, pointerId: 2 });
  fire("pointermove", { clientX: 400, clientY: 100, pointerId: 2 });
  fire("pointerup", { pointerId: 2 });
  fire("pointerup", { pointerId: 1 });

  fire("dblclick", {});
  fire("pointerleave", {});
  assert.equal(hovers.at(-1), null);

  chart.configure({ imbalanceRatio: 2, stackedMin: 2 });
  chart.setTheme(LIGHT);
  chart.setData(candles, 2, true);
  chart.scrollToEnd();
  chart.destroy();
  assert.equal(listeners.size, 0);
});

test("drawLadder renders rows, sizes and traded volume", () => {
  const { ctx, calls } = fakeContext();
  const book = {
    bids: Array.from({ length: 10 }, (_, i) => [99 - i, 1 + i] as [number, number]),
    asks: Array.from({ length: 10 }, (_, i) => [101 + i, 2 + i] as [number, number]),
  };
  const ladder = withTraded(buildLadder(book, { rowSize: 1, depth: 6 }), [{ price: 100, bid: 2, ask: 3 }], 1);
  drawLadder(ctx, ladder, { x: 0, y: 0, w: 240, h: 13 * 16 }, DARK, 0);
  const texts = calls.filter((c) => c.name === "fillText").map((c) => String(c.args[0]));
  assert.ok(texts.includes("100"));
  assert.ok(texts.includes("1.00") || texts.includes("1"), "bid sizes are labelled");
  drawLadder(ctx, { ...ladder, rows: [] }, { x: 0, y: 0, w: 10, h: 10 }, DARK, 0);
});
