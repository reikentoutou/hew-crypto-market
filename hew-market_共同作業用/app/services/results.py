"""終了時の保有評価額・最終総資産・コイン別勝敗を計算する。
ラウンド終了処理から呼ばれ、一度確定した結果は再計算で上書きしない。
"""
# decimalから、ここで使うDecimalを読み込む。
from decimal import Decimal

# app.domain.modelsから、ここで使うCoinResult・Entry・Result・RoundStateを読み込む。
from app.domain.models import CoinResult, Entry, Result, RoundState
# app.services.pricingから、ここで使うquantize_amountを読み込む。
from app.services.pricing import quantize_amount


# 「get_outcome」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def get_outcome(profit: Decimal) -> str:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """コイン損益の符号から、勝ち・負け・引き分けの識別子を返す。"""
    # 条件を確認する：購入額を差し引いた損益が0より大きい場合に、次の処理へ進む。
    if profit > 0:
        # 'win'を呼び出し元に返し、この処理を終える。
        return "win"
    # 条件を確認する：購入額を差し引いた損益が0より小さい場合に、次の処理へ進む。
    if profit < 0:
        # 'loss'を呼び出し元に返し、この処理を終える。
        return "loss"
    # 'draw'を呼び出し元に返し、この処理を終える。
    return "draw"


# 「build_coin_result」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def build_coin_result(entry: Entry, round_state: RoundState, symbol: str) -> CoinResult:
    """1つのコインについて購入額・売却額・終了時評価額を集計する。
    損益は「売却額＋残存評価額−購入額」で計算する。
    """
    # 成立した取引履歴に、対象を繰り返し処理し、条件に合う値を取り出した結果を設定する。
    trades = [trade for trade in entry["trades"] if trade["symbol"] == symbol]
    # 購入に使った金額合計に、対象の数値を合計するを設定する。
    bought = sum(
        # 「sum」へ渡す引数またはその計算式の続き。
        (trade["amount"] for trade in trades if trade["side"] == "buy"),
        # 「Decimal」へ渡す引数またはその計算式の続き。
        Decimal(0),
    # 「sum」に渡す引数の指定をここで閉じる。
    )
    # 売却で受け取った金額合計に、対象の数値を合計するを設定する。
    sold = sum(
        # 「sum」へ渡す引数またはその計算式の続き。
        (trade["amount"] for trade in trades if trade["side"] == "sell"),
        # 「Decimal」へ渡す引数またはその計算式の続き。
        Decimal(0),
    # 「sum」に渡す引数の指定をここで閉じる。
    )
    # 終了時点の価格に、ラウンドの状態の「prices」の「symbol」の「-1」を設定する。
    final_price = round_state["prices"][symbol][-1]
    # 計算結果または変換対象の値に、小数第8位で端数を切り捨てた値を設定する。
    value = quantize_amount(entry["holdings"][symbol] * final_price)
    # 購入額を差し引いた損益に、小数第8位で端数を切り捨てた値を設定する。
    profit = quantize_amount(sold + value - bought)
    # 以下の項目を持つ辞書を呼び出し元に返し、この処理を終える。
    return {
        # そのコインを取引した体験として、boolを呼び出した結果を格納する。
        "traded": bool(trades),
        # 「purchased」の項目として、購入に使った金額合計が0より大きいを格納する。
        "purchased": bought > 0,
        # 購入に使った金額合計を結果に含める。
        "bought": bought,
        # 売却で受け取った金額合計を結果に含める。
        "sold": sold,
        # 計算結果または変換対象の値を結果に含める。
        "value": value,
        # 購入額を差し引いた損益を結果に含める。
        "profit": profit,
        # 「outcome」の項目として、get_outcomeを呼び出した結果を格納する。
        "outcome": get_outcome(profit),
    # ここまでを1つの辞書データとしてまとめる。
    }


# 「finalize_entry」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def finalize_entry(entry: Entry, round_state: RoundState, now: float) -> Result:
    """体験全体の総資産とコイン別結果を計算し、体験に記録する。
    既に結果がある場合はその結果を返し、確定値を変更しない。
    """
    # 終了確認が何度呼ばれても、一度確定した損益と順位の基準値は変えない。
    if entry["result"] is not None:
        # 今回の参加記録の「result」を呼び出し元に返し、この処理を終える。
        return entry["result"]

    # コイン別の集計結果に、対象を繰り返し処理し、条件に合う値を取り出した結果を設定する。
    coins = {
        # 引数・項目「symbol」：対象銘柄の名前。
        symbol: build_coin_result(entry, round_state, symbol)
        # 複数行で続く抽出条件。対象を順番に取り出し、指定条件に一致する値を使う。
        for symbol in entry["holdings"]
    # 受け取る引数の宣言を閉じ、ここから関数本体に入る。矢印の後は返す値の型。
    }
    # 保有コインの評価額合計に、対象の数値を合計するを設定する。
    token_value = sum((coin["value"] for coin in coins.values()), Decimal(0))
    # 使える資金と評価額の合計に、小数第8位で端数を切り捨てた値を設定する。
    total = quantize_amount(entry["balance"] + token_value)
    # 確定結果に、以下の項目を持つ辞書を設定する。
    result: Result = {
        # 使える資金と評価額の合計を結果に含める。
        "total": total,
        # 使える資金として、今回の参加記録の「balance」を格納する。
        "balance": entry["balance"],
        # 保有コインの評価額合計を結果に含める。
        "token_value": token_value,
        # 購入額を差し引いた損益として、使える資金と評価額の合計から今回の参加記録の「initial_balance」を引いた値を格納する。
        "profit": total - entry["initial_balance"],
        # コイン別の集計結果を結果に含める。
        "coins": coins,
        # 「finalized_at」の項目として、判定基準となる現在時刻を格納する。
        "finalized_at": now,
    # ここまでを1つの辞書データとしてまとめる。
    }
    # 今回の参加記録の「result」に、確定結果を設定する。
    entry["result"] = result
    # 確定結果を呼び出し元に返し、この処理を終える。
    return result
