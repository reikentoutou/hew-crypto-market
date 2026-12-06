"""価格の読み込み・抽選・時間に応じた再生。
ラウンド作成時に過去データを抽選し、売買時と画面更新時に現在価格を求める。
元データがない場合だけ、実データではないと明示した動作確認用価格を作る。
"""
# 標準機能・外部ライブラリのjsonを読み込む。
import json
# 標準機能・外部ライブラリのrandomを読み込む。
import random
# decimalから、ここで使うDecimal・ROUND_DOWNを読み込む。
from decimal import Decimal, ROUND_DOWN
# pathlibから、ここで使うPathを読み込む。
from pathlib import Path
# typingから、ここで使うAnyを読み込む。
from typing import Any

# app.domain.errorsから、ここで使うRuleErrorを読み込む。
from app.domain.errors import RuleError
# app.domain.modelsから、ここで使うRoundState・Settingsを読み込む。
from app.domain.models import RoundState, Settings

# 計算精度を小数第8位にそろえる単位に、誤差を抑えた小数として変換した値を設定する。
UNIT = Decimal("0.00000001")
# 開始価格1点と、更新後価格12点を使う。最後の更新価格は終了時の評価に使う。
PRICE_STEPS = 12


# 「quantize_amount」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def quantize_amount(value: Decimal) -> Decimal:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """金額・価格を小数第8位へそろえる。表示用の小数第2位とは別の計算精度。"""
    # Decimal(value).quantizeを呼び出した結果を呼び出し元に返し、この処理を終える。
    return Decimal(value).quantize(UNIT, rounding=ROUND_DOWN)


# 「load_price_data」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def load_price_data(path: Path) -> tuple[dict[str, Any], list[Decimal], list[int]]:
    """再生用JSONの銘柄・間隔・件数・価格・時刻の連続性を検証する。
    成功時は元情報、終値一覧、秒単位の時刻一覧を返す。
    """
    # 失敗する可能性がある処理を実行し、下のexceptで対象のエラーを扱う。
    try:
        # 読み込んだデータに、json.loadsを呼び出した結果を設定する。
        data = json.loads(path.read_text(encoding="utf-8"))
        # 条件を確認する：data.getを呼び出した結果が'BTCUSDT'と異なる、またはdata.getを呼び出した結果が'1h'と異なる場合に、次の処理へ進む。
        if data.get("symbol") != "BTCUSDT" or data.get("interval") != "1h":
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise ValueError("expected BTCUSDT hourly data")

        # 出力用の行一覧に、読み込んだデータの「rows」を設定する。
        rows = data["rows"]
        # 時間順の終値一覧に、対象を繰り返し処理し、条件に合う値を取り出した結果を設定する。
        closes = [Decimal(row["close"]) for row in rows]
        # 時間順の時刻一覧に、対象を繰り返し処理し、条件に合う値を取り出した結果を設定する。
        times = [int(row["time"]) for row in rows]
        # 条件を確認する：要素数を数えた結果が価格更新の回数に1を加えた値より小さい場合に、次の処理へ進む。
        if len(rows) < PRICE_STEPS + 1:
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise ValueError("not enough hourly bars")
        # 条件を確認する：anyを呼び出した結果場合に、次の処理へ進む。
        if any(not price.is_finite() or price <= 0 for price in closes):
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise ValueError("invalid prices")
        # 条件を確認する：anyを呼び出した結果場合に、次の処理へ進む。
        if any(end - start != 3600 for start, end in zip(times, times[1:])):
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise ValueError("missing hourly bars")
    # 指定した種類のエラーが発生した場合に、次の処理を行う。
    except (KeyError, ValueError, TypeError, ArithmeticError) as error:
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError("価格データが不正です。CSVを再検証してください。") from error

    # 読み込んだデータ・時間順の終値一覧・時間順の時刻一覧を呼び出し元に返し、この処理を終える。
    return data, closes, times


# 「create_sample_prices」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def create_sample_prices(config: Settings) -> dict[str, list[Decimal]]:
    """実データがない環境でも動作確認できるよう、12回分の仮の変動を作る。
    実際のBitcoinの履歴ではなく、画面にもサンプルと明示する。
    """
    # 抽選に使う乱数生成器に、random.SystemRandomを呼び出した結果を設定する。
    rng = random.SystemRandom()
    # 銘柄ごとの価格経路に、空の辞書を設定する。
    series = {}
    # アプリの設定の「TOKEN_SYMBOLS」から対象コインの名前を1件ずつ取り出して処理する。
    for symbol in config["TOKEN_SYMBOLS"]:
        # 銘柄ごとの価格に、アプリの設定の「INITIAL_TOKEN_PRICE」を設定する。
        prices = [config["INITIAL_TOKEN_PRICE"]]
        # rangeを呼び出した結果から_を1件ずつ取り出して処理する。
        for _ in range(PRICE_STEPS):
            # changeに、誤差を抑えた小数として扱うを10000で割った値を設定する。
            change = Decimal(rng.choice([-200, -100, -50, 0, 50, 100, 200])) / 10000
            # 銘柄ごとの価格へ小数第8位で端数を切り捨てるを1件追加する。
            prices.append(quantize_amount(prices[-1] * (1 + change)))
        # 銘柄ごとの価格経路の「symbol」に、銘柄ごとの価格を設定する。
        series[symbol] = prices
    # 銘柄ごとの価格経路を呼び出し元に返し、この処理を終える。
    return series


# 「create_price_series」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def create_price_series(
    # 引数・項目「config」：初期資金・制限時間などのアプリ設定。
    config: Settings,
# ここまでを1つの一覧・組としてまとめる。
) -> tuple[dict[str, list[Decimal]], dict[str, Any]]:
    """各コインで連続13点を抽選し、最初が10になるよう価格を換算する。
    元期間・ファイル・ハッシュも保存用の情報として返す。
    """
    # 読み込むファイルの場所に、Pathを呼び出した結果を設定する。
    path = Path(config["PRICE_DATA_PATH"])
    # 条件を確認する：path.existsを呼び出した結果が存在しない、または偽である場合に、次の処理へ進む。
    if not path.exists():
        # 価格データの出典情報に、以下の項目を持つ辞書を設定する。
        source = {
            # 「kind」の項目として、'sample'を格納する。
            "kind": "sample",
            # 「label」の項目として、'動作確認用サンプル（Bitcoin実データではありません）'を格納する。
            "label": "動作確認用サンプル（Bitcoin実データではありません）",
        # ここまでを1つの辞書データとしてまとめる。
        }
        # create_sample_pricesを呼び出した結果・価格データの出典情報を呼び出し元に返し、この処理を終える。
        return create_sample_prices(config), source

    # 読み込んだデータ・時間順の終値一覧・時間順の時刻一覧に、価格ファイルの形式と値を検証して読み込んだ値を設定する。
    data, closes, times = load_price_data(path)
    # 抽選に使う乱数生成器に、random.SystemRandomを呼び出した結果を設定する。
    rng = random.SystemRandom()
    # 全コイン共通の開始価格に、アプリの設定の「INITIAL_TOKEN_PRICE」を設定する。
    base = config["INITIAL_TOKEN_PRICE"]
    # 銘柄ごとの価格経路に、空の辞書を設定する。
    series = {}
    # 抽選元の期間に、空の辞書を設定する。
    periods = {}
    # アプリの設定の「TOKEN_SYMBOLS」から対象コインの名前を1件ずつ取り出して処理する。
    for symbol in config["TOKEN_SYMBOLS"]:
        # 抽選した開始位置に、rng.randrangeを呼び出した結果を設定する。
        start = rng.randrange(len(closes) - PRICE_STEPS)
        # バラバラの値ではなく連続した13点を選び、実際の上昇・下落の順序を保つ。
        selected = closes[start:start + PRICE_STEPS + 1]
        # 元の価格水準は使わず、開始価格からの変化の割合だけを模擬コインへ移す。
        prices = [quantize_amount(base * price / selected[0]) for price in selected]
        # 条件を確認する：anyを呼び出した結果場合に、次の処理へ進む。
        if any(price <= 0 for price in prices):
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise RuleError("換算後の価格が小さすぎます。")
        # 銘柄ごとの価格経路の「symbol」に、銘柄ごとの価格を設定する。
        series[symbol] = prices
        # 抽選元の期間の「symbol」に、以下の項目を持つ辞書を設定する。
        periods[symbol] = {"start": times[start], "end": times[start + PRICE_STEPS]}

    # 価格データの出典情報に、以下の項目を持つ辞書を設定する。
    source = {
        # 「kind」の項目として、'historical'を格納する。
        "kind": "historical",
        # 「label」の項目として、'Bitcoin過去データ'を格納する。
        "label": "Bitcoin過去データ",
        # 「file」の項目として、data.getを呼び出した結果を格納する。
        "file": data.get("file", path.name),
        # 「sha256」の項目として、data.getを呼び出した結果を格納する。
        "sha256": data.get("sha256"),
        # 抽選元の期間を結果に含める。
        "periods": periods,
    # ここまでを1つの辞書データとしてまとめる。
    }
    # 銘柄ごとの価格経路・価格データの出典情報を呼び出し元に返し、この処理を終える。
    return series, source


# 「get_price_step」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def get_price_step(round_state: RoundState, now: float, config: Settings) -> int:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """サーバーの経過時間を更新間隔で割り、公開する価格の位置を0〜12で返す。"""
    # 条件を確認する：ラウンドの状態の「started_at」が未設定（None）と同一である場合に、次の処理へ進む。
    if round_state["started_at"] is None:
        # 0を呼び出し元に返し、この処理を終える。
        return 0
    # 開始からの経過時間（秒）に、大きい方の値を採用した値を設定する。
    elapsed = max(0, now - round_state["started_at"])
    # 小さい方の値を採用した値を呼び出し元に返し、この処理を終える。
    return min(PRICE_STEPS, int(elapsed // config["PRICE_UPDATE_INTERVAL_SECONDS"]))


# 「get_prices」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def get_prices(round_state: RoundState, step: int) -> dict[str, Decimal]:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """指定した段階の価格を、コイン名をキーにした辞書で返す。"""
    # 対象を繰り返し処理し、条件に合う値を取り出した結果を呼び出し元に返し、この処理を終える。
    return {symbol: prices[step] for symbol, prices in round_state["prices"].items()}
