/** Delta per candle and cumulative volume delta (CVD) across candles. */
export function cumulativeDelta(candles, opts = {}) {
    const out = [];
    let total = 0;
    let session = Number.NaN;
    for (const c of candles) {
        if (opts.sessionMs) {
            const s = Math.floor(c.openTime / opts.sessionMs);
            if (s !== session) {
                session = s;
                total = 0;
            }
        }
        const start = total;
        total += c.delta;
        out.push({ time: c.openTime, delta: c.delta, cvd: total, low: start + c.minDelta, high: start + c.maxDelta });
    }
    return out;
}
/**
 * Simple price / CVD divergence over a lookback window: price makes a new high but CVD does not
 * (bearish), or price makes a new low but CVD does not (bullish). It is a description of the
 * tape, not a trading signal.
 */
export function findDivergences(candles, cvd, lookback = 20) {
    const out = [];
    for (let i = lookback; i < candles.length; i++) {
        let hi = -Infinity;
        let lo = Infinity;
        let cHi = -Infinity;
        let cLo = Infinity;
        for (let j = i - lookback; j < i; j++) {
            hi = Math.max(hi, candles[j].high);
            lo = Math.min(lo, candles[j].low);
            cHi = Math.max(cHi, cvd[j].cvd);
            cLo = Math.min(cLo, cvd[j].cvd);
        }
        const c = candles[i];
        const v = cvd[i].cvd;
        if (c.high > hi && v < cHi)
            out.push({ index: i, time: c.openTime, kind: "bearish" });
        else if (c.low < lo && v > cLo)
            out.push({ index: i, time: c.openTime, kind: "bullish" });
    }
    return out;
}
