"""売買区分と注文データの定義。売買サービスが外部入力を受け取る際に利用する。
文字列・金額・注文ID・価格の段階を検証し、変更できない注文オブジェクトにまとめる。
"""
# dataclassesから、ここで使うdataclassを読み込む。
from dataclasses import dataclass
# enumから、ここで使うEnumを読み込む。
from enum import Enum
# typingから、ここで使うAnyを読み込む。
from typing import Any
# uuidから、ここで使うUUIDを読み込む。
from uuid import UUID

# app.domain.errorsから、ここで使うRuleErrorを読み込む。
from app.domain.errors import RuleError


# 関連するデータや操作をまとめるクラスの定義を開始する。
class OrderSide(str, Enum):
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """購入と売却を表す列挙型。通信で使うbuy・sellと対応する。"""
    # 購入を表す値に、'buy'を設定する。
    BUY = "buy"
    # 売却を表す値に、'sell'を設定する。
    SELL = "sell"


# 項目から初期化処理などを自動生成する。frozen=Trueで作成後の項目変更を禁止する。
@dataclass(frozen=True)
# 関連するデータや操作をまとめるクラスの定義を開始する。
class TradeRequest:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """検証済みの注文。作成後は項目を変更できない。"""
    # 再送を識別する注文IDの型を定義する。
    request_id: str
    # 対象コインの名前の型を定義する。
    symbol: str
    # 購入または売却の区分の型を定義する。
    side: OrderSide
    # 指定した取引額の型を定義する。
    amount: int
    # 現在公開されている価格の段階の型を定義する。
    step: int

    # インスタンスを作る前にクラスから呼び出せる検証・生成用メソッドにする。
    @classmethod
    # 「parse」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def parse(
        # 引数「cls」：このクラス自身。検証後のインスタンス作成に使う。
        cls,
        # 引数・項目「payload」：ブラウザーから受け取った注文データ。
        payload: dict[str, Any],
        # 引数・項目「symbols」：許可する銘柄の一覧。
        symbols: tuple[str, ...],
        # 引数・項目「amounts」：許可する固定取引額の一覧。
        amounts: tuple[int, ...],
    # 受け取る引数の宣言を閉じ、ここから関数本体に入る。矢印の後は返す値の型。
    ) -> "TradeRequest":
        """ブラウザから届いた辞書を検証し、TradeRequestを返す。
        注文ID、銘柄、売買区分、固定金額、価格の段階を順番に確認する。
        boolはPythonでは整数の一種なので、金額と段階では明示的に除外する。
        """
        # 失敗する可能性がある処理を実行し、下のexceptで対象のエラーを扱う。
        try:
            # 再送を識別する注文IDに、strを呼び出した結果を設定する。
            request_id = str(UUID(payload.get("request_id", "")))
        # 指定した種類のエラーが発生した場合に、次の処理を行う。
        except (ValueError, TypeError, AttributeError):
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise RuleError("注文IDが不正です。画面を更新してください。", code="invalid_order_id") from None
        # 条件を確認する：payload.getを呼び出した結果がsymbolsに含まれない場合に、次の処理へ進む。
        if payload.get("symbol") not in symbols:
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise RuleError("銘柄を選び直してください。", code="invalid_symbol")
        # 失敗する可能性がある処理を実行し、下のexceptで対象のエラーを扱う。
        try:
            # 購入または売却の区分に、OrderSideを呼び出した結果を設定する。
            side = OrderSide(payload.get("side"))
        # 指定した種類のエラーが発生した場合に、次の処理を行う。
        except (ValueError, TypeError):
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise RuleError("購入か売却を選択してください。", code="invalid_side") from None
        # 指定した取引額に、payload.getを呼び出した結果を設定する。
        amount = payload.get("amount")
        # 条件を確認する：typeを呼び出した結果がintと同一でない、または指定した取引額がamountsに含まれない場合に、次の処理へ進む。
        if type(amount) is not int or amount not in amounts:
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise RuleError("取引額は100・300・500から選択してください。", code="invalid_amount")
        # 現在公開されている価格の段階に、payload.getを呼び出した結果を設定する。
        step = payload.get("step")
        # 条件を確認する：typeを呼び出した結果がintと同一でない、または0が現在公開されている価格の段階以下である、かつ12以下であるが存在しない、または偽である場合に、次の処理へ進む。
        if type(step) is not int or not 0 <= step <= 12:
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise RuleError("価格を取得し直してください。", code="invalid_quote")
        # clsを呼び出した結果を呼び出し元に返し、この処理を終える。
        return cls(request_id, payload["symbol"], side, amount, step)
