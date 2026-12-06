"""確定結果を個人順位とコイン別の統計へまとめる。
routes/pages.pyから呼ばれ、ランキング画面へ表示する一覧を返す。
実データとサンプル価格の体験を、指定された種別ごとに分けて集計する。
"""
# decimalから、ここで使うDecimalを読み込む。
from decimal import Decimal
# typingから、ここで使うAnyを読み込む。
from typing import Any

# app.infrastructure.memoryから、ここで使うMemoryRepositoryを読み込む。
from app.infrastructure.memory import MemoryRepository


# 「get_rankings」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def get_rankings(repository: MemoryRepository, round_id: str) -> list[dict[str, Any]]:
    """同じラウンドの確定結果を総資産の多い順に並べる。
    同額は同順位にし、次の順位は人数分だけ進める（1位・1位・3位）。
    """
    # 参加記録の一覧に、対象を繰り返し処理し、条件に合う値を取り出した結果を設定する。
    entries = [
        # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
        entry
        # 複数行で続く抽出条件。対象を順番に取り出し、指定条件に一致する値を使う。
        for entry in repository.entries_for_round(round_id)
        # 複数行で続く抽出条件。対象を順番に取り出し、指定条件に一致する値を使う。
        if entry["result"] is not None
    # 受け取る引数の宣言を閉じ、ここから関数本体に入る。矢印の後は返す値の型。
    ]
    # 参加記録の一覧を指定した基準の順に並べ直す。
    entries.sort(
        # 名前付き引数「key」に、この呼び出しで使う設定値や表示データを指定する。
        key=lambda entry: (-entry["result"]["total"], entry["joined_at"], entry["id"])
    # 「entries.sort」に渡す引数の指定をここで閉じる。
    )
    # 出力用の行一覧に、空の一覧を設定する。
    rows = []
    # 前の参加者の総資産に、未設定（None）を設定する。
    previous_total = None
    # 同額を考慮した順位に、0を設定する。
    rank = 0
    # enumerateを呼び出した結果からindex・今回の参加記録を1件ずつ取り出して処理する。
    for index, entry in enumerate(entries, 1):
        # 使える資金と評価額の合計に、今回の参加記録の「result」の「total」を設定する。
        total = entry["result"]["total"]
        # 同じ総資産なら前の順位を使う。金額が変わったときだけ現在の並び順を順位にする。
        if total != previous_total:
            # 同額を考慮した順位に、indexを設定する。
            rank = index
        # 出力用の行一覧へ以下の項目を持つ辞書を1件追加する。
        rows.append({
            # 同額を考慮した順位を結果に含める。
            "rank": rank,
            # 表示するニックネームとして、今回の参加記録の「nickname」を格納する。
            "nickname": entry["nickname"],
            # 使える資金と評価額の合計を結果に含める。
            "total": total,
            # 今回の参加IDとして、今回の参加記録の「id」を格納する。
            "entry_id": entry["id"],
        # ここまでを1つの辞書データとしてまとめる。
        })
        # 前の参加者の総資産に、使える資金と評価額の合計を設定する。
        previous_total = total
    # 出力用の行一覧を呼び出し元に返し、この処理を終える。
    return rows


# 「get_coin_rankings」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def get_coin_rankings(
    # 引数・項目「repository」：参加者・ラウンド・体験の保存と検索を担当する保存層。
    repository: MemoryRepository,
    # 引数・項目「symbols」：許可する銘柄の一覧。
    symbols: tuple[str, ...],
    # 引数・項目「source_kind」：コロンの後の型に合う値を受け取る。
    source_kind: str | None = None,
# ここまでを1つの一覧・組としてまとめる。
) -> list[dict[str, Any]]:
    """指定したデータ種別の確定結果から、各コインの勝敗・購入体験数を集計する。
    勝率の分母はそのコインを取引した体験数で、未取引を含めず引き分けを含める。
    """
    # 集計対象の確定結果一覧に、空の一覧を設定する。
    results = []
    # 保存された全参加記録を取得するから今回の参加記録を1件ずつ取り出して処理する。
    for entry in repository.all_entries():
        # 条件を確認する：今回の参加記録の「result」が未設定（None）と同一である場合に、次の処理へ進む。
        if entry["result"] is None:
            # この項目を対象外として、次の項目の確認へ進む。
            continue
        # ラウンドの状態に、IDからラウンドを探すを設定する。
        round_state = repository.find_round(entry["round_id"])
        # 条件を確認する：source_kindが未設定（None）と同一でない、かつラウンドの状態の「source」の「kind」がsource_kindと異なる場合に、次の処理へ進む。
        if source_kind is not None and round_state["source"]["kind"] != source_kind:
            # この項目を対象外として、次の項目の確認へ進む。
            continue
        # 集計対象の確定結果一覧へ今回の参加記録の「result」を1件追加する。
        results.append(entry["result"])

    # 出力用の行一覧に、空の一覧を設定する。
    rows = []
    # symbolsから対象コインの名前を1件ずつ取り出して処理する。
    for symbol in symbols:
        # コイン別の集計結果に、対象を繰り返し処理し、条件に合う値を取り出した結果を設定する。
        coins = [result["coins"][symbol] for result in results]
        # そのコインを取引した体験に、対象を繰り返し処理し、条件に合う値を取り出した結果を設定する。
        traded = [coin for coin in coins if coin["traded"]]
        # 利益が出た体験数に、対象の数値を合計するを設定する。
        wins = sum(coin["outcome"] == "win" for coin in traded)
        # 出力用の行一覧へ以下の項目を持つ辞書を1件追加する。
        rows.append({
            # 対象コインの名前を結果に含める。
            "symbol": symbol,
            # 取り込んだデータ件数として、要素数を数えた結果を格納する。
            "count": len(traded),
            # 利益が出た体験数を結果に含める。
            "wins": wins,
            # 「losses」の項目として、対象の数値を合計するを格納する。
            "losses": sum(coin["outcome"] == "loss" for coin in traded),
            # 「draws」の項目として、対象の数値を合計するを格納する。
            "draws": sum(coin["outcome"] == "draw" for coin in traded),
            # 「purchases」の項目として、対象の数値を合計するを格納する。
            "purchases": sum(coin["purchased"] for coin in coins),
            # 「rate」の項目として、そのコインを取引した体験場合は誤差を抑えた小数として扱うと100を掛けた値を要素数を数えるで割った値、それ以外は未設定（None）を格納する。
            "rate": Decimal(wins) * 100 / len(traded) if traded else None,
        # ここまでを1つの辞書データとしてまとめる。
        })
    # 指定した基準で並べ替えた一覧を作成した値を呼び出し元に返し、この処理を終える。
    return sorted(
        # 「sorted」へ渡す引数またはその計算式の続き。
        rows,
        # 名前付き引数「key」に、この呼び出しで使う設定値や表示データを指定する。
        key=lambda row: (
            # 「sorted」へ渡す引数またはその計算式の続き。
            row["rate"] is None,
            # 「sorted」へ渡す引数またはその計算式の続き。
            -(row["rate"] or 0),
            # 「sorted」へ渡す引数またはその計算式の続き。
            -row["count"],
            # 「sorted」へ渡す引数またはその計算式の続き。
            row["symbol"],
        # ここまでを1つの一覧・組としてまとめる。
        ),
    # 「sorted」に渡す引数の指定をここで閉じる。
    )
