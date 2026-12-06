"""業務ルールに違反した操作を知らせる共通例外。
サービスが発生させ、app/__init__.pyが画面用またはAPI用のエラー応答に変換する。
"""


# 関連するデータや操作をまとめるクラスの定義を開始する。
class RuleError(Exception):
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """利用者へ知らせるルール違反を、文章・状態番号・識別コードで保持する。"""
    # 「__init__」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def __init__(
        # 引数「self」：現在操作しているインスタンス自身。
        self,
        # 引数・項目「message」：コロンの後の型に合う値を受け取る。
        message: str,
        # 引数・項目「status」：ブラウザーへ返すHTTP状態番号。
        status: int = 400,
        # 引数・項目「code」：画面側が失敗の種類を判別する識別子。
        code: str = "invalid_request",
    # 受け取る引数の宣言を閉じ、ここから関数本体に入る。矢印の後は返す値の型。
    ) -> None:
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """messageは表示文、statusはHTTP状態番号、codeは画面側の分岐用識別子。"""
        # super().__init__を呼び出した結果。
        super().__init__(message)
        # self.statusに、statusを設定する。
        self.status = status
        # self.codeに、codeを設定する。
        self.code = code
