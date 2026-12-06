"""Flask全体の初期化。run.pyからcreate_appが呼ばれる。
設定、メモリ保存、売買サービス、画面とAPIのURLを登録する。
全リクエスト共通の確認と、画面を閉じても進む終了処理もここで設定する。
"""
# 標準機能・外部ライブラリのsecretsを読み込む。
import secrets
# 標準機能・外部ライブラリのthreadingを読み込む。
import threading
# 標準機能・外部ライブラリのtimeを読み込む。
import time
# hmacから、ここで使うcompare_digestを読み込む。
from hmac import compare_digest

# flaskから、ここで使うFlask・jsonify・render_template・request・sessionを読み込む。
from flask import Flask, jsonify, render_template, request, session

# app.configから、ここで使うConfigを読み込む。
from app.config import Config
# app.domain.errorsから、ここで使うRuleErrorを読み込む。
from app.domain.errors import RuleError
# app.services.roundsから、ここで使うfinalize_due_roundsを読み込む。
from app.services.rounds import finalize_due_rounds
# app.infrastructure.memoryから、ここで使うMemoryRepositoryを読み込む。
from app.infrastructure.memory import MemoryRepository
# app.services.tradingから、ここで使うTradingServiceを読み込む。
from app.services.trading import TradingService


# 「create_app」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def create_app(test_config: dict | None = None) -> Flask:
    """設定と各機能を組み立て、起動可能なFlaskアプリを返す。
    引数のtest_configが指定された場合は、検証用の設定で上書きする。
    """
    # Flaskアプリ本体に、Flaskを呼び出した結果を設定する。
    app = Flask(__name__)
    # app.config.from_objectを呼び出した結果。
    app.config.from_object(Config)
    # HEW_SECRET_KEYなど、環境変数のHEW_を外した名前を設定値として読み込む。
    app.config.from_prefixed_env(prefix="HEW")
    # 条件を確認する：test_config場合に、次の処理へ進む。
    if test_config:
        # app.config.updateを呼び出した結果。
        app.config.update(test_config)
    # 秘密鍵が未指定の場合は、この起動中だけ使う鍵を生成する。再起動後の継続には固定設定が必要。
    if not app.config["SECRET_KEY"]:
        # Flaskアプリ本体.configの「SECRET_KEY」に、secrets.token_hexを呼び出した結果を設定する。
        app.config["SECRET_KEY"] = secrets.token_hex(32)
    # 条件を確認する：Flaskアプリ本体.configの「ROUND_DURATION_SECONDS」が12とFlaskアプリ本体.configの「PRICE_UPDATE_INTERVAL_SECONDS」を掛けた値と異なる場合に、次の処理へ進む。
    if app.config["ROUND_DURATION_SECONDS"] != 12 * app.config["PRICE_UPDATE_INTERVAL_SECONDS"]:
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise ValueError("体験時間は価格更新間隔の12倍に設定してください。")
    # 保存層と売買サービスをアプリ単位で1つ作り、各URLの処理から共有する。
    app.extensions["repository"] = MemoryRepository()
    # Flaskアプリ本体.extensionsの「trading」に、TradingServiceを呼び出した結果を設定する。
    app.extensions["trading"] = TradingService(app.extensions["repository"], app.config)

    # app.routes.pagesから、ここで使うpages_bpを読み込む。
    from app.routes.pages import pages_bp
    # app.routes.apiから、ここで使うapi_bpを読み込む。
    from app.routes.api import api_bp
    # app.routes.adminから、ここで使うadmin_bpを読み込む。
    from app.routes.admin import admin_bp
    # app.register_blueprintを呼び出した結果。
    app.register_blueprint(pages_bp)
    # app.register_blueprintを呼び出した結果。
    app.register_blueprint(api_bp)
    # app.register_blueprintを呼び出した結果。
    app.register_blueprint(admin_bp)

    # このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
    @app.before_request
    # 「check_request」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def check_request():
        """すべてのアクセスの前に、送信元確認用のトークンと終了時刻を確認する。
        POSTではトークンが一致しない操作を拒否し、時間切れのラウンドを確定する。
        """
        # 条件を確認する：'csrf_token'がsessionに含まれない場合に、次の処理へ進む。
        if "csrf_token" not in session:
            # sessionの「csrf_token」に、secrets.token_urlsafeを呼び出した結果を設定する。
            session["csrf_token"] = secrets.token_urlsafe(32)
        # データを変更する送信では、画面に渡したトークンと一致するか確認する。
        if request.method == "POST":
            # suppliedに、request.headers.getを呼び出した結果、またはrequest.form.getを呼び出した結果を設定する。
            supplied = request.headers.get("X-CSRF-Token") or request.form.get("csrf_token", "")
            # 条件を確認する：パスワードやトークンを照合するが存在しない、または偽である場合に、次の処理へ進む。
            if not compare_digest(session["csrf_token"].encode(), supplied.encode()):
                # 条件を満たさないため、エラーを通知してこの操作を中断する。
                raise RuleError("画面の有効期限が切れました。再読み込みしてください。", 400)
        # メモリ上の保存領域に、Flaskアプリ本体.extensionsの「repository」を設定する。
        repository = app.extensions["repository"]
        # app.services.sessionsから、ここで使うget_server_timeを読み込む。
        from app.services.sessions import get_server_time
        # 共有データの読み書きが重ならないよう、この範囲をロックする。
        with repository.lock:
            # 終了時刻を過ぎたラウンドを確定する。
            finalize_due_rounds(repository, get_server_time())

    # このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
    @app.after_request
    # 「response_headers」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def response_headers(response):
        """画面とAPIの応答に、キャッシュ抑止と安全な読み込み範囲を指定する。
        結果の古い表示や、外部サイトによる画面埋め込みを抑える。
        """
        # ブラウザーへ返す応答.headersの「Cache-Control」に、'no-store'を設定する。
        response.headers["Cache-Control"] = "no-store"
        # ブラウザーへ返す応答.headersの「X-Content-Type-Options」に、'nosniff'を設定する。
        response.headers["X-Content-Type-Options"] = "nosniff"
        # ブラウザーへ返す応答.headersの「X-Frame-Options」に、'DENY'を設定する。
        response.headers["X-Frame-Options"] = "DENY"
        # ブラウザーへ返す応答.headersの「Content-Security-Policy」に、"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'self'"を設定する。
        response.headers["Content-Security-Policy"] = (
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "default-src 'self'; script-src 'self'; style-src 'self'; "
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "img-src 'self' data:; connect-src 'self'; "
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "frame-ancestors 'none'; form-action 'self'"
        # 受け取る引数の宣言を閉じ、ここから関数本体に入る。矢印の後は返す値の型。
        )
        # ブラウザーへ返す応答を呼び出し元に返し、この処理を終える。
        return response

    # このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
    @app.errorhandler(RuleError)
    # 「rule_error」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def rule_error(error):
        """RuleErrorを利用者に分かる応答へ変換する。
        APIにはメッセージ・エラーコード・状態番号、通常の画面にはエラーHTMLを返す。
        """
        # 条件を確認する：request.path.startswithを呼び出した結果場合に、次の処理へ進む。
        if request.path.startswith("/api/"):
            # JSON形式の応答を作る・error.statusを呼び出し元に返し、この処理を終える。
            return jsonify(error=str(error), code=error.code), error.status
        # テンプレートに値を渡してHTMLを生成する・error.statusを呼び出し元に返し、この処理を終える。
        return render_template("error.html", message=str(error)), error.status

    # このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
    @app.errorhandler(404)
    # 「not_found」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def not_found(error):
        """存在しないURLへのアクセスを、状態番号404で返す。
        APIとHTMLで応答形式を分け、JavaScriptがJSONとして扱えるようにする。
        """
        # 条件を確認する：request.path.startswithを呼び出した結果場合に、次の処理へ進む。
        if request.path.startswith("/api/"):
            # JSON形式の応答を作る・404を呼び出し元に返し、この処理を終える。
            return jsonify(error="ページが見つかりません。", code="not_found"), 404
        # テンプレートに値を渡してHTMLを生成する・404を呼び出し元に返し、この処理を終える。
        return render_template("error.html", message="ページが見つかりません。"), 404

    # このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
    @app.context_processor
    # 「template_context」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def template_context():
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """各HTMLで共通に使う版番号・コイン・取引額・制限時間を渡す。"""
        # 以下の項目を持つ辞書を呼び出し元に返し、この処理を終える。
        return {
            # 「app_version」の項目として、Flaskアプリ本体.configの「APP_VERSION」を格納する。
            "app_version": app.config["APP_VERSION"],
            # 「symbols」の項目として、Flaskアプリ本体.configの「TOKEN_SYMBOLS」を格納する。
            "symbols": app.config["TOKEN_SYMBOLS"],
            # 「amounts」の項目として、Flaskアプリ本体.configの「TRADE_AMOUNTS」を格納する。
            "amounts": app.config["TRADE_AMOUNTS"],
            # 「duration」の項目として、Flaskアプリ本体.configの「ROUND_DURATION_SECONDS」を格納する。
            "duration": app.config["ROUND_DURATION_SECONDS"],
        # ここまでを1つの辞書データとしてまとめる。
        }

    # このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
    @app.errorhandler(413)
    # 「request_too_large」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
    def request_too_large(error):
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        """送信サイズの上限を超えた操作を、状態番号413で返す。"""
        # 条件を確認する：request.path.startswithを呼び出した結果場合に、次の処理へ進む。
        if request.path.startswith("/api/"):
            # JSON形式の応答を作る・413を呼び出し元に返し、この処理を終える。
            return jsonify(error="送信内容が大きすぎます。", code="request_too_large"), 413
        # テンプレートに値を渡してHTMLを生成する・413を呼び出し元に返し、この処理を終える。
        return render_template("error.html", message="送信内容が大きすぎます。"), 413

    # HTMLでは |coin、|qty、|percent を付けて、表示用の数値書式へ変換する。
    app.jinja_env.filters["coin"] = lambda n: f"{n:,.2f}"
    # Flaskアプリ本体.jinja_env.filtersの「qty」に、lambda n: f'{n:.8f}'.rstrip('0').rstrip('.')を設定する。
    app.jinja_env.filters["qty"] = lambda n: f"{n:.8f}".rstrip("0").rstrip(".")
    # Flaskアプリ本体.jinja_env.filtersの「percent」に、lambda n: '—' if n is None else f'{n:.1f}%'を設定する。
    app.jinja_env.filters["percent"] = lambda n: "—" if n is None else f"{n:.1f}%"

    # 条件を確認する：Flaskアプリ本体.testingが存在しない、または偽である場合に、次の処理へ進む。
    if not app.testing:
        # 参加者が画面を閉じても、裏側で終了確認と集計を進める。
        stop = threading.Event()
        # Flaskアプリ本体.extensionsの「round_clock_stop」に、stopを設定する。
        app.extensions["round_clock_stop"] = stop
        # 「finish_rounds」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
        def finish_rounds():
            """0.5秒ごとに終了時刻を確認する裏側の処理。
            参加者がページを閉じていても、同じロックの中で結果を確定する。
            """
            # 「stop.wait」へ渡す引数またはその計算式の続き。
            while not stop.wait(0.5):
                # メモリ上の保存領域に、Flaskアプリ本体.extensionsの「repository」を設定する。
                repository = app.extensions["repository"]
                # 共有データの読み書きが重ならないよう、この範囲をロックする。
                with repository.lock:
                    # 終了時刻を過ぎたラウンドを確定する。
                    finalize_due_rounds(repository, time.time())
        # threading.Thread(target=finish_rounds, daemon=True, name='round-clock').startを呼び出した結果。
        threading.Thread(target=finish_rounds, daemon=True, name="round-clock").start()
    # Flaskアプリ本体を呼び出し元に返し、この処理を終える。
    return app
