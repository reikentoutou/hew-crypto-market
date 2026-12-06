/** サーバーとのJSON通信をまとめる共通窓口。各画面と売買部品から利用する。
 * 金額の文字列はそのまま受け取り、表示用の整形はutils/format.jsで行う。 */
/** 通信失敗の内容・種類・HTTP状態をまとめる例外。画面側が再送できるか判断するために使う。 */
export class ApiError extends Error {
    /** 表示するメッセージと、失敗の種類、応答の状態番号を保存する。状態番号0は正常なHTTP応答を確認できなかった場合の初期値。 */
    constructor(message, code = 'network_error', status = 0) {
        // superを実行する。
        super(message);
        // this.nameを'ApiError'に設定する。
        this.name = 'ApiError';
        // this.codeをcodeに設定する。
        this.code = code;
        // this.statusをstatusに設定する。
        this.status = status;
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }
// 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
}
/** APIのURLにリクエストを送り、JSON応答またはApiErrorを返す。 */
export class ApiClient {
    /** pathで指定したAPIに通信する。bodyが省略されたときは取得、指定されたときはJSONで送信する。
     * 送信時にはbase.htmlのトークンを付け、10秒で待機を打ち切る。売買の成立判定はサーバーに任せる。 */
    async request(path, body = null) {
        // 応答をいつまでも待たないよう、取得処理と10秒の打ち切りタイマーを対応させる。
        const controller = new AbortController();
        // 時間指定の実行予約を指定した待ち時間の後に処理する予約を作成した値で用意する。
        const timer = setTimeout(() => controller.abort(), 10000);
        // 通信に付けるヘッダーを以下の項目を持つデータで用意する。
        const headers = {
            // 「Accept」の項目に、'application/json'を設定する。
            Accept: 'application/json'
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        };
        // 通信の方法と設定を以下の項目を持つデータで用意する。
        const options = {
            // 直前から続く引数・表示値・計算式の指定。カンマは次の項目との区切りを表す。
            headers, signal: controller.signal, credentials: 'same-origin'
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        };
        // 書き込み操作ではJSON本文と、同じ画面で発行された送信確認トークンを付ける。
        if (body !== null) {
            // options.methodを'POST'に設定する。
            options.method = 'POST';
            // headers['Content-Type']を'application/json'に設定する。
            headers['Content-Type'] = 'application/json';
            // headers['X-CSRF-Token']をdocument.querySelector('meta[name="csrf-token"]').contentに設定する。
            headers['X-CSRF-Token'] = document.querySelector('meta[name="csrf-token"]').content;
            // options.bodyをJSON.stringifyの呼び出し結果に設定する。
            options.body = JSON.stringify(body);
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
        // 通信や保存などの失敗を、この後のcatchで扱えるようにする。
        try {
            // サーバーのHTTP応答をfetchの呼び出し結果で用意する。
            const response = await fetch(path, options);
            // 条件「!response.headers.get('content-type')?.includes('application/json')」を確認し、当てはまるときに次の処理を行う。
            if (!response.headers.get('content-type')?.includes('application/json')) {
                // この操作をエラーとして呼び出し元へ伝え、通常処理を中断する。
                throw new ApiError('サーバーの応答を確認できません。接続を確認してください。');
            // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
            }
            // JSONとして読み取った値をresponse.jsonの呼び出し結果で用意する。
            const data = await response.json();
            // 条件「!response.ok」を確認し、当てはまるときに次の処理を行う。
            if (!response.ok) {
                // この操作をエラーとして呼び出し元へ伝え、通常処理を中断する。
                throw new ApiError(data.error || '操作を完了できませんでした。', data.code || 'request_error', response.status);
            // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
            }
            // JSONとして読み取った値を呼び出し元へ返して処理を終える。
            return data;
        // 通常処理の範囲を閉じ、失敗時の処理へ切り替える。
        } catch (error) {
            // 条件「error instanceof ApiError」を確認し、当てはまるときに次の処理を行う。
            if (error instanceof ApiError) {
                // この操作をエラーとして呼び出し元へ伝え、通常処理を中断する。
                throw error;
            // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
            }
            // この操作をエラーとして呼び出し元へ伝え、通常処理を中断する。
            throw new ApiError(error.name === 'AbortError' ? '応答を待っています。接続を確認してください。' : '接続できません。学内Wi-Fiを確認してください。');
        // 成功・失敗どちらの場合にも行う後片付けへ進む。
        } finally {
            // 時間切れまたは次回実行の予約を取り消す。
            clearTimeout(timer);
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }
// 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
}
/** 待機画面と取引画面でサーバーの状態を定期取得する。通信を重ねず、失敗が続くと取得間隔を広げる。 */
export class StatePoller {
    /** 取得成功・失敗時の呼び出し先と基本間隔（ミリ秒）を受け取る。作成時点では通信を始めない。 */
    constructor(onState, onError, interval = 1000) {
        // this.onStateをonStateに設定する。
        this.onState = onState;
        // this.onErrorをonErrorに設定する。
        this.onError = onError;
        // this.intervalをintervalに設定する。
        this.interval = interval;
        // this.failuresを0に設定する。
        this.failures = 0;
        // this.stoppedをtrueに設定する。
        this.stopped = true;
        // this.inFlightをfalseに設定する。
        this.inFlight = false;
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }

    /** 停止中の場合だけ最初の取得を開始する。複数回呼んでも取得ループは増やさない。 */
    start() {
        // 条件「this.stopped」を確認し、当てはまるときに次の処理を行う。
        if (this.stopped) {
            // this.stoppedをfalseに設定する。
            this.stopped = false;
            // this.runを実行する。
            this.run();
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }

    /** 次回の取得予約を取り消す。すでに始まった通信は継続するが、終了後の画面更新は抑止する。 */
    stop() {
        // this.stoppedをtrueに設定する。
        this.stopped = true;
        // 時間切れまたは次回実行の予約を取り消す。
        clearTimeout(this.timer);
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }

    /** 状態を1回取得し、成功または失敗の呼び出し先へ通知して、次の取得を予約する。
     * 通信中・停止中は新たに取得しない。非表示タブでは間隔を最低5秒に広げる。 */
    async run() {
        // 条件「this.stopped || this.inFlight」を確認し、当てはまるときに次の処理を行う。
        if (this.stopped || this.inFlight) {
            // ここで処理を終え、後続の操作を行わない。
            return;
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
        // this.inFlightをtrueに設定する。
        this.inFlight = true;
        // 通信や保存などの失敗を、この後のcatchで扱えるようにする。
        try {
            // サーバーが返した体験状態をAPIに問い合わせてサーバーの結果を待つで用意する。
            const state = await apiClient.request('/api/state');
            // this.failuresを0に設定する。
            this.failures = 0;
            // 条件「!this.stopped」を確認し、当てはまるときに次の処理を行う。
            if (!this.stopped) {
                // this.onStateを実行する。
                this.onState(state);
            // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
            }
        // 通常処理の範囲を閉じ、失敗時の処理へ切り替える。
        } catch (error) {
            // this.failuresを1に設定する。
            this.failures += 1;
            // 条件「!this.stopped」を確認し、当てはまるときに次の処理を行う。
            if (!this.stopped) {
                // this.onErrorを実行する。
                this.onError(error);
            // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
            }
        // 成功・失敗どちらの場合にも行う後片付けへ進む。
        } finally {
            // this.inFlightをfalseに設定する。
            this.inFlight = false;
            // 条件「!this.stopped」を確認し、当てはまるときに次の処理を行う。
            if (!this.stopped) {
                // 失敗回数で待ち時間を広げる。上限10秒とし、タブが非表示の場合は最低5秒待つ。
                const backoff = Math.min(10000, this.interval * 2 ** Math.min(this.failures, 3));
                // this.timerを指定した待ち時間の後に処理する予約を作成した値に設定する。
                this.timer = setTimeout(() => this.run(), document.hidden ? Math.max(5000, backoff) : backoff);
            // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
            }
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }
// 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
}
// apiClientをApiClientの新しいインスタンスで用意する。
export const apiClient = new ApiClient();
