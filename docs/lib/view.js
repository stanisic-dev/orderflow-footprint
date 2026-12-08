/**
 * Pure view math for the chart: which candles are visible, how prices map to pixels, zoom around
 * the cursor, and when a cell is big enough to carry text. Kept free of the DOM so it can be tested.
 */
export const MIN_CANDLE_WIDTH = 4;
export const MAX_CANDLE_WIDTH = 260;
export function clamp(x, lo, hi) {
    return Math.min(hi, Math.max(lo, x));
}
export function visibleRange(view, count, width) {
    const from = Math.max(0, Math.floor(view.offset));
    const to = Math.min(count - 1, Math.ceil(view.offset + width / view.candleWidth));
    return { from, to };
}
export function xOf(view, index) {
    return (index - view.offset) * view.candleWidth;
}
export function indexAt(view, x) {
    return Math.floor(view.offset + x / view.candleWidth);
}
export function yOf(view, price, height) {
    return ((view.top - price) / (view.top - view.bottom)) * height;
}
export function priceAt(view, y, height) {
    return view.top - (y / height) * (view.top - view.bottom);
}
/** Zoom the time axis by `factor` keeping the candle under `anchorX` in place. */
export function zoomX(view, factor, anchorX) {
    const candleWidth = clamp(view.candleWidth * factor, MIN_CANDLE_WIDTH, MAX_CANDLE_WIDTH);
    const anchorIndex = view.offset + anchorX / view.candleWidth;
    return { ...view, candleWidth, offset: anchorIndex - anchorX / candleWidth };
}
/** Zoom the price axis by `factor` (>1 = zoom in) keeping the price under `anchorY` in place. */
export function zoomY(view, factor, anchorY, height) {
    const p = priceAt(view, anchorY, height);
    const f = 1 / factor;
    return { ...view, top: p + (view.top - p) * f, bottom: p - (p - view.bottom) * f };
}
export function pan(view, dx, dy, height) {
    const perPx = (view.top - view.bottom) / height;
    return {
        ...view,
        offset: view.offset - dx / view.candleWidth,
        top: view.top + dy * perPx,
        bottom: view.bottom + dy * perPx,
    };
}
/** Keep at least `margin` candles on screen so the user can never pan into empty space. */
export function clampOffset(view, count, width, margin = 3) {
    const perScreen = width / view.candleWidth;
    const lo = -perScreen + margin;
    const hi = count - margin;
    return { ...view, offset: clamp(view.offset, lo, hi) };
}
/** Price range that fits the given highs/lows with a fraction of padding on both sides. */
export function fitPrice(lows, highs, pad = 0.06) {
    if (lows.length === 0)
        return { top: 1, bottom: 0 };
    let lo = Math.min(...lows);
    let hi = Math.max(...highs);
    if (hi === lo) {
        hi += 1;
        lo -= 1;
    }
    const p = (hi - lo) * pad;
    return { top: hi + p, bottom: lo - p };
}
/**
 * Readability rule: numbers only when a row is tall enough for 10 px text and a column is wide
 * enough for two numbers; coloured bars when there is still room for a row; otherwise a plain candle.
 */
export function cellMode(rowHeightPx, candleWidthPx) {
    if (rowHeightPx >= 11 && candleWidthPx >= 64)
        return "text";
    if (rowHeightPx >= 2 && candleWidthPx >= 10)
        return "bars";
    return "candle";
}
/** Compact volume label: 0.123 → "0.12", 12.3 → "12.3", 1234 → "1.2k". */
export function formatVolume(v) {
    const a = Math.abs(v);
    if (a >= 1e6)
        return `${(v / 1e6).toFixed(1)}M`;
    if (a >= 1e4)
        return `${(v / 1e3).toFixed(0)}k`;
    if (a >= 1e3)
        return `${(v / 1e3).toFixed(1)}k`;
    if (a >= 100)
        return v.toFixed(0);
    if (a >= 10)
        return v.toFixed(1);
    if (a === 0)
        return "0";
    return v.toFixed(2);
}
/** A "nice" grid step (1, 2, 2.5, 5 × 10^n) for roughly `target` lines over `range`. */
export function niceStep(range, target = 8) {
    const raw = range / Math.max(1, target);
    const pow = 10 ** Math.floor(Math.log10(raw));
    for (const m of [1, 2, 2.5, 5, 10])
        if (raw <= m * pow)
            return m * pow;
    return 10 * pow;
}
