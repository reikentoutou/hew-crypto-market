/** trade.htmlの価格・残り時間・注文・資産部品を接続する。index.jsからmountが呼ばれる。
 * 1秒ごとの状態取得と、見た目を滑らかにする250ミリ秒の時計更新を分けている。 */
import { StatePoller } from '../services/api.js';
// ../store/gameStore.jsから、このファイルで使う処理を読み込む。
import { GameStore } from '../store/gameStore.js';
// ../components/PriceChart.jsから、このファイルで使う処理を読み込む。
import { PriceChart } from '../components/PriceChart.js';
// ../components/PortfolioWidget.jsから、このファイルで使う処理を読み込む。
import { PortfolioWidget } from '../components/PortfolioWidget.js';
// ../components/QuickTradeWidget.jsから、このファイルで使う処理を読み込む。
import { QuickTradeWidget } from '../components/QuickTradeWidget.js';
// ../utils/format.jsから、このファイルで使う処理を読み込む。
import { formatAmount, formatChange, formatTime, setChange } from '../utils/format.js';
/** 取引画面の各部品を作り、状態の取得成功・失敗に応じて画面を更新する。
 * 状態が終了へ変わったら結果画面へ移動する。画面を離れるときに通信予約・時計・サイズ監視を片付ける。 */
export function mount() {
    // 画面で共有する状態をGameStoreの新しいインスタンスで用意する。
    const store = new GameStore();
    // 価格チャートをPriceChartの新しいインスタンスで用意する。
    const chart = new PriceChart(document.querySelector('#market-chart'));
    // 資産表示部品をPortfolioWidgetの新しいインスタンスで用意する。
    const portfolio = new PortfolioWidget();
    // 接続状況の表示欄を指定した目印のHTML要素を取得した結果で用意する。
    const connection = document.querySelector('#connection-status');
    // 状態を定期取得する処理をStatePollerの新しいインスタンスで用意する。
    const poller = new StatePoller(state => {
        // orders.disconnectedをfalseに設定する。
        orders.disconnected = false;
        // 「connection」の表示文字を'接続中'に設定する。
        connection.textContent = '接続中';
        // 取得した新しい状態を反映する。
        store.update(state);
    // 直前の関数またはデータのまとまりを閉じ、次の引数・項目へ続ける。
    }, error => {
        // orders.disconnectedをtrueに設定する。
        orders.disconnected = true;
        // 「connection」の表示文字を'再接続中'に設定する。
        connection.textContent = '再接続中';
        // 「document.querySelector('#order-feedback')」の表示文字をerror.messageに設定する。
        document.querySelector('#order-feedback').textContent = error.message;
        // 現在の状態に合わせて表示を更新する。
        orders.render();
        // 条件「error.code === 'not_joined'」を確認し、当てはまるときに次の処理を行う。
        if (error.code === 'not_joined') {
            // 指定の画面へ履歴を増やさず移動する。
            location.replace('/');
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
    // 登録したコールバック関数の本体と、その関数を渡す呼び出しをここで閉じる。
    });
    // 注文操作部品をQuickTradeWidgetの新しいインスタンスで用意する。
    const orders = new QuickTradeWidget(store, document.querySelector('#trading-desk').dataset.entryId);
    // 最後に受け取った状態をnullで用意する。
    let currentState = null;
    // 状態を受け取ったブラウザー内の時刻を0で用意する。
    let receivedAt = 0;
    // サーバー状態または選択コインの変更で、チャート・資産・注文欄をまとめて更新する。
    store.subscribe((state, symbol) => {
        // 対象の各要素について順番に処理する。
        document.querySelectorAll('.market-token').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.symbol === symbol)));
        // 「document.querySelector('#selected-symbol')」の表示文字を選択銘柄に設定する。
        document.querySelector('#selected-symbol').textContent = symbol;
        // 条件「!state」を確認し、当てはまるときに次の処理を行う。
        if (!state) {
            // ここで処理を終え、後続の操作を行わない。
            return;
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
        // 条件「state.status === 'finished'」を確認し、当てはまるときに次の処理を行う。
        if (state.status === 'finished') {
            // 以降の定期取得予約を取り消す。
            poller.stop();
            // 指定の画面へ履歴を増やさず移動するを呼び出し元へ返して処理を終える。
            return location.replace('/result');
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
        // 条件「state.status !== 'active'」を確認し、当てはまるときに次の処理を行う。
        if (state.status !== 'active') {
            // 指定の画面へ履歴を増やさず移動するを呼び出し元へ返して処理を終える。
            return location.replace('/waiting');
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
        // 条件「state !== currentState」を確認し、当てはまるときに次の処理を行う。
        if (state !== currentState) {
            // 最後に受け取った状態をサーバーが返した体験状態に設定する。
            currentState = state;
            // 状態を受け取ったブラウザー内の時刻をperformance.nowの呼び出し結果に設定する。
            receivedAt = performance.now();
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
        // 選択コインの情報をstore.getActiveTokenの呼び出し結果で用意する。
        const active = store.getActiveToken();
        // state.tokensから対象を1件ずつ取り出して処理する。
        for (const token of state.tokens) {
            // 「document.querySelector(`#price-${token.symbol}`)」の表示文字をformatAmountの呼び出し結果に設定する。
            document.querySelector(`#price-${token.symbol}`).textContent = formatAmount(token.price);
            // 初期値からの増減を指定した目印のHTML要素を取得した結果で用意する。
            const change = document.querySelector(`#change-${token.symbol}`);
            // 「change」の表示文字を`開始比 ${formatChange(token.start_change)}`に設定する。
            change.textContent = `開始比 ${formatChange(token.start_change)}`;
            // setChangeを実行する。
            setChange(change, token.start_change);
        }
        // 「document.querySelector('#chart-symbol')」の表示文字を選択銘柄に設定する。
        document.querySelector('#chart-symbol').textContent = symbol;
        // 「document.querySelector('#chart-price')」の表示文字をformatAmountの呼び出し結果に設定する。
        document.querySelector('#chart-price').textContent = formatAmount(active.price);
        // chartChangeを指定した目印のHTML要素を取得した結果で用意する。
        const chartChange = document.querySelector('#chart-change');
        // 「chartChange」の表示文字をformatChangeの呼び出し結果に設定する。
        chartChange.textContent = formatChange(active.start_change);
        // setChangeを実行する。
        setChange(chartChange, active.start_change);
        // 「document.querySelector('#chart-empty')」を非表示にする条件をactive.history.length > 1に設定する。
        document.querySelector('#chart-empty').hidden = active.history.length > 1;
        // 取得した新しい状態を反映する。
        chart.update([{
                // 「values」の項目に、active.historyを設定する。
                values: active.history, color: {
                    // 「GAME」の項目に、'#a4a4ff'を設定する。
                    GAME: '#a4a4ff', CG: '#65d8b1', WEB: '#efbd71'
                }[symbol]
            }]);
        // 現在の状態に合わせて表示を更新する。
        portfolio.render(state);
        // 現在の状態に合わせて表示を更新する。
        orders.render();
        // updateTimerを実行する。
        updateTimer();
    });
    /** 最後に受信した残り時間からブラウザー側の経過分を引いて表示する。
     * この時計は表示補助で、売買できる時刻の正式な判定はサーバーで行う。 */
    function updateTimer() {
        // 条件「!currentState」を確認し、当てはまるときに次の処理を行う。
        if (!currentState) {
            // ここで処理を終え、後続の操作を行わない。
            return;
        }
        // 受信してからの経過時間を加味する。通信で届く正式な残り時間を次の基準にする。
        const drift = (performance.now() - receivedAt) / 1000;
        // 表示する残り時間をMath.maxの呼び出し結果で用意する。
        const remaining = Math.max(0, currentState.remaining - drift);
        // 「document.querySelector('#remaining')」の表示文字をformatTimeの呼び出し結果に設定する。
        document.querySelector('#remaining').textContent = formatTime(remaining);
        // 次の価格更新までの秒数をMath.maxの呼び出し結果で用意する。
        const next = Math.max(0, currentState.interval - (currentState.elapsed + drift) % currentState.interval);
        // 「document.querySelector('#next-update')」の表示文字をremaining > 0 ? `次の価格更新まで ${Math.ceil(next)}秒` : '結果を確定しています'に設定する。
        document.querySelector('#next-update').textContent = remaining > 0 ? `次の価格更新まで ${Math.ceil(next)}秒` : '結果を確定しています';
        // 条件「remaining <= 0」を確認し、当てはまるときに次の処理を行う。
        if (remaining <= 0) {
            // 「orders.reviewButton」を操作不可にする条件をtrueに設定する。
            orders.reviewButton.disabled = true;
        }
    }
    // 対象の各要素について順番に処理する。
    document.querySelectorAll('.market-token').forEach(button => button.addEventListener('click', () => store.setActiveSymbol(button.dataset.symbol)));
    // 時間指定の実行予約を指定した間隔で処理を繰り返した応答で用意する。
    const timer = setInterval(updateTimer, 250);
    // 利用者の操作や画面の変化に対する処理を登録する。
    window.addEventListener('pagehide', () => {
        // 以降の定期取得予約を取り消す。
        poller.stop();
        // チャートのサイズ監視を解除する。
        chart.destroy();
        // 繰り返し実行する時計の予約を取り消す。
        clearInterval(timer);
    }, {
        // 「once」の項目に、trueを設定する。
        once: true
    });
    // 状態の定期取得を開始する。
    poller.start();
}
