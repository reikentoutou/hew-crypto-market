"""各ファイルで共有する保存データの型定義。画面や保存処理そのものは行わない。
TypedDictは辞書の項目名と型を開発者に示すもので、実行時の入力検証は別途必要。
参加者、体験、ラウンド、注文、結果の違いをここで整理する。
"""
# __future__から、ここで使うannotationsを読み込む。
from __future__ import annotations

# decimalから、ここで使うDecimalを読み込む。
from decimal import Decimal
# typingから、ここで使うAny・Mapping・TypedDictを読み込む。
from typing import Any, Mapping, TypedDict

# Settingsに、Mappingの「(str, Any)」を設定する。
Settings = Mapping[str, Any]


# 関連するデータや操作をまとめるクラスの定義を開始する。
class Player(TypedDict):
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """参加者の基本情報。"""
    # 参加者を識別するID。ニックネームとは別に管理する。
    id: str
    # 表示名。本人確認用の情報としては使わない。
    nickname: str


# 関連するデータや操作をまとめるクラスの定義を開始する。
class Trade(TypedDict):
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """成立した1件の取引。"""
    # 注文ごとのID。同じ送信を再試行しても二重成立させないために使う。
    request_id: str
    # 取引したコイン名。
    symbol: str
    # 購入buyまたは売却sell。
    side: str
    # 受け渡すHEWCoinの固定金額。
    amount: Decimal
    # 端数調整後に実際に増減したトークン数量。
    quantity: Decimal
    # 成立時にサーバーが採用した価格。
    price: Decimal
    # 価格経路の何番目で成立したか（0〜11）。
    step: int
    # 成立したサーバー時刻。
    executed_at: float


# 関連するデータや操作をまとめるクラスの定義を開始する。
class Quote(TypedDict):
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """確定前に表示する1件の見積り。"""
    # この見積りに対応する注文ID。
    request_id: str
    # 選択中のコイン。
    symbol: str
    # 購入または売却の区分。
    side: str
    # 選択した取引額。
    amount: Decimal
    # サーバー計算による成立予定数量。
    quantity: Decimal
    # 見積り時点の価格。
    price: Decimal
    # 価格が変わっていないか確定時に比較する段階。
    step: int
    # この内容で成立した場合の残高。
    balance_after: Decimal
    # 次の価格更新またはラウンド終了の早い方の時刻。
    expires_at: float


# 関連するデータや操作をまとめるクラスの定義を開始する。
class CoinResult(TypedDict):
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """1体験・1コイン分の確定結果。"""
    # このコインを一度でも売買したか。勝率の分母への採用判断に使う。
    traded: bool
    # このコインを購入したか。人気の購入体験数に使う。
    purchased: bool
    # 購入に使ったHEWCoinの合計。
    bought: Decimal
    # 売却で受け取ったHEWCoinの合計。
    sold: Decimal
    # 終了時に残っていたコインの評価額。
    value: Decimal
    # 売却額＋残存評価額−購入額。
    profit: Decimal
    # 損益に応じたwin・loss・drawの区分。
    outcome: str


# 関連するデータや操作をまとめるクラスの定義を開始する。
class Result(TypedDict):
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """1回の体験全体の確定結果。"""
    # 終了時の残高と全コイン評価額の合計。
    total: Decimal
    # 終了時に手元に残ったHEWCoin。
    balance: Decimal
    # 全コインの終了時評価額の合計。
    token_value: Decimal
    # 最終総資産と初期資金の差。
    profit: Decimal
    # コイン名ごとの損益と勝敗。
    coins: dict[str, CoinResult]
    # 結果を確定したサーバー時刻。
    finalized_at: float


# 関連するデータや操作をまとめるクラスの定義を開始する。
class Entry(TypedDict):
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """参加者とラウンドを結ぶ、今回の体験の状態。"""
    # 今回の体験ID。同じ人の再挑戦は別の体験として作る。
    id: str
    # この体験を行う参加者のID。
    player_id: str
    # 今回の体験に表示するニックネーム。
    nickname: str
    # 参加しているラウンドのID。
    round_id: str
    # 現在使えるHEWCoin。
    balance: Decimal
    # 最終損益を計算する基準の初期資金。
    initial_balance: Decimal
    # 各コインの現在保有量。
    holdings: dict[str, Decimal]
    # 成立した取引を古い順に記録する一覧。
    trades: list[Trade]
    # 注文IDから成立済み取引を調べる辞書。
    orders: dict[str, Trade]
    # 終了前はNone、終了後は固定した結果を保持。
    result: Result | None
    # この回の受付に参加した時刻。
    joined_at: float


# 関連するデータや操作をまとめるクラスの定義を開始する。
class RoundState(TypedDict):
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """全参加者に共通する1ラウンドの状態。"""
    # ラウンドの識別ID。
    id: str
    # 画面に表示する第何回かの番号。
    number: int
    # waitingは開始前、activeは取引中、finishedは確定済み。
    status: str
    # 開始前はNone。一斉開始時にサーバー時刻を保存。
    started_at: float | None
    # 売買を受け付ける終了時刻。
    ends_at: float | None
    # ラウンド作成時刻。
    created_at: float
    # 開始前の新規参加受付を許可するか。
    accepting: bool
    # 各コインの開始価格を含む13点の価格経路。参加者へ全点を先送りしない。
    prices: dict[str, list[Decimal]]
    # 元データ種別、ファイル、選んだ期間などの記録。
    source: dict[str, Any]
