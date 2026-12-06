"""ニックネーム登録と、ラウンドに参加する体験データの作成。
routes/pages.pyの参加受付から呼ばれる。同じ参加者の同じ回への二重登録を防ぐ。
"""
# decimalから、ここで使うDecimalを読み込む。
from decimal import Decimal
# uuidから、ここで使うuuid4を読み込む。
from uuid import uuid4

# app.domain.errorsから、ここで使うRuleErrorを読み込む。
from app.domain.errors import RuleError
# app.domain.modelsから、ここで使うEntry・RoundState・Settingsを読み込む。
from app.domain.models import Entry, RoundState, Settings
# app.infrastructure.memoryから、ここで使うMemoryRepositoryを読み込む。
from app.infrastructure.memory import MemoryRepository


# 「join_round」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def join_round(
    # 引数・項目「repository」：参加者・ラウンド・体験の保存と検索を担当する保存層。
    repository: MemoryRepository,
    # 引数・項目「config」：初期資金・制限時間などのアプリ設定。
    config: Settings,
    # 引数・項目「player_id」：参加者を探すためのID。
    player_id: str | None,
    # 引数・項目「nickname」：コロンの後の型に合う値を受け取る。
    nickname: str,
    # 引数・項目「round_state」：参加者に共通するラウンドの状態。
    round_state: RoundState | None,
    # 引数・項目「now」：判定に使うサーバーの現在時刻。
    now: float,
# 受け取る引数の宣言を閉じ、ここから関数本体に入る。矢印の後は返す値の型。
) -> Entry:
    """受付状態とニックネームを確認し、その回の体験を返す。
    同じ参加者の同じ回への登録済み記録があれば再利用する。
    新しい体験の場合だけ初期資金・保有量・履歴を準備して保存する。
    """
    # 条件を確認する：ラウンドの状態が存在しない、または偽である、またはラウンドの状態の「status」が'waiting'と異なる場合に、次の処理へ進む。
    if not round_state or round_state["status"] != "waiting":
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError(
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "現在は参加受付中ではありません。次の受付をお待ちください。",
            # 名前付き引数「status」に、ブラウザーへ返すHTTP状態番号を指定する。
            status=409,
        # 「RuleError」に渡す引数の指定をここで閉じる。
        )
    # 条件を確認する：ラウンドの状態の「accepting」が存在しない、または偽である場合に、次の処理へ進む。
    if not round_state["accepting"]:
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError(
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "現在は参加受付中ではありません。次の受付をお待ちください。",
            # 名前付き引数「status」に、ブラウザーへ返すHTTP状態番号を指定する。
            status=409,
        # 「RuleError」に渡す引数の指定をここで閉じる。
        )

    # 表示するニックネームに、nickname.stripを呼び出した結果を設定する。
    nickname = nickname.strip()
    # has_control_characterに、anyを呼び出した結果を設定する。
    has_control_character = any(ord(char) < 32 or ord(char) == 127 for char in nickname)
    # 条件を確認する：1が要素数を数える以下である、かつ20以下であるが存在しない、または偽である、またはhas_control_character場合に、次の処理へ進む。
    if not 1 <= len(nickname) <= 20 or has_control_character:
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError("ニックネームは1〜20文字で入力してください。")

    # 条件を確認する：IDから参加者を探すが未設定（None）と同一である場合に、次の処理へ進む。
    if repository.find_player(player_id) is None:
        # 参加者のIDに、重複しにくい識別子を作る.hexを設定する。
        player_id = uuid4().hex
        # 参加者の基本情報を保存する。
        repository.save_player({"id": player_id, "nickname": nickname})

    # existing_entryに、repository.find_player_entryを呼び出した結果を設定する。
    existing_entry = repository.find_player_entry(player_id, round_state["id"])
    # 条件を確認する：existing_entryが未設定（None）と同一でない場合に、次の処理へ進む。
    if existing_entry is not None:
        # existing_entryを呼び出し元に返し、この処理を終える。
        return existing_entry

    # 今回の参加記録に、以下の項目を持つ辞書を設定する。
    entry: Entry = {
        # 「id」の項目として、重複しにくい識別子を作る.hexを格納する。
        "id": uuid4().hex,
        # 参加者のIDを結果に含める。
        "player_id": player_id,
        # 表示するニックネームを結果に含める。
        "nickname": nickname,
        # 対象ラウンドのIDとして、ラウンドの状態の「id」を格納する。
        "round_id": round_state["id"],
        # 使える資金として、アプリの設定の「INITIAL_BALANCE」を格納する。
        "balance": config["INITIAL_BALANCE"],
        # 初期資金として、アプリの設定の「INITIAL_BALANCE」を格納する。
        "initial_balance": config["INITIAL_BALANCE"],
        # 銘柄ごとの保有数量として、対象を繰り返し処理し、条件に合う値を取り出した結果を格納する。
        "holdings": {symbol: Decimal(0) for symbol in config["TOKEN_SYMBOLS"]},
        # 成立した取引履歴として、空の一覧を格納する。
        "trades": [],
        # 注文ID別の成立記録として、空の辞書を格納する。
        "orders": {},
        # 確定結果として、未設定（None）を格納する。
        "result": None,
        # 「joined_at」の項目として、判定基準となる現在時刻を格納する。
        "joined_at": now,
    # ここまでを1つの辞書データとしてまとめる。
    }
    # 今回の参加記録を保存する。
    repository.save_entry(entry)
    # 今回の参加記録を呼び出し元に返し、この処理を終える。
    return entry
