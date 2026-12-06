/** 取引画面内で共有する状態を保管する。サーバーから届いた資産情報と、画面で選択中のコインをまとめる。
 * 残高や約定はここで計算せず、サーバーの値を各表示部品へ通知する。 */
/** 画面内の状態と更新通知を管理する。pages/trade.jsが作成し、資産・注文部品にも渡す。 */
export class GameStore {
    /** サーバー状態は未取得、選択コインはGAMEとして初期化し、通知先を空にする。 */
    constructor() {
        // this.stateをnullに設定する。
        this.state = null;
        // this.activeSymbolを'GAME'に設定する。
        this.activeSymbol = 'GAME';
        // this.listenersをSetの新しいインスタンスに設定する。
        this.listeners = new Set();
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }

    /** 画面更新用の関数を登録する。戻り値の関数を呼ぶと登録を解除できる。 */
    subscribe(listener) {
        // this.listeners.addを実行する。
        this.listeners.add(listener);
        // () => this.listeners.delete(listener)を呼び出し元へ返して処理を終える。
        return () => this.listeners.delete(listener);
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }

    /** サーバーの新しい状態を保存し、通知先へ反映する。到着順が逆転した古い応答は採用しない。 */
    update(state) {
        // 条件「this.state && state.server_time < this.state.server_time」を確認し、当てはまるときに次の処理を行う。
        if (this.state && state.server_time < this.state.server_time) {
            // ここで処理を終え、後続の操作を行わない。
            return;
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
        // this.stateをサーバーが返した体験状態に設定する。
        this.state = state;
        // 状態の変更を登録済みの表示処理へ伝える。
        this.notify();
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }

    /** コイン選択ボタンから指定された銘柄に切り替え、価格・チャート・注文表示を更新する。 */
    setActiveSymbol(symbol) {
        // this.activeSymbolを選択銘柄に設定する。
        this.activeSymbol = symbol;
        // 状態の変更を登録済みの表示処理へ伝える。
        this.notify();
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }

    /** 登録済みの各関数へ、現在のサーバー状態と選択銘柄を渡す。 */
    notify() {
        // this.listenersから対象を1件ずつ取り出して処理する。
        for (const listener of this.listeners) {
            // listenerを実行する。
            listener(this.state, this.activeSymbol);
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }

    /** 現在選択している銘柄の価格・数量・履歴を取り出す。未取得時は値がない場合がある。 */
    getActiveToken() {
        // this.state?.tokens.findの呼び出し結果を呼び出し元へ返して処理を終える。
        return this.state?.tokens.find(token => token.symbol === this.activeSymbol);
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }
// 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
}
