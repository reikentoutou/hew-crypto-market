/** 取引画面の注文操作。入力→サーバーで見積もり→確認ダイアログ→確定送信の順につなぐ。
 * 結果不明の注文は同じ識別子で確認し、二重注文を避ける。実際の売買計算はPythonのTradingServiceが行う。 */
import { apiClient } from '../services/api.js';
// ../utils/format.jsから、このファイルで使う処理を読み込む。
import { createOrderId, formatAmount, formatQuantity, toast } from '../utils/format.js';
/** 注文フォームと確認ダイアログを管理する。通信・表示更新・未確認注文の再送を担当する。 */
export class QuickTradeWidget {
    /** 共有状態と参加IDを受け取り、trade.htmlの要素と操作を結び付ける。
     * 同じタブで再読み込みした場合に備え、参加ID別に保存された未確認注文を復元する。 */
    constructor(store, entryId) {
        // this.storeを画面で共有する状態に設定する。
        this.store = store;
        // 未確認注文を他の参加者の注文と混ぜないよう、参加IDごとに保存先を分ける。
        this.storageKey = `hew:pending:${entryId}`;
        // this.dialogを指定した目印のHTML要素を取得した結果に設定する。
        this.dialog = document.querySelector('#order-dialog');
        // this.reviewButtonを指定した目印のHTML要素を取得した結果に設定する。
        this.reviewButton = document.querySelector('#review-order');
        // this.submitButtonを指定した目印のHTML要素を取得した結果に設定する。
        this.submitButton = document.querySelector('#submit-order');
        // this.cancelButtonを指定した目印のHTML要素を取得した結果に設定する。
        this.cancelButton = document.querySelector('#cancel-order');
        // this.retryButtonを指定した目印のHTML要素を取得した結果に設定する。
        this.retryButton = document.querySelector('#retry-order');
        // this.feedbackを指定した目印のHTML要素を取得した結果に設定する。
        this.feedback = document.querySelector('#order-feedback');
        // this.pendingOrderをnullに設定する。
        this.pendingOrder = null;
        // this.quoteをnullに設定する。
        this.quote = null;
        // this.busyをfalseに設定する。
        this.busy = false;
        // 通信や保存などの失敗を、この後のcatchで扱えるようにする。
        try {
            // this.pendingOrderをJSON.parseの呼び出し結果に設定する。
            this.pendingOrder = JSON.parse(sessionStorage.getItem(this.storageKey));
        } catch { /* 保存機能が無効でも、この画面での注文操作は継続できる。 */
        }
        // 利用者の操作や画面の変化に対する処理を登録する。
        document.querySelector('#order-form').addEventListener('submit', event => {
            // フォームの通常送信など、ブラウザー標準の動作を止める。
            event.preventDefault();
            // 入力から見積もりを取得して確認画面を開く。
            this.handleReviewOrder();
        });
        // 対象の各要素について順番に処理する。
        document.querySelectorAll('input[name="side"]').forEach(input => input.addEventListener('change', () => this.render()));
        // 利用者の操作や画面の変化に対する処理を登録する。
        this.submitButton.addEventListener('click', () => this.handleSubmitOrder());
        // 利用者の操作や画面の変化に対する処理を登録する。
        this.retryButton.addEventListener('click', () => this.handleSubmitOrder());
        // 利用者の操作や画面の変化に対する処理を登録する。
        this.cancelButton.addEventListener('click', () => this.dialog.close());
        // 利用者の操作や画面の変化に対する処理を登録する。
        this.dialog.addEventListener('cancel', event => {
            // 条件「this.busy」を確認し、当てはまるときに次の処理を行う。
            if (this.busy) {
                // フォームの通常送信など、ブラウザー標準の動作を止める。
                event.preventDefault();
            }
        });
        // 条件「this.pendingOrder」を確認し、当てはまるときに次の処理を行う。
        if (this.pendingOrder) {
            // 「this.feedback」の表示文字を'送信済みの注文があります。同じ注文の結果を確認してください。'に設定する。
            this.feedback.textContent = '送信済みの注文があります。同じ注文の結果を確認してください。';
        }
    }

    /** 選択中の銘柄と保有量、購入・売却の表示を更新する。
     * 通信中、未確認注文あり、開始前・終了後、切断中は新しい注文を止める。 */
    render() {
        // 対象コインの情報をthis.store.getActiveTokenの呼び出し結果で用意する。
        const token = this.store.getActiveToken();
        // 条件「token」を確認し、当てはまるときに次の処理を行う。
        if (token) {
            // 「document.querySelector('#selected-holding')」の表示文字をformatQuantityの呼び出し結果に設定する。
            document.querySelector('#selected-holding').textContent = formatQuantity(token.quantity);
        }
        // 「document.querySelector('#selected-symbol')」の表示文字をthis.store.activeSymbolに設定する。
        document.querySelector('#selected-symbol').textContent = this.store.activeSymbol;
        // 購入が選択されているかをdocument.querySelector('input[name="side"]:checked').value === 'buy'で用意する。
        const isBuy = document.querySelector('input[name="side"]:checked').value === 'buy';
        // 「this.reviewButton」の表示文字をisBuy ? '購入内容を確認' : '売却内容を確認'に設定する。
        this.reviewButton.textContent = isBuy ? '購入内容を確認' : '売却内容を確認';
        // 条件に合わせてCSSクラスを付け外しする。
        this.reviewButton.classList.toggle('button-buy', isBuy);
        // 条件に合わせてCSSクラスを付け外しする。
        this.reviewButton.classList.toggle('button-sell', !isBuy);
        // 「this.reviewButton」を操作不可にする条件をthis.busy || !!this.pendingOrder || !this.store.state || this.store.state.status !== 'active' || this.disconnectedに設定する。
        this.reviewButton.disabled = this.busy || !!this.pendingOrder || !this.store.state || this.store.state.status !== 'active' || this.disconnected;
        // 「this.retryButton」を非表示にする条件を!this.pendingOrderに設定する。
        this.retryButton.hidden = !this.pendingOrder;
        // 「this.retryButton」を操作不可にする条件をthis.busyに設定する。
        this.retryButton.disabled = this.busy;
        // 「this.submitButton」を操作不可にする条件をthis.busyに設定する。
        this.submitButton.disabled = this.busy;
        // 「this.cancelButton」を操作不可にする条件をthis.busyに設定する。
        this.cancelButton.disabled = this.busy;
    }

    /** フォームの銘柄・売買区分・金額で見積もりを取得し、確認ダイアログを開く。
     * この時点では注文は成立しない。サーバーが返した価格段階を確定送信にも付ける。 */
    async handleReviewOrder() {
        // 条件「this.busy || this.pendingOrder || !this.store.state」を確認し、当てはまるときに次の処理を行う。
        if (this.busy || this.pendingOrder || !this.store.state) {
            // ここで処理を終え、後続の操作を行わない。
            return;
        }
        // this.busyをtrueに設定する。
        this.busy = true;
        // 現在の状態に合わせて表示を更新する。
        this.render();
        // 「this.feedback」の表示文字を'取引条件を確認しています。'に設定する。
        this.feedback.textContent = '取引条件を確認しています。';
        // 通信や保存などの失敗を、この後のcatchで扱えるようにする。
        try {
            // 送信する注文内容を以下の項目を持つデータで用意する。
            const payload = {
                // 「request_id」の項目に、createOrderIdの呼び出し結果を設定する。
                request_id: createOrderId(), symbol: this.store.activeSymbol,
                // 「side」の項目に、document.querySelector('input[name="side"]:checked').valueを設定する。
                side: document.querySelector('input[name="side"]:checked').value,
                // 「amount」の項目に、Numberの呼び出し結果を設定する。
                amount: Number(document.querySelector('input[name="amount"]:checked').value)
            };
            // APIから返された結果をAPIに問い合わせてサーバーの結果を待つで用意する。
            const result = await apiClient.request('/api/quotes', payload);
            // this.quoteを以下の項目を持つデータに設定する。
            this.quote = {
                ...payload, step: result.quote.step
            };
            // 見積もり内容をresult.quoteで用意する。
            const quote = result.quote;
            // 「document.querySelector('#quote-side')」の表示文字をquote.side === 'buy' ? '購入' : '売却'に設定する。
            document.querySelector('#quote-side').textContent = quote.side === 'buy' ? '購入' : '売却';
            // 「document.querySelector('#quote-symbol')」の表示文字をquote.symbolに設定する。
            document.querySelector('#quote-symbol').textContent = quote.symbol;
            // 「document.querySelector('#quote-amount')」の表示文字を`${formatAmount(quote.amount)} HEWCoin`に設定する。
            document.querySelector('#quote-amount').textContent = `${formatAmount(quote.amount)} HEWCoin`;
            // 「document.querySelector('#quote-price')」の表示文字を`${formatQuantity(quote.price)} HEWCoin`に設定する。
            document.querySelector('#quote-price').textContent = `${formatQuantity(quote.price)} HEWCoin`;
            // 「document.querySelector('#quote-quantity')」の表示文字を`${formatQuantity(quote.quantity)} ${quote.symbol}`に設定する。
            document.querySelector('#quote-quantity').textContent = `${formatQuantity(quote.quantity)} ${quote.symbol}`;
            // 「document.querySelector('#quote-balance')」の表示文字を`${formatAmount(quote.balance_after)} HEWCoin`に設定する。
            document.querySelector('#quote-balance').textContent = `${formatAmount(quote.balance_after)} HEWCoin`;
            // 「this.feedback」の表示文字を''に設定する。
            this.feedback.textContent = '';
            // 注文内容を確認するダイアログを開く。
            this.dialog.showModal();
        } catch (error) {
            // 「this.feedback」の表示文字をerror.messageに設定する。
            this.feedback.textContent = error.message;
        } finally {
            // this.busyをfalseに設定する。
            this.busy = false;
            // 現在の状態に合わせて表示を更新する。
            this.render();
        }
    }

    /** 確認済み注文または結果不明の注文を送る。再送でも同じrequest_idを使用する。
     * 成功時は保存を消して資産を更新。4xxは拒否結果として処理し、通信不明・5xxでは再確認用に注文を残す。 */
    async handleSubmitOrder() {
        // 条件「this.busy || (!this.quote && !this.pendingOrder)」を確認し、当てはまるときに次の処理を行う。
        if (this.busy || (!this.quote && !this.pendingOrder)) {
            // ここで処理を終え、後続の操作を行わない。
            return;
        }
        // 再確認の場合は既存の注文を維持し、新しい注文IDを発行しない。
        this.pendingOrder = this.pendingOrder || this.quote;
        // 通信や保存などの失敗を、この後のcatchで扱えるようにする。
        try {
            // 未確認注文を同じタブの保存領域へ記録する。
            sessionStorage.setItem(this.storageKey, JSON.stringify(this.pendingOrder));
        } catch { /* 保存できなくても、画面を閉じるまではメモリ上の同じ注文で再確認する。 */
        }
        // this.busyをtrueに設定する。
        this.busy = true;
        // 現在の状態に合わせて表示を更新する。
        this.render();
        // 通信や保存などの失敗を、この後のcatchで扱えるようにする。
        try {
            // APIから返された結果をAPIに問い合わせてサーバーの結果を待つで用意する。
            const result = await apiClient.request('/api/trades', this.pendingOrder);
            // 画面内とタブ保存内の未確認注文を消す。
            this.clearPendingOrder();
            // 確認ダイアログを閉じる。
            this.dialog.close();
            // 「this.feedback」の表示文字を'取引が完了しました。'に設定する。
            this.feedback.textContent = '取引が完了しました。';
            // toastを実行する。
            toast(`${result.trade.symbol}の${result.trade.side === 'buy' ? '購入' : '売却'}が成立しました。`);
            // 取得した新しい状態を反映する。
            this.store.update(result.state);
        } catch (error) {
            // 確認ダイアログを閉じる。
            this.dialog.close();
            // サーバーが拒否を回答した場合と、成立したか分からない通信障害を分ける。
            if (error.status >= 400 && error.status < 500) {
                // 画面内とタブ保存内の未確認注文を消す。
                this.clearPendingOrder();
                // 「this.feedback」の表示文字をerror.messageに設定する。
                this.feedback.textContent = error.message;
                // 条件「error.code === 'round_closed'」を確認し、当てはまるときに次の処理を行う。
                if (error.code === 'round_closed') {
                    // 指定の画面へ履歴を増やさず移動する。
                    location.replace('/result');
                }
            }
            else {
                // 「this.feedback」の表示文字を'取引結果を確認できません。同じ注文の結果を確認してください。新しい注文は停止しています。'に設定する。
                this.feedback.textContent = '取引結果を確認できません。同じ注文の結果を確認してください。新しい注文は停止しています。';
            }
        } finally {
            // this.busyをfalseに設定する。
            this.busy = false;
            // 現在の状態に合わせて表示を更新する。
            this.render();
        }
    }

    /** 完了または拒否が確認できた注文を、画面内とタブの保存領域から取り除く。 */
    clearPendingOrder() {
        // this.pendingOrderをnullに設定する。
        this.pendingOrder = null;
        // this.quoteをnullに設定する。
        this.quote = null;
        // 通信や保存などの失敗を、この後のcatchで扱えるようにする。
        try {
            // 確認済み注文の保存を消す。
            sessionStorage.removeItem(this.storageKey);
        } catch { /* 保存機能が使えない場合も、上で画面内の未確認状態は解除済み。 */
        }
    }
}
