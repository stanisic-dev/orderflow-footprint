"""Trim a Binance aggTrades dump to a time window and write the compact demo format.

Input: a daily CSV from https://data.binance.vision/ (futures/um/daily/aggTrades).
Output: gzip text, one trade per line, delta-encoded:

    #v1 base=<first time ms> p0=<first price in ticks> tick=0.1 lot=0.001
    <ms since previous>,<ticks since previous>,<qty in lots, negative = seller was the aggressor>

Usage:
    python3 tools/encode_aggtrades.py BTCUSDT-aggTrades-2026-12-06.csv \
        --start 2026-12-06T14:00 --hours 3 --out docs/data/btcusdt.csv.gz
"""

from __future__ import annotations

import argparse
import csv
import gzip
from datetime import datetime, timezone


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("csv")
    ap.add_argument("--start", required=True, help="UTC, e.g. 2026-12-06T14:00")
    ap.add_argument("--hours", type=float, default=3)
    ap.add_argument("--tick", type=float, default=0.1)
    ap.add_argument("--lot", type=float, default=0.001)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    start = int(datetime.fromisoformat(a.start).replace(tzinfo=timezone.utc).timestamp() * 1000)
    end = start + int(a.hours * 3_600_000)
    lines: list[str] = []
    prev_t = prev_p = None
    with open(a.csv, newline="") as f:
        r = csv.reader(f)
        next(r)
        for row in r:
            t = int(row[5])
            if t < start:
                continue
            if t >= end:
                break
            p = round(float(row[1]) / a.tick)
            q = round(float(row[2]) / a.lot)
            if row[6] == "true":  # buyer was the maker -> the seller hit the bid
                q = -q
            if prev_t is None:
                lines.append(f"#v1 base={t} p0={p} tick={a.tick} lot={a.lot}")
                prev_t, prev_p = t, p
            lines.append(f"{t - prev_t},{p - prev_p},{q}")
            prev_t, prev_p = t, p
    data = gzip.compress("\n".join(lines).encode(), 9)
    with open(a.out, "wb") as f:
        f.write(data)
    print(f"{len(lines) - 1} trades, {len(data)} bytes -> {a.out}")


if __name__ == "__main__":
    main()
