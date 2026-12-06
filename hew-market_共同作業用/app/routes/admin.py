"""運営向けURLの受付。ログイン、受付変更、ラウンド開始、結果確認を担当する。
運営権限を確認してから保存データにアクセスし、結果をHTMLやCSVで返す。
"""
# 標準機能・外部ライブラリのcsvを読み込む。
import csv
# 標準機能・外部ライブラリのioを読み込む。
import io
# 標準機能・外部ライブラリのtimeを読み込む。
import time
# hmacから、ここで使うcompare_digestを読み込む。
from hmac import compare_digest

# flaskから、ここで使うBlueprint・Response・current_app・flash・redirect・render_template・request・session・url_forを読み込む。
from flask import (
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    Blueprint,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    Response,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    current_app,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    flash,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    redirect,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    render_template,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    request,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    session,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    url_for,
# 前の行から続く計算式やデータの括弧をここで閉じる。
)

# app.domain.errorsから、ここで使うRuleErrorを読み込む。
from app.domain.errors import RuleError
# app.services.roundsから、ここで使うcreate_round・get_current_round・start_roundを読み込む。
from app.services.rounds import create_round, get_current_round, start_round
# app.services.sessionsから、ここで使うget_server_timeを読み込む。
from app.services.sessions import get_server_time

# admin_bpに、Blueprintを呼び出した結果を設定する。
admin_bp = Blueprint("admin", __name__, url_prefix="/admin")


# 「require_admin」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def require_admin() -> None:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """ログイン済みの運営者かを確認し、未認証なら操作を拒否する。"""
    # 条件を確認する：session.getを呼び出した結果が存在しない、または偽である場合に、次の処理へ進む。
    if not session.get("is_admin"):
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError("運営画面にログインしてください。", status=403)


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@admin_bp.route("/login", methods=["GET", "POST"])
# 「login」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def login() -> str | Response:
    """運営パスワードを確認する。短時間の連続失敗は制限する。
    成功時はセッションに運営権限を記録し、市場管理へ移動する。
    """
    # 運営パスワードの設定有無に、boolを呼び出した結果を設定する。
    configured = bool(current_app.config["ADMIN_PASSWORD"])
    # 条件を確認する：request.methodが'POST'と等しい場合に、次の処理へ進む。
    if request.method == "POST":
        # 条件を確認する：運営パスワードの設定有無が存在しない、または偽である場合に、次の処理へ進む。
        if not configured:
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise RuleError("HEW_ADMIN_PASSWORDを設定して再起動してください。", status=503)
        # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
        repository = current_app.extensions["repository"]
        # 共有データの読み書きが重ならないよう、この範囲をロックする。
        with repository.lock:
            # アクセス元のIPアドレスに、request.remote_addrを設定する。
            address = request.remote_addr
            # 判定基準となる現在時刻に、time.monotonicを呼び出した結果を設定する。
            now = time.monotonic()
            # 直近1分間のログイン失敗時刻に、対象を繰り返し処理し、条件に合う値を取り出した結果を設定する。
            tries = [
                # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
                attempt
                # 複数行で続く抽出条件。対象を順番に取り出し、指定条件に一致する値を使う。
                for attempt in repository.login_attempts.get(address, [])
                # 複数行で続く抽出条件。対象を順番に取り出し、指定条件に一致する値を使う。
                if now - attempt < 60
            # 受け取る引数の宣言を閉じ、ここから関数本体に入る。矢印の後は返す値の型。
            ]
            # メモリ上の保存領域.login_attemptsの「address」に、直近1分間のログイン失敗時刻を設定する。
            repository.login_attempts[address] = tries
            # 条件を確認する：要素数を数えた結果が5以上である場合に、次の処理へ進む。
            if len(tries) >= 5:
                # 条件を満たさないため、エラーを通知してこの操作を中断する。
                raise RuleError("ログイン試行が多すぎます。1分後にお試しください。", status=429)
            # 設定済みの運営パスワードに、str(current_app.config['ADMIN_PASSWORD']).encodeを呼び出した結果を設定する。
            expected_password = str(current_app.config["ADMIN_PASSWORD"]).encode()
            # フォームから受け取ったパスワードに、request.form.get('password', '').encodeを呼び出した結果を設定する。
            supplied_password = request.form.get("password", "").encode()
            # 条件を確認する：パスワードやトークンを照合するが存在しない、または偽である場合に、次の処理へ進む。
            if not compare_digest(expected_password, supplied_password):
                # 直近1分間のログイン失敗時刻へ判定基準となる現在時刻を1件追加する。
                tries.append(now)
                # 条件を満たさないため、エラーを通知してこの操作を中断する。
                raise RuleError("パスワードが違います。", status=403)
            # メモリ上の保存領域.login_attemptsから指定した項目を取り除く。存在しない場合の扱いは引数で指定する。
            repository.login_attempts.pop(address, None)
        # sessionの「is_admin」に、真（True）を設定する。
        session["is_admin"] = True
        # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
        return redirect(url_for("admin.dashboard"))
    # テンプレートに値を渡してHTMLを生成した結果を呼び出し元に返し、この処理を終える。
    return render_template("admin/login.html", configured=configured)


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@admin_bp.get("/")
# 「dashboard」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def dashboard() -> str | Response:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """現在ラウンドの状態・参加者・取引件数を運営画面へ渡す。"""
    # 条件を確認する：session.getを呼び出した結果が存在しない、または偽である場合に、次の処理へ進む。
    if not session.get("is_admin"):
        # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
        return redirect(url_for("admin.login"))
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # ラウンドの状態に、運営対象のラウンドを取得した結果を設定する。
        round_state = get_current_round(repository)
        # 参加記録の一覧に、ラウンドの状態場合は同じラウンドの参加記録だけを取得する、それ以外は空の一覧を設定する。
        entries = repository.entries_for_round(round_state["id"]) if round_state else []
        # テンプレートに値を渡してHTMLを生成した結果を呼び出し元に返し、この処理を終える。
        return render_template(
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "admin/dashboard.html",
            # 名前付き引数「round」に、この呼び出しで使う設定値や表示データを指定する。
            round=round_state,
            # 名前付き引数「entries」に、この呼び出しで使う設定値や表示データを指定する。
            entries=entries,
            # 名前付き引数「trade_count」に、この呼び出しで使う設定値や表示データを指定する。
            trade_count=sum(len(entry["trades"]) for entry in entries),
        # 「render_template」に渡す引数の指定をここで閉じる。
        )


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@admin_bp.post("/rounds")
# 「new_round」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def new_round() -> Response:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """価格経路を抽選したラウンドを作成し、新規受付を開始する。"""
    # 運営権限があることを確認する。
    require_admin()
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # 次のラウンドを作成する。
        create_round(repository, current_app.config, get_server_time())
    # 次の画面へ操作完了の案内を渡す。
    flash("次のラウンドの受付を開始しました。")
    # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
    return redirect(url_for("admin.dashboard"))


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@admin_bp.post("/start")
# 「start」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def start() -> Response:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """登録済み参加者のラウンドを一斉に開始する。"""
    # 運営権限があることを確認する。
    require_admin()
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # ラウンドを開始する。
        start_round(repository, current_app.config, get_server_time())
    # 次の画面へ操作完了の案内を渡す。
    flash("ラウンドを開始しました。")
    # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
    return redirect(url_for("admin.dashboard"))


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@admin_bp.post("/logout")
# 「logout」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def logout() -> Response:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """セッションから運営権限だけを取り除き、ログイン画面へ戻す。"""
    # sessionから指定した項目を取り除く。存在しない場合の扱いは引数で指定する。
    session.pop("is_admin", None)
    # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
    return redirect(url_for("admin.login"))


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@admin_bp.post("/reception")
# 「reception」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def reception() -> Response:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """開始前の新規受付を停止または再開する。登録済み参加者は消さない。"""
    # 運営権限があることを確認する。
    require_admin()
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # ラウンドの状態に、運営対象のラウンドを取得した結果を設定する。
        round_state = get_current_round(repository)
        # 条件を確認する：ラウンドの状態が存在しない、または偽である、またはラウンドの状態の「status」が'waiting'と異なる場合に、次の処理へ進む。
        if not round_state or round_state["status"] != "waiting":
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise RuleError("開始前のラウンドで操作してください。", status=409)
        # acceptingに、request.form.getを呼び出した結果を設定する。
        accepting = request.form.get("accepting")
        # 条件を確認する：acceptingが'0'・'1'に含まれない場合に、次の処理へ進む。
        if accepting not in ("0", "1"):
            # 条件を満たさないため、エラーを通知してこの操作を中断する。
            raise RuleError("受付状態が不正です。")
        # ラウンドの状態の「accepting」に、acceptingが'1'と等しいを設定する。
        round_state["accepting"] = accepting == "1"
    # 次の画面へ操作完了の案内を渡す。
    flash("受付状態を変更しました。登録済みの参加者はそのままです。")
    # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
    return redirect(url_for("admin.dashboard"))


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@admin_bp.get("/rounds")
# 「rounds」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def rounds() -> str:
    """運営者にラウンド一覧と元データの期間を表示する。
    参加者には未来が分かる元期間を公開しない。
    """
    # 運営権限があることを確認する。
    require_admin()
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # 画面に渡す並べ替え済みの一覧に、指定した基準で並べ替えた一覧を作成した値を設定する。
        items = sorted(repository.all_rounds(), key=lambda item: -item["number"])
        # テンプレートに値を渡してHTMLを生成した結果を呼び出し元に返し、この処理を終える。
        return render_template("admin/rounds.html", rounds=items)


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@admin_bp.get("/results")
# 「results」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def results() -> str:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """確定済みの体験を新しい確定時刻順に並べ、運営用の一覧を表示する。"""
    # 運営権限があることを確認する。
    require_admin()
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # 参加記録の一覧に、指定した基準で並べ替えた一覧を作成した値を設定する。
        entries = sorted(
            # 「repository.all_entries」へ渡す引数またはその計算式の続き。
            (entry for entry in repository.all_entries() if entry["result"]),
            # 名前付き引数「key」に、この呼び出しで使う設定値や表示データを指定する。
            key=lambda entry: -entry["result"]["finalized_at"],
        # 「sorted」に渡す引数の指定をここで閉じる。
        )
        # テンプレートに値を渡してHTMLを生成した結果を呼び出し元に返し、この処理を終える。
        return render_template(
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "admin/results.html",
            # 名前付き引数「entries」に、この呼び出しで使う設定値や表示データを指定する。
            entries=entries,
            # 名前付き引数「rounds」に、この呼び出しで使う設定値や表示データを指定する。
            rounds={item["id"]: item for item in repository.all_rounds()},
        # 「render_template」に渡す引数の指定をここで閉じる。
        )


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@admin_bp.get("/results.csv")
# 「export_results」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def export_results() -> Response:
    """確定結果を日本語対応のCSVとして出力する。
    参加者名が表計算ソフトで数式として解釈されないように調整する。
    """
    # 運営権限があることを確認する。
    require_admin()
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 書き込み先または出力用の領域に、io.StringIOを呼び出した結果を設定する。
    output = io.StringIO()
    # CSVを行単位で出力する処理に、csv.writerを呼び出した結果を設定する。
    writer = csv.writer(output)
    # 用意した項目をCSVの1行として出力する。
    writer.writerow([
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        "round", "nickname", "source", "total_assets", "profit",
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        "GAME_profit", "CG_profit", "WEB_profit",
    # ここまでを1つの一覧・組としてまとめる。
    ])
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # 保存された全参加記録を取得するから今回の参加記録を1件ずつ取り出して処理する。
        for entry in repository.all_entries():
            # 確定結果に、今回の参加記録の「result」を設定する。
            result = entry["result"]
            # 条件を確認する：確定結果が存在しない、または偽である場合に、次の処理へ進む。
            if not result:
                # この項目を対象外として、次の項目の確認へ進む。
                continue
            # ラウンドの状態に、IDからラウンドを探すを設定する。
            round_state = repository.find_round(entry["round_id"])
            # CSVを表計算ソフトで開いた際に、ニックネームを数式として実行させない。
            nickname = entry["nickname"]
            # 条件を確認する：nickname.startswithを呼び出した結果場合に、次の処理へ進む。
            if nickname.startswith(("=", "+", "-", "@", "\t", "\r")):
                # 表示するニックネームに、"'"に表示するニックネームを加えた値を設定する。
                nickname = "'" + nickname
            # 用意した項目をCSVの1行として出力する。
            writer.writerow([
                # 「writer.writerow」へ渡す引数またはその計算式の続き。
                round_state["number"],
                # 「writer.writerow」へ渡す引数またはその計算式の続き。
                nickname,
                # 「writer.writerow」へ渡す引数またはその計算式の続き。
                round_state["source"]["kind"],
                # 「writer.writerow」へ渡す引数またはその計算式の続き。
                result["total"],
                # 「writer.writerow」へ渡す引数またはその計算式の続き。
                result["profit"],
                # 「writer.writerow」へ渡す引数またはその計算式の続き。
                *(result["coins"][symbol]["profit"] for symbol in current_app.config["TOKEN_SYMBOLS"]),
            # ここまでを1つの一覧・組としてまとめる。
            ])
    # 本文・種類・ヘッダーを持つ応答を作成した値を呼び出し元に返し、この処理を終える。
    return Response(
        # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
        "\ufeff" + output.getvalue(),
        # 名前付き引数「mimetype」に、この呼び出しで使う設定値や表示データを指定する。
        mimetype="text/csv; charset=utf-8",
        # 名前付き引数「headers」に、この呼び出しで使う設定値や表示データを指定する。
        headers={"Content-Disposition": "attachment; filename=hew-results.csv"},
    # 「Response」に渡す引数の指定をここで閉じる。
    )
