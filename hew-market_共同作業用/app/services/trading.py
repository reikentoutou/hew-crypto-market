"""購入・売却の見積りと成立処理。routes/api.pyから呼ばれる。
注文を検証してから、残高・保有量・履歴をまとめて変更する。
同じ注文IDの再送には以前の結果を返し、二重取引を防ぐ。
"""
# decimalから、ここで使うDecimal・ROUND_DOWN・ROUND_UPを読み込む。
from decimal import Decimal, ROUND_DOWN, ROUND_UP
# typingから、ここで使うAnyを読み込む。
from typing import Any

# app.domain.errorsから、ここで使うRuleErrorを読み込む。
from app.domain.errors import RuleError
# app.domain.modelsから、ここで使うEntry・Quote・RoundState・Settings・Tradeを読み込む。
from app.domain.models import Entry, Quote, RoundState, Settings, Trade
# app.domain.tradingから、ここで使うOrderSide・TradeRequestを読み込む。
from app.domain.trading import OrderSide, TradeRequest
# app.infrastructure.memoryから、ここで使うMemoryRepositoryを読み込む。
from app.infrastructure.memory import MemoryRepository
# app.services.pricingから、ここで使うUNIT・get_price_step・get_pricesを読み込む。
from app.services.pricing import UNIT, get_price_step, get_prices
# app.services.roundsから、ここで使うfinalize_due_roundsを読み込む。
from app.services.rounds import finalize_due_rounds


# 「build_quote」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def build_quote(
    # 引数・項目「entry」：今回の参加記録。残高・保有量・取引履歴を持つ。
    entry: Entry,
    # 引数・項目「round_state」：参加者に共通するラウンドの状態。
    round_state: RoundState,
    # 引数・項目「config」：初期資金・制限時間などのアプリ設定。
    config: Settings,
    # 引数・項目「order」：検証済みの注文内容。
    order: TradeRequest,
    # 引数・項目「now」：判定に使うサーバーの現在時刻。
    now: float,
# 受け取る引数の宣言を閉じ、ここから関数本体に入る。矢印の後は返す値の型。
) -> Quote:
    """終了・価格更新・取引上限・残高・保有量を検証し、成立予定数量を返す。
    購入は切捨て、売却は切上げで数量を調整し、端数の往復で資金が増えないようにする。
    """
    # 条件を確認する：ラウンドの状態の「status」が'active'と異なる、または判定基準となる現在時刻がラウンドの状態の「ends_at」以上である場合に、次の処理へ進む。
    if round_state["status"] != "active" or now >= round_state["ends_at"]:
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError(
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "このラウンドの取引は終了しました。",
            # 名前付き引数「status」に、ブラウザーへ返すHTTP状態番号を指定する。
            status=409,
            # 名前付き引数「code」に、画面側が失敗の種類を判別する識別子を指定する。
            code="round_closed",
        # 「RuleError」に渡す引数の指定をここで閉じる。
        )

    # 現在公開されている価格の段階に、経過時間から現在の価格段階を求めた結果を設定する。
    step = get_price_step(round_state, now, config)
    # 条件を確認する：検証済みの注文内容.stepが現在公開されている価格の段階と異なる場合に、次の処理へ進む。
    if order.step != step:
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError(
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "価格が更新されました。最新の価格で確認し直してください。",
            # 名前付き引数「status」に、ブラウザーへ返すHTTP状態番号を指定する。
            status=409,
            # 名前付き引数「code」に、画面側が失敗の種類を判別する識別子を指定する。
            code="price_changed",
        # 「RuleError」に渡す引数の指定をここで閉じる。
        )
    # 条件を確認する：要素数を数えた結果がconfig.getを呼び出した結果以上である場合に、次の処理へ進む。
    if len(entry["trades"]) >= config.get("MAX_TRADES_PER_ENTRY", 120):
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError(
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "この体験の取引回数の上限に達しました。",
            # 名前付き引数「status」に、ブラウザーへ返すHTTP状態番号を指定する。
            status=409,
            # 名前付き引数「code」に、画面側が失敗の種類を判別する識別子を指定する。
            code="trade_limit",
        # 「RuleError」に渡す引数の指定をここで閉じる。
        )

    # 対象コインの価格に、指定段階の銘柄別価格を取得した結果の「order.symbol」を設定する。
    price = get_prices(round_state, step)[order.symbol]
    # 指定した取引額に、誤差を抑えた小数として変換した値を設定する。
    amount = Decimal(order.amount)
    # 購入で多めの数量を渡さず、売却で少なめの数量だけを引かないよう、丸める向きを分ける。
    rounding = ROUND_DOWN if order.side == OrderSide.BUY else ROUND_UP
    # 受け渡すコイン数量に、(amount / price).quantizeを呼び出した結果を設定する。
    quantity = (amount / price).quantize(UNIT, rounding=rounding)
    # 条件を確認する：受け渡すコイン数量が0以下である場合に、次の処理へ進む。
    if quantity <= 0:
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError("この価格では取引できません。", code="invalid_quantity")
    # 条件を確認する：検証済みの注文内容.sideがOrderSide.BUYと等しい、かつ今回の参加記録の「balance」が指定した取引額より小さい場合に、次の処理へ進む。
    if order.side == OrderSide.BUY and entry["balance"] < amount:
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError("HEWCoin残高が不足しています。", code="insufficient_balance")
    # 条件を確認する：検証済みの注文内容.sideがOrderSide.SELLと等しい、かつ今回の参加記録の「holdings」の「order.symbol」が受け渡すコイン数量より小さい場合に、次の処理へ進む。
    if order.side == OrderSide.SELL and entry["holdings"][order.symbol] < quantity:
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError(
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "売却できる保有量が不足しています。",
            # 名前付き引数「code」に、画面側が失敗の種類を判別する識別子を指定する。
            code="insufficient_holdings",
        # 「RuleError」に渡す引数の指定をここで閉じる。
        )

    # 資金の増減分に、検証済みの注文内容.sideがOrderSide.BUYと等しい場合は-amount、それ以外は指定した取引額を設定する。
    balance_change = -amount if order.side == OrderSide.BUY else amount
    # 次の価格切り替え時刻に、ラウンドの状態の「started_at」に現在公開されている価格の段階に1を加えた値とアプリの設定の「PRICE_UPDATE_INTERVAL_SECONDS」を掛けた値を加えた値を設定する。
    next_update = round_state["started_at"] + (step + 1) * config["PRICE_UPDATE_INTERVAL_SECONDS"]
    # 以下の項目を持つ辞書を呼び出し元に返し、この処理を終える。
    return {
        # 再送を識別する注文IDとして、検証済みの注文内容.request_idを格納する。
        "request_id": order.request_id,
        # 対象コインの名前として、検証済みの注文内容.symbolを格納する。
        "symbol": order.symbol,
        # 購入または売却の区分として、検証済みの注文内容.side.valueを格納する。
        "side": order.side.value,
        # 指定した取引額を結果に含める。
        "amount": amount,
        # 受け渡すコイン数量を結果に含める。
        "quantity": quantity,
        # 対象コインの価格を結果に含める。
        "price": price,
        # 現在公開されている価格の段階を結果に含める。
        "step": step,
        # 「balance_after」の項目として、今回の参加記録の「balance」に資金の増減分を加えた値を格納する。
        "balance_after": entry["balance"] + balance_change,
        # 「expires_at」の項目として、小さい方の値を採用した値を格納する。
        "expires_at": min(round_state["ends_at"], next_update),
    # ここまでを1つの辞書データとしてまとめる。
    }


# 「execute_trade」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def execute_trade(
    # 引数・項目「entry」：今回の参加記録。残高・保有量・取引履歴を持つ。
    entry: Entry,
    # 引数・項目「round_state」：参加者に共通するラウンドの状態。
    round_state: RoundState,
    # 引数・項目「config」：初期資金・制限時間などのアプリ設定。
    config: Settings,
    # 引数・項目「payload」：ブラウザーから受け取った注文データ。
    payload: dict[str, Any],
    # 引数・項目「now」：判定に使うサーバーの現在時刻。
    now: float,
# 受け取る引数の宣言を閉じ、ここから関数本体に入る。矢印の後は返す値の型。
) -> Trade:
    """注文IDを確認してから見積りを作り、資産と履歴をまとめて更新する。
    同じIDの同じ注文なら過去の成立結果を返し、異なる内容なら拒否する。
    """
    # 検証済みの注文内容に、TradeRequest.parseを呼び出した結果を設定する。
    order = TradeRequest.parse(payload, config["TOKEN_SYMBOLS"], config["TRADE_AMOUNTS"])
    # 確定済み注文の再送は、終了時刻の検証より先に結果を返す。終了後の結果照会にも対応する。
    previous = entry["orders"].get(order.request_id)
    # 条件を確認する：前回の値または成立記録が未設定（None）と同一でない場合に、次の処理へ進む。
    if previous is not None:
        # previous_detailsに、前回の値または成立記録の「symbol」・前回の値または成立記録の「side」・前回の値または成立記録の「amount」を設定する。
        previous_details = (previous["symbol"], previous["side"], previous["amount"])
        # order_detailsに、検証済みの注文内容.symbol・検証済みの注文内容.side.value・誤差を抑えた小数として変換した値を設定する。
        order_details = (order.symbol, order.side.value, Decimal(order.amount))
        # 条件を確認する：previous_detailsがorder_detailsと異なる場合に、次の処理へ進む。
        if previous_details != order_details:
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise RuleError(
                # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
                "同じ注文IDに異なる内容は指定できません。",
                # 名前付き引数「status」に、ブラウザーへ返すHTTP状態番号を指定する。
                status=409,
                # 名前付き引数「code」に、画面側が失敗の種類を判別する識別子を指定する。
                code="order_conflict",
            # 「RuleError」に渡す引数の指定をここで閉じる。
            )
        # 前回の値または成立記録を呼び出し元に返し、この処理を終える。
        return previous

    # サーバーで計算した見積もりに、残高・数量・時刻を検証して見積もりを作成した値を設定する。
    quote = build_quote(entry, round_state, config, order, now)
    # 保有数量の増減分に、検証済みの注文内容.sideがOrderSide.BUYと等しい場合はサーバーで計算した見積もりの「quantity」、それ以外は-quote['quantity']を設定する。
    quantity_change = quote["quantity"] if order.side == OrderSide.BUY else -quote["quantity"]
    # tradeに、以下の項目を持つ辞書を設定する。
    trade: Trade = {
        # 再送を識別する注文IDとして、サーバーで計算した見積もりの「request_id」を格納する。
        "request_id": quote["request_id"],
        # 対象コインの名前として、サーバーで計算した見積もりの「symbol」を格納する。
        "symbol": quote["symbol"],
        # 購入または売却の区分として、サーバーで計算した見積もりの「side」を格納する。
        "side": quote["side"],
        # 指定した取引額として、サーバーで計算した見積もりの「amount」を格納する。
        "amount": quote["amount"],
        # 受け渡すコイン数量として、サーバーで計算した見積もりの「quantity」を格納する。
        "quantity": quote["quantity"],
        # 対象コインの価格として、サーバーで計算した見積もりの「price」を格納する。
        "price": quote["price"],
        # 現在公開されている価格の段階として、サーバーで計算した見積もりの「step」を格納する。
        "step": quote["step"],
        # 「executed_at」の項目として、判定基準となる現在時刻を格納する。
        "executed_at": now,
    # ここまでを1つの辞書データとしてまとめる。
    }

    # 全項目の検証後、同じロックの中で資金・保有量・履歴を一括更新する。
    entry["balance"] = quote["balance_after"]
    # 今回の参加記録の「holdings」の「order.symbol」を保有数量の増減分分増やす。
    entry["holdings"][order.symbol] += quantity_change
    # 今回の参加記録の「trades」へtradeを1件追加する。
    entry["trades"].append(trade)
    # 成立した注文をIDで引けるようにし、通信切断後の再送でも同じ取引を返す。
    entry["orders"][order.request_id] = trade
    # tradeを呼び出し元に返し、この処理を終える。
    return trade


# 関連するデータや操作をまとめるクラスの定義を開始する。
class TradingService:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """保存層と設定を受け取り、APIからの見積りと注文を処理する窓口。"""
    # 「__init__」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def __init__(self, repository: MemoryRepository, config: Settings) -> None:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """使用する保存層と体験設定を受け取り、各売買処理で共有する。"""
        # self.repositoryに、メモリ上の保存領域を設定する。
        self.repository = repository
        # self.configに、アプリの設定を設定する。
        self.config = config

    # 「quote_order」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def quote_order(self, entry_id: str, payload: dict[str, Any], now: float) -> Quote:
        """体験の終了状態と現在価格を確認し、検証済みの見積りを返す。
        クライアントの価格段階は使わず、サーバーが求めた段階で見積もる。
        """
        # 共有データの読み書きが重ならないよう、この範囲をロックする。
        with self.repository.lock:
            # 終了時刻を過ぎたラウンドを確定する。
            finalize_due_rounds(self.repository, now)
            # 今回の参加記録に、IDから参加記録を探すを設定する。
            entry = self.repository.find_entry(entry_id)
            # ラウンドの状態に、IDからラウンドを探すを設定する。
            round_state = self.repository.find_round(entry["round_id"])
            # 現在公開されている価格の段階に、経過時間から現在の価格段階を求めた結果を設定する。
            step = get_price_step(round_state, now, self.config)
            # 検証済みの注文内容に、TradeRequest.parseを呼び出した結果を設定する。
            order = TradeRequest.parse(
                # 「dict」へ渡す引数またはその計算式の続き。
                dict(payload, step=step),
                # 「TradeRequest.parse」へ渡す引数またはその計算式の続き。
                self.config["TOKEN_SYMBOLS"],
                # 「TradeRequest.parse」へ渡す引数またはその計算式の続き。
                self.config["TRADE_AMOUNTS"],
            # 「TradeRequest.parse」に渡す引数の指定をここで閉じる。
            )
            # 残高・数量・時刻を検証して見積もりを作成した値を呼び出し元に返し、この処理を終える。
            return build_quote(entry, round_state, self.config, order, now)

    # 「place_order」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def place_order(self, entry_id: str, payload: dict[str, Any], now: float) -> Trade:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """同じロックの中で終了確認と注文成立処理を行う。"""
        # 共有データの読み書きが重ならないよう、この範囲をロックする。
        with self.repository.lock:
            # 終了時刻を過ぎたラウンドを確定する。
            finalize_due_rounds(self.repository, now)
            # 今回の参加記録に、IDから参加記録を探すを設定する。
            entry = self.repository.find_entry(entry_id)
            # ラウンドの状態に、IDからラウンドを探すを設定する。
            round_state = self.repository.find_round(entry["round_id"])
            # 注文を検証して資金・数量・履歴を更新するを呼び出し元に返し、この処理を終える。
            return execute_trade(entry, round_state, self.config, payload, now)
