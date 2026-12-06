"""CSVの検証だけを実行する準備用スクリプト。
import_btc_data.pyと同じ検証処理を使うが、価格JSONは作成・更新しない。
"""
# 標準機能・外部ライブラリのargparseを読み込む。
import argparse
# pathlibから、ここで使うPathを読み込む。
from pathlib import Path

# import_btc_dataから、ここで使うread_pricesを読み込む。
from import_btc_data import read_prices

# 条件を確認する：__name__が'__main__'と等しい場合に、次の処理へ進む。
if __name__ == "__main__":
    # コマンドの引数を解析する処理に、argparse.ArgumentParserを呼び出した結果を設定する。
    parser = argparse.ArgumentParser(description="Binanceの1時間足CSVを検証する")
    # parser.add_argumentを呼び出した結果。
    parser.add_argument("csv", type=Path)
    # 出力用の行一覧に、CSVの終値と時刻を検証して読み込んだ値を設定する。
    rows = read_prices(parser.parse_args().csv)
    # printを呼び出した結果。
    print(f"検証済み: {len(rows)}件、1時間間隔、終値はすべて正の有限値")
