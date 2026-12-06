"""JavaScriptから呼ばれるAPIの受付。JSON形式で状態・見積り・成立結果を返す。
参加権限を確認した後、売買サービスへ渡す。金額と数量は応答時に文字列へ変換する。
"""
# typingから、ここで使うAnyを読み込む。
from typing import Any

# flaskから、ここで使うBlueprint・Response・current_app・jsonify・requestを読み込む。
from flask import Blueprint, Response, current_app, jsonify, request

# app.domain.errorsから、ここで使うRuleErrorを読み込む。
from app.domain.errors import RuleError
# app.services.sessionsから、ここで使うbuild_game_state・get_server_time・require_session_entry・serialize_responseを読み込む。
from app.services.sessions import (
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    build_game_state,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    get_server_time,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    require_session_entry,
    # 直前の定義・計算・データ指定の続き。この値を同じまとまりの一部として扱う。
    serialize_response,
# 前の行から続く計算式やデータの括弧をここで閉じる。
)

# api_bpに、Blueprintを呼び出した結果を設定する。
api_bp = Blueprint("api", __name__, url_prefix="/api")


# 「read_payload」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def read_payload() -> dict[str, Any]:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """JSONの本体が辞書であることを確認する。配列などの形式は拒否する。"""
    # ブラウザーが送った入力値に、request.get_jsonを呼び出した結果を設定する。
    payload = request.get_json(silent=True)
    # 条件を確認する：isinstanceを呼び出した結果が存在しない、または偽である場合に、次の処理へ進む。
    if not isinstance(payload, dict):
        # 条件を満たさないため、エラーを通知してこの操作を中断する。
        raise RuleError("注文内容を読み取れませんでした。", code="invalid_request")
    # ブラウザーが送った入力値を呼び出し元に返し、この処理を終える。
    return payload


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@api_bp.get("/state")
# 「state」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def state() -> Response:
    # 呼び出し先・表示文・設定項目などに渡す文字列。この行の末尾がカンマなら次の引数へ続く。
    """現在の参加者に見せてよい状態だけを組み立て、JSONで返す。"""
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # 今回の参加記録に、参加登録済みか確認して記録を取得した結果を設定する。
        entry = require_session_entry(repository)
        # ラウンドの状態に、IDからラウンドを探すを設定する。
        round_state = repository.find_round(entry["round_id"])
        # snapshotに、画面に必要な公開済みの状態を組み立てた結果を設定する。
        snapshot = build_game_state(entry, round_state, current_app.config, get_server_time())
        # JSON形式の応答を作成した値を呼び出し元に返し、この処理を終える。
        return jsonify(serialize_response(snapshot))


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@api_bp.post("/quotes")
# 「quote」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def quote() -> Response:
    """参加権限を確認し、サーバー側で現在価格と数量を見積もる。
    この処理だけでは残高や保有量を変更しない。
    """
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # trading_serviceに、current_app.extensionsの「trading」を設定する。
    trading_service = current_app.extensions["trading"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # 今回の参加記録に、参加登録済みか確認して記録を取得した結果を設定する。
        entry = require_session_entry(repository)
        # ブラウザーが送った入力値に、read_payloadを呼び出した結果を設定する。
        payload = read_payload()
        # previewに、trading_service.quote_orderを呼び出した結果を設定する。
        preview = trading_service.quote_order(entry["id"], payload, get_server_time())
        # JSON形式の応答を作成した値を呼び出し元に返し、この処理を終える。
        return jsonify(quote=serialize_response(preview))


# このデコレーターで、直後の関数をURL・共通処理・クラスの機能に登録する。
@api_bp.post("/trades")
# 「trade」の定義を開始する。目的と戻り値は直下の日本語説明に記載する。
def trade() -> Response:
    """参加権限を確認し、注文を成立させて最新の状態を返す。
    ロックの中で処理し、同時操作による残高の取りこぼしを防ぐ。
    """
    # メモリ上の保存領域に、current_app.extensionsの「repository」を設定する。
    repository = current_app.extensions["repository"]
    # trading_serviceに、current_app.extensionsの「trading」を設定する。
    trading_service = current_app.extensions["trading"]
    # 共有データの読み書きが重ならないよう、この範囲をロックする。
    with repository.lock:
        # 今回の参加記録に、参加登録済みか確認して記録を取得した結果を設定する。
        entry = require_session_entry(repository)
        # ブラウザーが送った入力値に、read_payloadを呼び出した結果を設定する。
        payload = read_payload()
        # executed_tradeに、trading_service.place_orderを呼び出した結果を設定する。
        executed_trade = trading_service.place_order(entry["id"], payload, get_server_time())
        # ラウンドの状態に、IDからラウンドを探すを設定する。
        round_state = repository.find_round(entry["round_id"])
        # snapshotに、画面に必要な公開済みの状態を組み立てた結果を設定する。
        snapshot = build_game_state(entry, round_state, current_app.config, get_server_time())
        # JSON形式の応答を作成した値を呼び出し元に返し、この処理を終える。
        return jsonify(
            # 「serialize_response」へ渡す引数またはその計算式の続き。
            trade=serialize_response(executed_trade),
            # 名前付き引数「state」に、画面へ渡す体験状態を指定する。
            state=serialize_response(snapshot),
        # 「jsonify」に渡す引数の指定をここで閉じる。
        )
