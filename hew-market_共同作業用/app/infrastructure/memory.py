"""データベース接続前の、一時的な保存と検索の担当。
各サービスはこの保存層を通して参加者・ラウンド・体験を参照する。
データはメモリだけに存在し、サーバー再起動で消える。複数プロセスでは共有されない。
"""
# threadingから、ここで使うRLockを読み込む。
from threading import RLock

# app.domain.modelsから、ここで使うEntry・Player・RoundStateを読み込む。
from app.domain.models import Entry, Player, RoundState


# 関連するデータや操作をまとめるクラスの定義を開始する。
class MemoryRepository:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """参加者・体験・ラウンドの辞書と、同時更新を防ぐロックをまとめる。"""
    # 「__init__」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def __init__(self) -> None:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """保存領域を空の状態で作る。RLockは同じ処理から重ねて取得できる。"""
        # self.lockに、同じスレッドから再取得できる排他ロックを作成した値を設定する。
        self.lock = RLock()
        # self.roundsに、空の辞書を設定する。
        self.rounds: dict[str, RoundState] = {}
        # self.playersに、空の辞書を設定する。
        self.players: dict[str, Player] = {}
        # self.entriesに、空の辞書を設定する。
        self.entries: dict[str, Entry] = {}
        # self.current_round_idに、未設定（None）を設定する。
        self.current_round_id: str | None = None
        # self.login_attemptsに、空の辞書を設定する。
        self.login_attempts: dict[str, list[float]] = {}

    # 「find_player」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def find_player(self, player_id: str | None) -> Player | None:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """参加者IDから参加者を検索し、見つからなければNoneを返す。"""
        # self.players.getを呼び出した結果を呼び出し元に返し、この処理を終える。
        return self.players.get(player_id)

    # 「save_player」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def save_player(self, player: Player) -> None:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """参加者IDをキーに保存する。同じIDの場合はその記録を更新する。"""
        # self.playersの「player['id']」に、参加者の基本情報を設定する。
        self.players[player["id"]] = player

    # 「find_entry」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def find_entry(self, entry_id: str | None) -> Entry | None:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """体験IDから、残高・保有量・履歴を持つ体験を検索する。"""
        # self.entries.getを呼び出した結果を呼び出し元に返し、この処理を終える。
        return self.entries.get(entry_id)

    # 「save_entry」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def save_entry(self, entry: Entry) -> None:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """新しく作成した体験を体験IDで保存する。"""
        # self.entriesの「entry['id']」に、今回の参加記録を設定する。
        self.entries[entry["id"]] = entry

    # 「find_player_entry」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def find_player_entry(self, player_id: str, round_id: str) -> Entry | None:
        """参加者IDとラウンドIDの両方が一致する体験を探す。
        再送された参加登録で初期資金を二重付与しないために使う。
        """
        # 同じラウンドの参加記録だけを取得するから今回の参加記録を1件ずつ取り出して処理する。
        for entry in self.entries_for_round(round_id):
            # 条件を確認する：今回の参加記録の「player_id」が参加者のIDと等しい場合に、次の処理へ進む。
            if entry["player_id"] == player_id:
                # 今回の参加記録を呼び出し元に返し、この処理を終える。
                return entry
        # 未設定（None）を呼び出し元に返し、この処理を終える。
        return None

    # 「all_entries」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def all_entries(self) -> list[Entry]:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """現在保存されている全体験を一覧として返す。"""
        # 一覧へ変換した結果を呼び出し元に返し、この処理を終える。
        return list(self.entries.values())

    # 「entries_for_round」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def entries_for_round(self, round_id: str) -> list[Entry]:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """指定したラウンドに参加している体験だけを返す。"""
        # 対象を繰り返し処理し、条件に合う値を取り出した結果を呼び出し元に返し、この処理を終える。
        return [
            # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
            entry
            # 複数行で続く抽出条件。対象を順番に取り出し、指定条件に一致する値を使う。
            for entry in self.entries.values()
            # 複数行で続く抽出条件。対象を順番に取り出し、指定条件に一致する値を使う。
            if entry["round_id"] == round_id
        # 受け取る引数の宣言を閉じ、ここから関数本体に入る。矢印の後は返す値の型。
        ]

    # 「find_round」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def find_round(self, round_id: str | None) -> RoundState | None:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """ラウンドIDから価格経路・開始時刻・状態を検索する。"""
        # self.rounds.getを呼び出した結果を呼び出し元に返し、この処理を終える。
        return self.rounds.get(round_id)

    # 「save_round」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def save_round(self, round_state: RoundState) -> None:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """ラウンドを保存し、運営対象の現在ラウンドとして記録する。"""
        # self.roundsの「round_state['id']」に、ラウンドの状態を設定する。
        self.rounds[round_state["id"]] = round_state
        # self.current_round_idに、ラウンドの状態の「id」を設定する。
        self.current_round_id = round_state["id"]

    # 「all_rounds」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def all_rounds(self) -> list[RoundState]:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """これまで作成したラウンドを一覧として返す。"""
        # 一覧へ変換した結果を呼び出し元に返し、この処理を終える。
        return list(self.rounds.values())

    # 「get_current_round」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def get_current_round(self) -> RoundState | None:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """現在ラウンドのIDを使って対象を返す。未作成ならNone。"""
        # IDからラウンドを探すを呼び出し元に返し、この処理を終える。
        return self.find_round(self.current_round_id)
