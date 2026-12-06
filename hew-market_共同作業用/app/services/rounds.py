"""ラウンドの作成、開始、制限時間後の確定を担当する。
運営画面と、アプリ全体の定期終了処理から呼ばれる。
同じラウンドの参加者に、同じ価格経路と開始時刻を適用する。
"""
# uuidから、ここで使うuuid4を読み込む。
from uuid import uuid4

# app.domain.errorsから、ここで使うRuleErrorを読み込む。
from app.domain.errors import RuleError
# app.domain.modelsから、ここで使うRoundState・Settingsを読み込む。
from app.domain.models import RoundState, Settings
# app.infrastructure.memoryから、ここで使うMemoryRepositoryを読み込む。
from app.infrastructure.memory import MemoryRepository
# app.services.pricingから、ここで使うcreate_price_seriesを読み込む。
from app.services.pricing import create_price_series
# app.services.resultsから、ここで使うfinalize_entryを読み込む。
from app.services.results import finalize_entry


# 「get_current_round」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def get_current_round(repository: MemoryRepository) -> RoundState | None:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """保存層から現在の運営対象ラウンドを取得する。"""
    # 運営対象のラウンドを取得した結果を呼び出し元に返し、この処理を終える。
    return repository.get_current_round()


# 「create_round」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def create_round(
    # 引数・項目「repository」：参加者・ラウンド・体験の保存と検索を担当する保存層。
    repository: MemoryRepository,
    # 引数・項目「config」：初期資金・制限時間などのアプリ設定。
    config: Settings,
    # 引数・項目「now」：判定に使うサーバーの現在時刻。
    now: float,
# 受け取る引数の宣言を閉じ、ここから関数本体に入る。矢印の後は返す値の型。
) -> RoundState:
    """前の回が終了していることを確認し、価格経路を抽選して新ラウンドを保存する。
    価格はこの時点で固定され、その後の画面更新では引き直さない。
    """
    # 現在運営中のラウンドに、運営対象のラウンドを取得した結果を設定する。
    current = repository.get_current_round()
    # 条件を確認する：現在運営中のラウンド、かつ現在運営中のラウンドの「status」が'finished'と異なる場合に、次の処理へ進む。
    if current and current["status"] != "finished":
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError("現在のラウンドを終了してから作成してください。", status=409)

    # 銘柄ごとの価格・価格データの出典情報に、再生する価格経路と出典を作成した値を設定する。
    prices, source = create_price_series(config)
    # ラウンドの状態に、以下の項目を持つ辞書を設定する。
    round_state: RoundState = {
        # 「id」の項目として、重複しにくい識別子を作る.hexを格納する。
        "id": uuid4().hex,
        # 「number」の項目として、要素数を数えるに1を加えた値を格納する。
        "number": len(repository.all_rounds()) + 1,
        # 「status」の項目として、'waiting'を格納する。
        "status": "waiting",
        # ラウンドの開始時刻として、未設定（None）を格納する。
        "started_at": None,
        # ラウンドの終了時刻として、未設定（None）を格納する。
        "ends_at": None,
        # 「created_at」の項目として、判定基準となる現在時刻を格納する。
        "created_at": now,
        # 「accepting」の項目として、真（True）を格納する。
        "accepting": True,
        # 銘柄ごとの価格を結果に含める。
        "prices": prices,
        # 価格データの出典情報を結果に含める。
        "source": source,
    # ここまでを1つの辞書データとしてまとめる。
    }
    # ラウンドと現在ラウンドIDを保存する。
    repository.save_round(round_state)
    # ラウンドの状態を呼び出し元に返し、この処理を終える。
    return round_state


# 「start_round」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def start_round(
    # 引数・項目「repository」：参加者・ラウンド・体験の保存と検索を担当する保存層。
    repository: MemoryRepository,
    # 引数・項目「config」：初期資金・制限時間などのアプリ設定。
    config: Settings,
    # 引数・項目「now」：判定に使うサーバーの現在時刻。
    now: float,
# 受け取る引数の宣言を閉じ、ここから関数本体に入る。矢印の後は返す値の型。
) -> RoundState:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """待機中で参加者がいることを確認し、開始時刻と終了時刻を保存する。"""
    # ラウンドの状態に、運営対象のラウンドを取得した結果を設定する。
    round_state = repository.get_current_round()
    # 条件を確認する：ラウンドの状態が存在しない、または偽である、またはラウンドの状態の「status」が'waiting'と異なる場合に、次の処理へ進む。
    if not round_state or round_state["status"] != "waiting":
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError("受付中のラウンドがありません。", status=409)
    # 条件を確認する：同じラウンドの参加記録だけを取得した結果が存在しない、または偽である場合に、次の処理へ進む。
    if not repository.entries_for_round(round_state["id"]):
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError("参加者が登録するまで開始できません。", status=409)

    # ラウンドの状態の「status」に、'active'を設定する。
    round_state["status"] = "active"
    # ラウンドの状態の「accepting」に、偽（False）を設定する。
    round_state["accepting"] = False
    # ラウンドの状態の「started_at」に、判定基準となる現在時刻を設定する。
    round_state["started_at"] = now
    # ラウンドの状態の「ends_at」に、判定基準となる現在時刻にアプリの設定の「ROUND_DURATION_SECONDS」を加えた値を設定する。
    round_state["ends_at"] = now + config["ROUND_DURATION_SECONDS"]
    # ラウンドの状態を呼び出し元に返し、この処理を終える。
    return round_state


# 「finalize_due_rounds」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def finalize_due_rounds(repository: MemoryRepository, now: float) -> None:
    # リクエスト経由と定期処理の両方から呼ぶため、呼出元で同じロックを保持する。
    """終了時刻を過ぎた進行中ラウンドについて、全参加者の結果を確定する。
    確定済みラウンドは対象外なので、繰り返し呼んでも二重確定しない。
    """
    # 保存された全ラウンドを取得するからラウンドの状態を1件ずつ取り出して処理する。
    for round_state in repository.all_rounds():
        # 条件を確認する：ラウンドの状態の「status」が'active'と異なる場合に、次の処理へ進む。
        if round_state["status"] != "active":
            # この項目を対象外として、次の項目の確認へ進む。
            continue
        # 条件を確認する：判定基準となる現在時刻がラウンドの状態の「ends_at」より小さい場合に、次の処理へ進む。
        if now < round_state["ends_at"]:
            # この項目を対象外として、次の項目の確認へ進む。
            continue

        # 同じラウンドの参加記録だけを取得するから今回の参加記録を1件ずつ取り出して処理する。
        for entry in repository.entries_for_round(round_state["id"]):
            # 参加者1人分の結果を確定する。
            finalize_entry(entry, round_state, now)
        # ラウンドの状態の「status」に、'finished'を設定する。
        round_state["status"] = "finished"
