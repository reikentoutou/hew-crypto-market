# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = ["pyarrow==20.0.0", "exchange-calendars==4.11.3", "pandas==2.2.3", "numpy==1.26.4"]
# ///
"""2024年の通常取引分を研究・教育用の相対価格に変換する。uv run で再生成できる。"""

import argparse
import base64
import hashlib
import json
import struct
import tempfile
import urllib.request
import zlib
from datetime import UTC, datetime
from decimal import Decimal
from itertools import groupby
from pathlib import Path

import exchange_calendars
import pyarrow.parquet

REVISION = "eff0dac55d843b3b83caec819efa213021a3e3e5"
ORIGIN = f"https://huggingface.co/datasets/syncster-data/historical-market-data/resolve/{REVISION}"
# 学部、出典の実在銘柄、固定リビジョンにある Parquet 全体の SHA-256。
FILES = [
    ("GAME", "TTWO", "51b8a89f156c812126f7ec98f129e06decb84cf6f4cbf7dbd195c45165b2907d"),
    ("CG", "ADBE", "214b139a1550ea93cae50b51abce109286b722dccb0576921fca92c21127b62d"),
    ("MUSIC", "SPOT", "d1a86d4beb27325280d21da9f02e5664ea6ed6abe2a49b0f03aa47cffbd1261a"),
    ("CAR", "F", "3de4dfd467dd670ba205c7f87d9221420c44cf7094a6ce19576d50b94d2496f1"),
    ("AI", "AMD", "3b0ffd18282dc4d6b69ff4f0195408d008ea89753570a7c8987a00dc310ebc60"),
    ("WEB", "AMZN", "ebc67525a3a9a7dcc36438bad30eb22840ff7df5d8fa6faa1d7bbaf8d0937569"),
    ("IT_ADV", "IBM", "9ced018abfae6f09ca1590832168ef8f15d02de4d462049e4f76324b2a1e5399"),
]
SCALE = 100_000_000
OUTPUT = Path(__file__).resolve().parents[1] / "amplify/functions/market/data/replay-2024.json"


def source_path(directory, ticker, expected_hash):
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{ticker}.parquet"
    if not path.exists():
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as tmp:
            download = Path(tmp.name)
        try:
            urllib.request.urlretrieve(f"{ORIGIN}/data/stocks/1m/{ticker[0]}/{ticker}.parquet", download)
            if hashlib.sha256(download.read_bytes()).hexdigest() != expected_hash:
                raise ValueError(f"{ticker}: archive download failed its SHA-256 check")
            download.replace(path)
        finally:
            download.unlink(missing_ok=True)
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected_hash:
        raise ValueError(f"{path}: unexpected SHA-256")
    return path


def minute_closes(path, ticker, minutes):
    frame = pyarrow.parquet.read_table(
        path,
        columns=["ts", "symbol", "close", "volume"],
        filters=[("ts", ">=", datetime(2024, 1, 1, tzinfo=UTC)), ("ts", "<", datetime(2025, 1, 1, tzinfo=UTC))],
    ).to_pandas().set_index("ts")
    frame = frame.loc[frame.index.isin(minutes)]
    if set(frame.symbol) != {ticker} or not frame.index.is_unique or (frame.volume < 0).any():
        raise ValueError(f"{ticker}: invalid symbol, timestamp or volume")
    close = frame.loc[frame.volume > 0, "close"]
    if close.isna().any() or not close.map(lambda value: 0 < value < float("inf")).all():
        raise ValueError(f"{ticker}: invalid traded price")
    if set(close.index.date) != set(minutes.date):
        raise ValueError(f"{ticker}: a trading session has no observed prices")
    return close.reindex(minutes)


def delta_bytes(column):
    # 列ごとに前行との差分を詰める。先頭値は 0 からの差分。
    previous = 0
    deltas = []
    for value in column:
        deltas.append(value - previous)
        previous = value
    return struct.pack(f"<{len(deltas)}i", *deltas)


def build(directory):
    calendar = exchange_calendars.get_calendar("XNYS", start="2024-01-01", end="2024-12-31", side="left")
    minutes = calendar.minutes
    stocks = {
        instrument: minute_closes(source_path(directory, ticker, digest), ticker, minutes)
        for instrument, ticker, digest in FILES
    }
    # 銘柄間で初値が揃うまで待つ。取引時間中の欠測分は時計から削らない。
    first = max(series.first_valid_index() for series in stocks.values())
    grid = minutes[minutes >= first]
    columns = [delta_bytes([int(stamp.timestamp()) // 60 for stamp in grid])]
    for name, series in stocks.items():
        missing = series.loc[grid].isna()
        gap = max((len(list(run)) for absent, run in groupby(missing) if absent), default=0)
        prices = series.ffill().loc[grid]
        opening = Decimal(str(prices.iloc[0]))
        ratios = [int(Decimal(str(value)) * SCALE / opening) for value in prices]
        columns.append(delta_bytes(ratios))
        print(f"{name}: observed={len(grid) - int(missing.sum())}, carried={int(missing.sum())}, longest={gap}")
    packed = b"".join(columns)
    return {
        "length": len(grid),
        "symbols": list(stocks),
        "sha256": hashlib.sha256(packed).hexdigest(),
        "deltaZlibBase64": base64.b64encode(zlib.compress(packed, level=9)).decode("ascii"),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True, help="生データを置く、リポジトリ外のフォルダー")
    args = parser.parse_args()
    data = build(args.cache)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"minutes={data['length']}, sha256={data['sha256']}, bytes={OUTPUT.stat().st_size}")
