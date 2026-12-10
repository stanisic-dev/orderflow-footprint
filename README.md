<!-- orderflow-footprint · README styled per stanisic-dev README-STYLE.md -->
<p align="center">
  <a href="https://stanisic-dev.github.io/orderflow-footprint/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/media/banner-dark.png">
      <source media="(prefers-color-scheme: light)" srcset="docs/media/banner-light.png">
      <img alt="orderflow-footprint — Footprint candles, CVD and DOM from raw trades" src="docs/media/banner-dark.png" width="100%">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/stanisic-dev/orderflow-footprint/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/stanisic-dev/orderflow-footprint/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-2ea44f?style=flat-square"></a>
  <a href="https://github.com/stanisic-dev/orderflow-footprint/commits/main"><img alt="Version" src="https://img.shields.io/badge/version-0.1.0-ff8a3d?style=flat-square"></a>
  <a href="https://github.com/stanisic-dev/orderflow-footprint"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white"></a>
  <a href="https://stanisic-dev.github.io/orderflow-footprint/"><img alt="Live demo" src="https://img.shields.io/badge/demo-live-ff5a1f?style=flat-square&logo=googlechrome&logoColor=white"></a>
</p>

# orderflow-footprint

**Footprint candles, CVD and DOM from raw trades**

Footprint charts from raw trades, in TypeScript, for the browser. Feed it a stream of trades and you get footprint
candles (bid × ask volume at every price), diagonal and stacked imbalances, delta and CVD, a point of control per
candle, a session volume profile, an absorption detector, a DOM ladder, and a canvas chart with zoom and pan.
No runtime dependencies.

<p align="center">
  <a href="https://stanisic-dev.github.io/orderflow-footprint/"><img alt="Open the live demo" src="https://img.shields.io/badge/%E2%96%B6%20%20Live%20demo-stanisic--dev.github.io%2Forderflow--footprint-ff5a1f?style=for-the-badge"></a>
</p>

Three hours of real BTCUSDT trades, built in your
browser.

![demo](docs/demo.png)

## Background

I build [Formion](https://formion.ai), a trading terminal. Its Chart Pro has an order-flow mode: footprint candles,
delta, CVD and a ladder next to the normal chart. A candlestick shows where price went. A footprint shows who pushed
it there: how much was bought from the ask and sold into the bid at every price inside the candle.

Getting that right took more care than drawing it. The imbalance comparison has to be diagonal, not horizontal.
Prices have to be bucketed with integer keys or a row at 0.3 ends up in the row below. And a footprint is only useful
if you can read it, so the renderer decides per zoom level whether a cell shows numbers, coloured bars or just a candle.

This repository is that core, rewritten as a standalone library with its own tests and a demo on public data.
It has none of Formion's data feeds, servers or trading logic.

## What it does

**Footprint candles** (`buildFootprint`). Trades are grouped by time (any timeframe) and by price row (any row size).
Each candle has OHLC, volume, buy and sell volume, delta, the lowest and highest running delta inside the candle,
the trade count, and its rows sorted by price with `bid` (sold into the bid) and `ask` (bought from the ask).
`regroupRows` turns $1 rows into $5 rows without going back to the trades.

**Imbalances** (`findImbalances`). Buyers lift the offer one row above where sellers hit the bid, so the comparison is
diagonal:

```text
 price   bid × ask
 101      3 × 40     ask 40 at 101 vs bid 8 at 100  → 5.0×  buy imbalance
 100      8 × 12     ask 12 at 100 vs bid 30 at 99  → 0.4×
  99     30 ×  2     bid 30 at 99  vs ask 12 at 100 → 2.5×  (below a 3× ratio)
```

A missing diagonal row counts as zero, so the ratio is infinite. `findStackedImbalances` finds three or more
imbalances of the same side on consecutive rows.

**Delta and CVD** (`cumulativeDelta`). Delta per candle, cumulative delta across candles with an optional session
reset, and the CVD range inside each candle. `findDivergences` flags a new price high without a new CVD high and the
reverse. That describes the tape; it is not a signal.

**Volume profile** (`volumeProfile`). Volume per row across any set of candles, the point of control, and the value
area (70 % by default) grown from the POC the usual way.

**Absorption** (`findAbsorption`). A heuristic for "a lot of aggressive volume hit an extreme and price did not go
through it". At the low of a candle: the selling into the bottom rows, per row, compared with the average one-sided
volume of the other rows. If it is at least 2× and the next three candles do not trade below the low, it is reported.
Without three later candles the event is returned unconfirmed. On the demo's three hours of 1-minute candles it finds
about ten.

**DOM ladder** (`buildLadder`, `drawLadder`). Groups an order book into fixed rows around the mid, highest price first,
with best bid and ask, spread and book imbalance. `withTraded` adds the volume that traded at each row.

**Chart** (`FootprintChart`). One canvas: footprint pane with a session profile on the right, delta and CVD pane
underneath, price and time axes. Wheel zooms time, Shift+wheel (or wheel over the price axis) zooms price, drag pans,
double-click refits, two fingers zoom on touch. Dark and light themes. Text appears only when a row is at least 11 px
tall and a column 64 px wide; below that, cells become bid/ask bars; below that, plain candles. The view math is a
separate module (`view.ts`) with no DOM code, so it is tested on its own.

## Quick start

```bash
npm install
npm test            # 29 tests, node:test
npm run coverage    # same, with a coverage report
npm run demo        # build and copy the library into docs/lib
```

```ts
import { buildFootprint, findImbalances, cumulativeDelta, volumeProfile, FootprintChart } from "orderflow-footprint";

const trades = [
  { time: 1796565600012, price: 46512.3, qty: 0.25, isBuyerMaker: false },
  // ...
];

const candles = buildFootprint(trades, { timeframe: 60_000, rowSize: 10 });
findImbalances(candles[0], { rowSize: 10, ratio: 3 });
cumulativeDelta(candles).at(-1)?.cvd;
volumeProfile(candles, 10);   // { poc, vah, val, levels, total }

const chart = new FootprintChart(document.querySelector("canvas")!, { rowSize: 10 });
chart.setData(candles);
```

`isBuyerMaker` is Binance's field name: `true` means the buyer's order was resting, so the seller crossed the spread
and the volume lands on the bid side. `parseBinanceAggTrades` reads the CSVs from
[data.binance.vision](https://data.binance.vision/) directly.

## The demo data

`docs/data/` holds 936,478 BTCUSDT perpetual trades from 6 December 2026, 14:00–17:00 UTC, taken from Binance's public
daily aggTrades dump. `tools/encode_aggtrades.py` delta-encodes time, price (in ticks) and signed quantity (in lots),
which brings 70 MB of CSV down to 1.6 MB of gzip. The browser decompresses it with `DecompressionStream` and builds 180
one-minute candles in well under a second.

aggTrades contain no resting orders, so the ladder in the demo uses a synthetic book generated around the replay price,
and says so. The traded-volume bars on it are real.

## Project layout

```text
src/footprint.ts    candle builder, row keys, diagonal and stacked imbalances
src/cvd.ts          delta, CVD, divergences
src/profile.ts      volume profile, POC, value area
src/absorption.ts   absorption heuristic
src/ladder.ts       order book → ladder rows
src/decode.ts       Binance CSV and the compact demo format
src/view.ts         zoom, pan, scales, readability rules (no DOM)
src/chart.ts        canvas footprint chart
src/ladder-chart.ts canvas DOM ladder
test/               node:test, including the chart against a recording canvas context
docs/               the demo, served by GitHub Pages
```

## Architecture

```mermaid
flowchart LR
  T["Raw trades<br/>Binance CSV / compact format"] --> FP["footprint.ts<br/>candles · rows · imbalances"]
  FP --> CVD["cvd.ts<br/>delta · CVD · divergences"]
  FP --> PR["profile.ts<br/>POC · value area"]
  FP --> AB["absorption.ts"]
  B["Order book"] --> LD["ladder.ts"]
  FP --> V["view.ts + chart.ts<br/>canvas footprint"]
  LD --> LC["ladder-chart.ts<br/>DOM ladder"]
```


## Tech stack

- TypeScript 5 (strict), no runtime dependencies
- Canvas 2D renderer with zoom and pan
- Python helper to encode Binance aggTrades for the demo
- `node:test`, GitHub Actions, GitHub Pages


## Testing

29 `node:test` tests, including the chart drawn against a recording canvas context, so rendering is checked without a browser.

```bash
npm test
```

## Limits

- A footprint built from aggTrades is only as fine as the trades. Binance merges fills of one taker order at one price
  into a single aggTrade, which is what you want here, but it means trade counts are aggregate counts.
- The absorption detector and the divergence finder are descriptions of the tape with fixed rules. I have not tested
  them as trading signals and this library makes no claim that they are.
- Everything is computed in memory. Three hours of BTC is fine; a month of tick data belongs on a server, with the
  same functions run per chunk.

## Contributing

Issues and pull requests are welcome. Please keep changes small and run the tests before opening a PR; a bug report with a failing input is the most useful thing you can send me.

## License

MIT

---

<p align="center">
  <a href="https://github.com/stanisic-dev"><img alt="stanisic-dev" src="docs/media/banner-mark.svg" width="28" height="28"></a><br>
  <sub>Part of the <a href="https://github.com/stanisic-dev"><b>stanisic-dev</b></a> portfolio · built by Stanišić in Belgrade · <a href="mailto:stanisic.dev@gmail.com">stanisic.dev@gmail.com</a></sub>
</p>
