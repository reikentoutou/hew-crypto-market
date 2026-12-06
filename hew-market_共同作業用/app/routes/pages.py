"""参加者向けのURLとHTMLをつなぐ。Flaskに登録したpages_bpがアクセスを受け付ける。
登録・待機・売買・結果への移動を判断し、templates内のHTMLへ表示データを渡す。
売買計算そのものはここでは行わず、サービス側に任せる。
"""
# flaskから、ここで使うBlueprint・Response・current_app・redirect・render_template・request・session・url_forを読み込む。
from flask import (
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    Blueprint,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    Response,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    current_app,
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

# app.services.participantsから、ここで使うjoin_roundを読み込む。
from app.services.participants import join_round
# app.services.rankingから、ここで使うget_coin_rankings・get_rankingsを読み込む。
from app.services.ranking import get_coin_rankings, get_rankings
# app.services.roundsから、ここで使うget_current_roundを読み込む。
from app.services.rounds import get_current_round
# app.services.sessionsから、ここで使うget_server_time・get_session_entry・build_game_stateを読み込む。
from app.services.sessions import get_server_time, get_session_entry, build_game_state

# pages_bpに、Blueprintを呼び出した結果を設定する。
pages_bp = Blueprint("pages", __name__)


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@pages_bp.get("/")
# 「register」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def register() -> str | Response:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """参加画面を表示する。進行中の自分の体験があれば待機側へ戻す。"""
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # 今回の参加記録に、セッションと一致する参加記録を取得した結果を設定する。
        entry = get_session_entry(repository)
        # 条件を確認する：今回の参加記録、かつ今回の参加記録の「result」が存在しない、または偽である場合に、次の処理へ進む。
        if entry and not entry["result"]:
            # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
            return redirect(url_for("pages.waiting"))
        # テンプレートに値を渡してHTMLを生成した結果を呼び出し元に返し、この処理を終える。
        return render_template("register.html", round=get_current_round(repository), old_entry=entry)


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@pages_bp.post("/join")
# 「join」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def join() -> Response:
    """フォームのニックネームを受け付け、参加登録サービスへ渡す。
    返された参加者IDと体験IDをセッションへ保存し、待機画面へ移動する。
    """
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # 今回の参加記録に、受付状態と入力を確認して参加登録するを設定する。
        entry = join_round(
            # 「join_round」へ渡す引数またはその計算式の続き。
            repository,
            # 「join_round」へ渡す引数またはその計算式の続き。
            current_app.config,
            # 「session.get」へ渡す引数またはその計算式の続き。
            session.get("player_id"),
            # 「request.form.get」へ渡す引数またはその計算式の続き。
            request.form.get("nickname", ""),
            # 「get_current_round」へ渡す引数またはその計算式の続き。
            get_current_round(repository),
            # 「get_server_time」へ渡す引数またはその計算式の続き。
            get_server_time(),
        # 「join_round」に渡す引数の指定をここで閉じる。
        )
        # sessionの「entry_id」に、今回の参加記録の「id」を設定する。
        session["entry_id"] = entry["id"]
        # sessionの「player_id」に、今回の参加記録の「player_id」を設定する。
        session["player_id"] = entry["player_id"]
    # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
    return redirect(url_for("pages.waiting"))


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@pages_bp.get("/waiting")
# 「waiting」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def waiting() -> str | Response:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """自分の体験を確認し、待機・取引・結果のどの画面に進むか判断する。"""
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # 今回の参加記録に、セッションと一致する参加記録を取得した結果を設定する。
        entry = get_session_entry(repository)
        # 条件を確認する：今回の参加記録が存在しない、または偽である場合に、次の処理へ進む。
        if not entry:
            # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
            return redirect(url_for("pages.register"))
        # ラウンドの状態に、IDからラウンドを探すを設定する。
        round_state = repository.find_round(entry["round_id"])
        # 条件を確認する：ラウンドの状態の「status」が'active'と等しい場合に、次の処理へ進む。
        if round_state["status"] == "active":
            # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
            return redirect(url_for("pages.trade"))
        # 条件を確認する：ラウンドの状態の「status」が'finished'と等しい場合に、次の処理へ進む。
        if round_state["status"] == "finished":
            # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
            return redirect(url_for("pages.result"))
        # テンプレートに値を渡してHTMLを生成した結果を呼び出し元に返し、この処理を終える。
        return render_template("waiting.html", entry=entry, round=round_state)


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@pages_bp.get("/trade")
# 「trade」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def trade() -> str | Response:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """体験中だけ売買画面を表示する。待機中や終了後は対応する画面へ戻す。"""
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # 今回の参加記録に、セッションと一致する参加記録を取得した結果を設定する。
        entry = get_session_entry(repository)
        # 条件を確認する：今回の参加記録が存在しない、または偽である場合に、次の処理へ進む。
        if not entry:
            # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
            return redirect(url_for("pages.register"))
        # ラウンドの状態に、IDからラウンドを探すを設定する。
        round_state = repository.find_round(entry["round_id"])
        # 条件を確認する：ラウンドの状態の「status」が'active'と異なる場合に、次の処理へ進む。
        if round_state["status"] != "active":
            # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
            return redirect(url_for("pages.waiting"))
        # テンプレートに値を渡してHTMLを生成した結果を呼び出し元に返し、この処理を終える。
        return render_template(
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "trade.html",
            # 名前付き引数「entry」に、今回の参加記録。残高・保有量・取引履歴を持つを指定する。
            entry=entry,
            # 名前付き引数「round」に、この呼び出しで使う設定値や表示データを指定する。
            round=round_state,
            # 名前付き引数「state」に、画面へ渡す体験状態を指定する。
            state=build_game_state(entry, round_state, current_app.config, get_server_time()),
        # 「render_template」に渡す引数の指定をここで閉じる。
        )


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@pages_bp.get("/result")
# 「result」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def result() -> str | Response:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """確定済みの自分の結果を表示する。未確定なら待機側へ案内する。"""
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # 今回の参加記録に、セッションと一致する参加記録を取得した結果を設定する。
        entry = get_session_entry(repository)
        # 条件を確認する：今回の参加記録が存在しない、または偽である、または今回の参加記録の「result」が存在しない、または偽である場合に、次の処理へ進む。
        if not entry or not entry["result"]:
            # 指定先へ移動する応答を返した応答を呼び出し元に返し、この処理を終える。
            return redirect(url_for("pages.waiting"))
        # テンプレートに値を渡してHTMLを生成した結果を呼び出し元に返し、この処理を終える。
        return render_template("result.html", entry=entry, round=repository.find_round(entry["round_id"]))


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@pages_bp.get("/ranking")
# 「ranking」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def ranking() -> str:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """選択したラウンドの個人順位と、同じ価格データ種別のコイン統計を表示する。"""
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # ラウンド一覧に、指定した基準で並べ替えた一覧を作成した値を設定する。
        rounds = sorted(repository.all_rounds(), key=lambda r: -r["number"])
        # 対象ラウンドのIDに、request.args.getを呼び出した結果を設定する。
        round_id = request.args.get("round", rounds[0]["id"] if rounds else "")
        # 選択されたラウンドに、IDからラウンドを探すを設定する。
        selected = repository.find_round(round_id)
        # 価格データの出典情報に、選択されたラウンド場合は選択されたラウンドの「source」の「kind」、それ以外は'historical'を設定する。
        source = selected["source"]["kind"] if selected else "historical"
        # テンプレートに値を渡してHTMLを生成した結果を呼び出し元に返し、この処理を終える。
        return render_template(
            # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
            "ranking.html",
            # 名前付き引数「rounds」に、この呼び出しで使う設定値や表示データを指定する。
            rounds=rounds,
            # 名前付き引数「selected」に、この呼び出しで使う設定値や表示データを指定する。
            selected=selected,
            # 名前付き引数「personal」に、この呼び出しで使う設定値や表示データを指定する。
            personal=get_rankings(repository, round_id),
            # 名前付き引数「coins」に、この呼び出しで使う設定値や表示データを指定する。
            coins=get_coin_rankings(repository, current_app.config["TOKEN_SYMBOLS"], source),
        # 「render_template」に渡す引数の指定をここで閉じる。
        )
