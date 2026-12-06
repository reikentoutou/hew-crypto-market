"""現在のブラウザと体験の対応確認、画面へ返す状態の組立てを担当する。
参加者IDと体験IDの組合せを検証し、他人の状態を参照させない。
価格の履歴は公開済みの範囲だけを返し、未来の価格は送信しない。
"""
# 標準機能・外部ライブラリのtimeを読み込む。
import time
# decimalから、ここで使うDecimalを読み込む。
from decimal import Decimal
# typingから、ここで使うAnyを読み込む。
from typing import Any

# flaskから、ここで使うcurrent_app・sessionを読み込む。
from flask import current_app, session

# app.domain.errorsから、ここで使うRuleErrorを読み込む。
from app.domain.errors import RuleError
# app.domain.modelsから、ここで使うEntry・RoundState・Settingsを読み込む。
from app.domain.models import Entry, RoundState, Settings
# app.infrastructure.memoryから、ここで使うMemoryRepositoryを読み込む。
from app.infrastructure.memory import MemoryRepository
# app.services.pricingから、ここで使うget_price_step・get_prices・quantize_amountを読み込む。
from app.services.pricing import get_price_step, get_prices, quantize_amount


# 「get_session_entry」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def get_session_entry(repository: MemoryRepository) -> Entry | None:
    """ブラウザの体験IDと参加者IDが両方一致する体験を返す。
    他人の体験IDだけを指定しても取得できないようにする。
    """
    # 今回の参加記録に、IDから参加記録を探すを設定する。
    entry = repository.find_entry(session.get("entry_id"))
    # 条件を確認する：今回の参加記録が存在しない、または偽である、または今回の参加記録の「player_id」がsession.getを呼び出した結果と異なる場合に、次の処理へ進む。
    if not entry or entry["player_id"] != session.get("player_id"):
        # 未設定（None）を呼び出し元に返し、この処理を終える。
        return None
    # 今回の参加記録を呼び出し元に返し、この処理を終える。
    return entry


# 「require_session_entry」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def require_session_entry(repository: MemoryRepository) -> Entry:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """自分の体験がない場合に、参加登録が必要であることを例外で知らせる。"""
    # 今回の参加記録に、セッションと一致する参加記録を取得した結果を設定する。
    entry = get_session_entry(repository)
    # 条件を確認する：今回の参加記録が未設定（None）と同一である場合に、次の処理へ進む。
    if entry is None:
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError(
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "参加登録からやり直してください。",
            # 名前付き引数「status」に、ブラウザーへ返すHTTP状態番号を指定する。
            status=401,
            # 名前付き引数「code」に、画面側が失敗の種類を判別する識別子を指定する。
            code="not_joined",
        # 「RuleError」に渡す引数の指定をここで閉じる。
        )
    # 今回の参加記録を呼び出し元に返し、この処理を終える。
    return entry


# 「build_game_state」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def build_game_state(
    # 引数・項目「entry」：今回の参加記録。残高・保有量・取引履歴を持つ。
    entry: Entry,
    # 引数・項目「round_state」：参加者に共通するラウンドの状態。
    round_state: RoundState,
    # 引数・項目「config」：初期資金・制限時間などのアプリ設定。
    config: Settings,
    # 引数・項目「now」：判定に使うサーバーの現在時刻。
    now: float,
# ここまでを1つの一覧・組としてまとめる。
) -> dict[str, Any]:
    """現在価格・残高・評価額・残り時間・履歴を、画面向けの辞書へまとめる。
    未来の価格と抽選元の期間は含めず、取引履歴は直近20件まで返す。
    """
    # 現在公開されている価格の段階に、経過時間から現在の価格段階を求めた結果を設定する。
    step = get_price_step(round_state, now, config)
    # 銘柄ごとの価格に、指定段階の銘柄別価格を取得した結果を設定する。
    prices = get_prices(round_state, step)
    # 画面へ返すコイン情報一覧に、空の一覧を設定する。
    tokens = []
    # prices.itemsを呼び出した結果から対象コインの名前・対象コインの価格を1件ずつ取り出して処理する。
    for symbol, price in prices.items():
        # 開始から終了までの価格経路に、ラウンドの状態の「prices」の「symbol」を設定する。
        history = round_state["prices"][symbol]
        # 前回の値または成立記録に、開始から終了までの価格経路の「max(0, step - 1)」を設定する。
        previous = history[max(0, step - 1)]
        # 画面へ返すコイン情報一覧へ以下の項目を持つ辞書を1件追加する。
        tokens.append({
            # 対象コインの名前を結果に含める。
            "symbol": symbol,
            # 対象コインの価格を結果に含める。
            "price": price,
            # 受け渡すコイン数量として、今回の参加記録の「holdings」の「symbol」を格納する。
            "quantity": entry["holdings"][symbol],
            # 計算結果または変換対象の値として、小数第8位で端数を切り捨てた値を格納する。
            "value": quantize_amount(entry["holdings"][symbol] * price),
            # 「change」の項目として、対象コインの価格を前回の値または成立記録で割った値から1を引いた値と100を掛けた値を格納する。
            "change": (price / previous - 1) * 100,
            # 開始から終了までの価格経路として、開始から終了までの価格経路の「:step + 1」を格納する。
            "history": history[:step + 1],
            # 「start_change」の項目として、対象コインの価格を開始から終了までの価格経路の「0」で割った値から1を引いた値と100を掛けた値を格納する。
            "start_change": (price / history[0] - 1) * 100,
        # ここまでを1つの辞書データとしてまとめる。
        })

    # 保有コインの評価額合計に、対象の数値を合計するを設定する。
    token_value = sum((token["value"] for token in tokens), Decimal(0))
    # ラウンドの開始時刻に、ラウンドの状態の「started_at」を設定する。
    started_at = round_state["started_at"]
    # ラウンドの終了時刻に、ラウンドの状態の「ends_at」を設定する。
    ends_at = round_state["ends_at"]
    # 公開済みの履歴だけを返す。未来の価格と元期間はサーバー内に残す。
    return {
        # 対象ラウンドのIDとして、ラウンドの状態の「id」を格納する。
        "round_id": round_state["id"],
        # 「round_number」の項目として、ラウンドの状態の「number」を格納する。
        "round_number": round_state["number"],
        # 「status」の項目として、ラウンドの状態の「status」を格納する。
        "status": round_state["status"],
        # 「server_time」の項目として、判定基準となる現在時刻を格納する。
        "server_time": now,
        # ラウンドの終了時刻を結果に含める。
        "ends_at": ends_at,
        # 残り時間（秒）として、ラウンドの終了時刻場合は大きい方の値を採用する、それ以外は未設定（None）を格納する。
        "remaining": max(0, ends_at - now) if ends_at else None,
        # 現在公開されている価格の段階を結果に含める。
        "step": step,
        # 使える資金として、今回の参加記録の「balance」を格納する。
        "balance": entry["balance"],
        # 使える資金と評価額の合計として、小数第8位で端数を切り捨てた値を格納する。
        "total": quantize_amount(entry["balance"] + token_value),
        # 「duration」の項目として、アプリの設定の「ROUND_DURATION_SECONDS」を格納する。
        "duration": config["ROUND_DURATION_SECONDS"],
        # 開始からの経過時間（秒）として、ラウンドの開始時刻場合は大きい方の値を採用する、それ以外は0を格納する。
        "elapsed": max(0, now - started_at) if started_at else 0,
        # 「interval」の項目として、アプリの設定の「PRICE_UPDATE_INTERVAL_SECONDS」を格納する。
        "interval": config["PRICE_UPDATE_INTERVAL_SECONDS"],
        # 初期資金として、今回の参加記録の「initial_balance」を格納する。
        "initial_balance": entry["initial_balance"],
        # 「trade_count」の項目として、要素数を数えた結果を格納する。
        "trade_count": len(entry["trades"]),
        # 画面へ返すコイン情報一覧を結果に含める。
        "tokens": tokens,
        # 「source_kind」の項目として、ラウンドの状態の「source」の「kind」を格納する。
        "source_kind": round_state["source"]["kind"],
        # 「source_label」の項目として、ラウンドの状態の「source」の「label」を格納する。
        "source_label": round_state["source"]["label"],
        # 成立した取引履歴として、一覧へ変換した結果を格納する。
        "trades": list(reversed(entry["trades"][-20:])),
        # 確定結果として、今回の参加記録の「result」を格納する。
        "result": entry["result"],
    # ここまでを1つの辞書データとしてまとめる。
    }


# 「serialize_response」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def serialize_response(value: Any) -> Any:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """辞書や配列をたどり、Decimalを正確な文字列としてJSONへ渡せる形にする。"""
    # 条件を確認する：isinstanceを呼び出した結果場合に、次の処理へ進む。
    if isinstance(value, Decimal):
        # formatを呼び出した結果を呼び出し元に返し、この処理を終える。
        return format(value, "f")
    # 条件を確認する：isinstanceを呼び出した結果場合に、次の処理へ進む。
    if isinstance(value, dict):
        # 対象を繰り返し処理し、条件に合う値を取り出した結果を呼び出し元に返し、この処理を終える。
        return {key: serialize_response(item) for key, item in value.items()}
    # 条件を確認する：isinstanceを呼び出した結果場合に、次の処理へ進む。
    if isinstance(value, (list, tuple)):
        # 対象を繰り返し処理し、条件に合う値を取り出した結果を呼び出し元に返し、この処理を終える。
        return [serialize_response(item) for item in value]
    # 計算結果または変換対象の値を呼び出し元に返し、この処理を終える。
    return value


# 「get_server_time」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def get_server_time() -> float:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """判定の基準時刻を取得する。検証時は設定した時計、通常はサーバー時刻を使う。"""
    # current_app.config.get('CLOCK', time.time)を呼び出した結果を呼び出し元に返し、この処理を終える。
    return current_app.config.get("CLOCK", time.time)()
