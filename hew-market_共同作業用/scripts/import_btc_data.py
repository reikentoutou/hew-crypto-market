"""Binanceの1時間足CSVを検証し、アプリが読むJSONへ変換する。
ターミナルから実行する準備用スクリプトで、通常の画面表示時には実行されない。
一時ファイルを書き終えてから置き換え、途中の不完全なJSONを読ませない。
"""
# 標準機能・外部ライブラリのargparseを読み込む。
import argparse
# 標準機能・外部ライブラリのcsvを読み込む。
import csv
# 標準機能・外部ライブラリのhashlibを読み込む。
import hashlib
# 標準機能・外部ライブラリのjsonを読み込む。
import json
# 標準機能・外部ライブラリのosを読み込む。
import os
# 標準機能・外部ライブラリのtempfileを読み込む。
import tempfile
# datetimeから、ここで使うdatetime・timezoneを読み込む。
from datetime import datetime, timezone
# decimalから、ここで使うDecimalを読み込む。
from decimal import Decimal
# pathlibから、ここで使うPathを読み込む。
from pathlib import Path


# 「read_prices」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def read_prices(path):
    """CSVの5列目の終値を読み、価格が正の有限値かを確認する。
    元時刻を秒へ正規化し、1時間間隔・順序・重複・欠損も検査する。
    """
    # 出力用の行一覧に、空の一覧を設定する。
    rows = []
    # ファイルなどを開き、この範囲を抜けるときに後片付けする。
    with Path(path).open(newline="", encoding="utf-8-sig") as handle:
        # enumerateを呼び出した結果からindex・rowを1件ずつ取り出して処理する。
        for index, row in enumerate(csv.reader(handle), 1):
            # 条件を確認する：rowが存在しない、または偽である場合に、次の処理へ進む。
            if not row:
                # この項目を対象外として、次の項目の確認へ進む。
                continue
            # 失敗する可能性がある処理を実行し、下のexceptで対象のエラーを扱う。
            try:
                # 元データの時刻に、intを呼び出した結果を設定する。
                timestamp = int(row[0])
                # 公開データの時刻がミリ秒かマイクロ秒かを判定し、アプリでは秒にそろえる。
                divisor = 1_000_000 if timestamp >= 100_000_000_000_000 else 1_000
                # 条件を確認する：元データの時刻を元の時刻単位を秒へ直す除数で割った余り、または元データの時刻が0より小さい場合に、次の処理へ進む。
                if timestamp % divisor or timestamp < 0:
                    # 条件を満たさないため、エラーを通知してこの操作を中断する。
                    raise ValueError("時刻が不正です")
                # 秒にそろえた時刻に、元データの時刻を元の時刻単位を秒へ直す除数で割った整数部分を設定する。
                time_ = timestamp // divisor
                # 条件を確認する：秒にそろえた時刻を3600で割った余り場合に、次の処理へ進む。
                if time_ % 3600:
                    # 条件を満たさないため、エラーを通知してこの操作を中断する。
                    raise ValueError("1時間足の開始時刻ではありません")
                # 対象コインの価格に、誤差を抑えた小数として変換した値を設定する。
                price = Decimal(row[4])
                # 条件を確認する：price.is_finiteを呼び出した結果が存在しない、または偽である、または対象コインの価格が0以下である場合に、次の処理へ進む。
                if not price.is_finite() or price <= 0:
                    # 条件を満たさないため、エラーを通知してこの操作を中断する。
                    raise ValueError("終値は正の有限値にしてください")
                # 出力用の行一覧へ以下の項目を持つ辞書を1件追加する。
                rows.append({"time": time_, "close": str(price)})
            # 指定した種類のエラーが発生した場合に、次の処理を行う。
            except (IndexError, ValueError, ArithmeticError) as error:
                # 条件を満たさないため、エラーを通知してこの操作を中断する。
                raise ValueError(f"{index}行目が不正です: {error}") from error
    # 条件を確認する：要素数を数えた結果が13より小さい場合に、次の処理へ進む。
    if len(rows) < 13:
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise ValueError("最低13行の価格が必要です")
    # 条件を確認する：anyを呼び出した結果場合に、次の処理へ進む。
    if any(b["time"] - a["time"] != 3600 for a, b in zip(rows, rows[1:])):
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise ValueError("時刻の順序・重複・欠損を確認してください。1時間間隔が必要です")
    # 出力用の行一覧を呼び出し元に返し、この処理を終える。
    return rows


# 「import_prices」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def import_prices(source, output):
    """検証済みの終値と元データ情報をJSONへ保存する。
    一時ファイルの書込みを確定してから置換するため、取込失敗時に既存ファイルを壊さない。
    """
    # 価格データの出典情報・書き込み先または出力用の領域に、Pathを呼び出した結果・Pathを呼び出した結果を設定する。
    source, output = Path(source), Path(output)
    # 出力用の行一覧に、CSVの終値と時刻を検証して読み込んだ値を設定する。
    rows = read_prices(source)
    # 読み込んだデータに、以下の項目を持つ辞書を設定する。
    data = {"source": "Binance Public Data", "symbol": "BTCUSDT", "interval": "1h",
            # 「file」の項目として、価格データの出典情報.nameを格納する。
            "file": source.name, "sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            # 「imported_at」の項目として、datetime.now(timezone.utc).isoformatを呼び出した結果を格納する。
            "imported_at": datetime.now(timezone.utc).isoformat(), "rows": rows}
    # output.parent.mkdirを呼び出した結果。
    output.parent.mkdir(parents=True, exist_ok=True)
    # 置換前の一時ファイルに、未設定（None）を設定する。
    temporary = None
    # 失敗する可能性がある処理を実行し、下のexceptで対象のエラーを扱う。
    try:
        # ファイルなどを開き、この範囲を抜けるときに後片付けする。
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=output.parent, delete=False) as handle:
            # 置換前の一時ファイルに、Pathを呼び出した結果を設定する。
            temporary = Path(handle.name)
            # json.dumpを呼び出した結果。
            json.dump(data, handle, ensure_ascii=False, indent=2)
            # handle.flushを呼び出した結果。
            handle.flush()
            # os.fsyncを呼び出した結果。
            os.fsync(handle.fileno())
        # 書込みが終わったファイルをまとめて置換する。アプリが途中のJSONを読むことを防ぐ。
        os.replace(temporary, output)
    # 成功・失敗にかかわらず、後片付けの処理を実行する。
    finally:
        # 条件を確認する：置換前の一時ファイル、かつtemporary.existsを呼び出した結果場合に、次の処理へ進む。
        if temporary and temporary.exists():
            # temporary.unlinkを呼び出した結果。
            temporary.unlink()
    # 要素数を数えた結果を呼び出し元に返し、この処理を終える。
    return len(rows)


# 「main」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def main():
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """コマンドのCSVパスと保存先を読み取り、取込結果または失敗理由を表示する。"""
    # コマンドの引数を解析する処理に、argparse.ArgumentParserを呼び出した結果を設定する。
    parser = argparse.ArgumentParser(description=__doc__)
    # parser.add_argumentを呼び出した結果。
    parser.add_argument("csv", type=Path)
    # parser.add_argumentを呼び出した結果。
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "data/processed/btc_prices.json")
    # コマンド実行時の指定値に、parser.parse_argsを呼び出した結果を設定する。
    args = parser.parse_args()
    # 失敗する可能性がある処理を実行し、下のexceptで対象のエラーを扱う。
    try:
        # 取り込んだデータ件数に、検証したCSVを再生用JSONへ保存した結果を設定する。
        count = import_prices(args.csv, args.output)
    # 指定した種類のエラーが発生した場合に、次の処理を行う。
    except (ValueError, OSError) as error:
        # parser.exitを呼び出した結果。
        parser.exit(1, f"取込失敗: {error}\n")
    # printを呼び出した結果。
    print(f"{count}件を保存しました: {args.output}")


# 条件を確認する：__name__が'__main__'と等しい場合に、次の処理へ進む。
if __name__ == "__main__":
    # mainを呼び出した結果。
    main()
