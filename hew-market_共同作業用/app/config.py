"""体験全体で使う初期値。app/__init__.pyが起動時に読み込む。
環境固有の値はHEW_で始まる環境変数から上書きできる。
金額は浮動小数点ではなくDecimalで保持し、計算時の誤差を抑える。
"""
# decimalから、ここで使うDecimalを読み込む。
from decimal import Decimal
# pathlibから、ここで使うPathを読み込む。
from pathlib import Path


# 関連するデータや操作をまとめるクラスの定義を開始する。
class Config:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """アプリ共通の既定値。読み込み後、HEW_付き環境変数で必要な値を上書きする。"""
    # 画面や資料に表示する現在の版番号。
    APP_VERSION = "0.5.0"
    # 1回の体験で成立させる取引の上限。
    MAX_TRADES_PER_ENTRY = 120
    # セッションCookieの署名に使う秘密鍵。HEW_SECRET_KEYで設定する。
    SECRET_KEY = None
    # 運営ログイン用。HEW_ADMIN_PASSWORDが未設定ならログインを許可しない。
    ADMIN_PASSWORD = ""
    # JavaScriptからセッションCookieを直接読めないようにする。
    SESSION_COOKIE_HTTPONLY = True
    # 別サイトを経由するCookie送信を制限する。POST送信のトークン確認も併用する。
    SESSION_COOKIE_SAMESITE = "Lax"
    # HTTPS時だけCookieを送る設定。ローカルHTTPではFalse、本番HTTPSではTrueにする。
    SESSION_COOKIE_SECURE = False
    # 受付する送信サイズの上限。現在は16KB。
    MAX_CONTENT_LENGTH = 16 * 1024
    # 1ラウンドの体験時間（秒）。
    ROUND_DURATION_SECONDS = 180
    # 次の価格へ切り替える間隔（秒）。12回の更新で体験が終わる。
    PRICE_UPDATE_INTERVAL_SECONDS = 15
    # 体験を新規作成したときの資金。
    INITIAL_BALANCE = Decimal("1000")
    # 過去価格を換算するときの、全コイン共通の開始価格。
    INITIAL_TOKEN_PRICE = Decimal("10")
    # 画面とサーバーで許可する固定取引額。
    TRADE_AMOUNTS = (100, 300, 500)
    # 展示で取引できるコイン名。
    TOKEN_SYMBOLS = ("GAME", "CG", "WEB")
    # 取込スクリプトが保存した価格JSONの場所。実行時の現在フォルダーに依存しない。
    PRICE_DATA_PATH = str(Path(__file__).resolve().parent.parent / "data/processed/btc_prices.json")
