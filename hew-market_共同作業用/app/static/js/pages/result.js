/** result.htmlの確定後のチャートを表示する。集計表はHTML生成時に確定結果から作られている。
 * チャートの取得に失敗しても、集計表の確定結果はそのまま表示する。 */
import { apiClient } from '../services/api.js';
// ../components/PriceChart.jsから、このファイルで使う処理を読み込む。
import { PriceChart } from '../components/PriceChart.js';
/** 状態を1回取得し、3銘柄の終了時までの価格履歴をチャートへ渡す。
 * 画面を離れるとサイズ監視を解除する。失敗時はチャート欄だけに案内を表示する。 */
export async function mount() {
    // 価格チャートをPriceChartの新しいインスタンスで用意する。
    const chart = new PriceChart(document.querySelector('#result-chart'));
    // 通信や保存などの失敗を、この後のcatchで扱えるようにする。
    try {
        // サーバーが返した体験状態をAPIに問い合わせてサーバーの結果を待つで用意する。
        const state = await apiClient.request('/api/state');
        // 銘柄ごとの描画色を以下の項目を持つデータで用意する。
        const colors = {
            // 「GAME」の項目に、'#a4a4ff'を設定する。
            GAME: '#a4a4ff', CG: '#65d8b1', WEB: '#efbd71'
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        };
        // 取得した新しい状態を反映する。
        chart.update(state.tokens.map(token => ({
            // 「values」の項目に、token.historyを設定する。
            values: token.history, color: colors[token.symbol]
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        })));
    // 通常処理の範囲を閉じ、失敗時の処理へ切り替える。
    } catch {
        // 画面に表示する案内を画面に追加するHTML要素を作成した値で用意する。
        const message = document.createElement('p');
        // message.classNameを'muted'に設定する。
        message.className = 'muted';
        // 「message」の表示文字を'チャートを取得できませんでした。集計表の結果は確定済みです。'に設定する。
        message.textContent = 'チャートを取得できませんでした。集計表の結果は確定済みです。';
        // 作成した要素を末尾へ追加する。
        document.querySelector('.result-chart').append(message);
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }
    // 利用者の操作や画面の変化に対する処理を登録する。
    window.addEventListener('pagehide', () => chart.destroy(), {
        // 「once」の項目に、trueを設定する。
        once: true
    // 登録したコールバック関数の本体と、その関数を渡す呼び出しをここで閉じる。
    });
// 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
}
