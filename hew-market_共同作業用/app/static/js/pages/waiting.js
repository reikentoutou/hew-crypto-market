/** waiting.htmlの待機処理。1.5秒を基本間隔としてサーバーに状態を問い合わせる。
 * 運営が開始したら取引画面へ、すでに終了していたら結果画面へ移動する。 */
import { StatePoller } from '../services/api.js';
/** 状態取得と案内表示を開始する。参加セッションが無効なら登録画面へ戻し、画面を離れると取得予約を止める。 */
export function mount() {
    // 待機中の接続案内を指定した目印のHTML要素を取得した結果で用意する。
    const label = document.querySelector('#connection');
    // 状態を定期取得する処理をStatePollerの新しいインスタンスで用意する。
    const poller = new StatePoller(state => {
        // 条件「state.status === 'active'」を確認し、当てはまるときに次の処理を行う。
        if (state.status === 'active') {
            // 指定の画面へ履歴を増やさず移動するを呼び出し元へ返して処理を終える。
            return location.replace('/trade');
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
        // 条件「state.status === 'finished'」を確認し、当てはまるときに次の処理を行う。
        if (state.status === 'finished') {
            // 指定の画面へ履歴を増やさず移動するを呼び出し元へ返して処理を終える。
            return location.replace('/result');
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
        // 「label」の表示文字を'接続中です。スタッフの開始をお待ちください。'に設定する。
        label.textContent = '接続中です。スタッフの開始をお待ちください。';
    // 直前の関数またはデータのまとまりを閉じ、次の引数・項目へ続ける。
    }, error => {
        // 「label」の表示文字をerror.messageに設定する。
        label.textContent = error.message;
        // 条件「error.code === 'not_joined'」を確認し、当てはまるときに次の処理を行う。
        if (error.code === 'not_joined') {
            // 指定の画面へ履歴を増やさず移動する。
            location.replace('/');
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
    // 直前の関数またはデータのまとまりを閉じ、次の引数・項目へ続ける。
    }, 1500);
    // 状態の定期取得を開始する。
    poller.start();
    // 利用者の操作や画面の変化に対する処理を登録する。
    window.addEventListener('pagehide', () => poller.stop(), {
        // 「once」の項目に、trueを設定する。
        once: true
    // 登録したコールバック関数の本体と、その関数を渡す呼び出しをここで閉じる。
    });
// 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
}
