/** trade.htmlの資産欄と取引履歴を更新する。pages/trade.jsから最新のサーバー状態が渡される。
 * ここでの数値変換は表示用。注文成立や残高更新の判定はPython側で行う。 */
import { formatAmount, formatQuantity, setChange } from '../utils/format.js';
/** 残高・評価額・保有数量・履歴を表示する部品。 */
export class PortfolioWidget {
    /** stateから各表示欄を更新し、初期資金との差を色分けする。
     * 取引件数が変わったときだけ履歴の行を作り直す。文字はtextContentで設定し、HTMLとして解釈させない。 */
    render(state) {
        // 表示する値を一覧の値を順番に集計した結果で用意する。
        const value = state.tokens.reduce((sum, token) => sum + Number(token.value), 0);
        // 「document.querySelector('#balance')」の表示文字をformatAmountの呼び出し結果に設定する。
        document.querySelector('#balance').textContent = formatAmount(state.balance);
        // 「document.querySelector('#total')」の表示文字をformatAmountの呼び出し結果に設定する。
        document.querySelector('#total').textContent = formatAmount(state.total);
        // 「document.querySelector('#holdings-value')」の表示文字をformatAmountの呼び出し結果に設定する。
        document.querySelector('#holdings-value').textContent = formatAmount(value);
        // 初期値からの増減をNumber(state.total) - Number(state.initial_balance)で用意する。
        const change = Number(state.total) - Number(state.initial_balance);
        // profitを指定した目印のHTML要素を取得した結果で用意する。
        const profit = document.querySelector('#portfolio-profit');
        // 「profit」の表示文字を`${change >= 0 ? '+' : ''}${formatAmount(change)}`に設定する。
        profit.textContent = `${change >= 0 ? '+' : ''}${formatAmount(change)}`;
        // setChangeを実行する。
        setChange(profit, change);
        // state.tokensから対象を1件ずつ取り出して処理する。
        for (const token of state.tokens) {
            // 「document.querySelector(`#holding-${token.symbol}`)」の表示文字をformatQuantityの呼び出し結果に設定する。
            document.querySelector(`#holding-${token.symbol}`).textContent = formatQuantity(token.quantity);
            // 「document.querySelector(`#value-${token.symbol}`)」の表示文字をformatAmountの呼び出し結果に設定する。
            document.querySelector(`#value-${token.symbol}`).textContent = formatAmount(token.value);
        }
        // 「document.querySelector('#trade-count')」の表示文字を`${state.trade_count}件`に設定する。
        document.querySelector('#trade-count').textContent = `${state.trade_count}件`;
        // 取引履歴欄を指定した目印のHTML要素を取得した結果で用意する。
        const history = document.querySelector('#history');
        // 価格だけが変わったときは履歴の行を作り直さず、不要なDOM更新を省く。
        if (this.lastCount === state.trade_count) {
            // ここで処理を終え、後続の操作を行わない。
            return;
        }
        // this.lastCountをstate.trade_countに設定する。
        this.lastCount = state.trade_count;
        // 表示中の子要素を指定した内容に置き換える。
        history.replaceChildren();
        // state.tradesから対象を1件ずつ取り出して処理する。
        for (const trade of state.trades) {
            // 表の1行を画面に追加するHTML要素を作成した値で用意する。
            const row = document.createElement('tr');
            // 開始からの経過秒数をtrade.executed_at - (state.ends_at - state.duration)で用意する。
            const elapsed = trade.executed_at - (state.ends_at - state.duration);
            // 表示する値の一覧を指定した値の一覧で用意する。
            const values = [`${Math.max(0, Math.floor(elapsed))}秒`, trade.symbol, trade.side === 'buy' ? '購入' : '売却', formatAmount(trade.amount), formatQuantity(trade.quantity)];
            // 表示する値の一覧から対象を1件ずつ取り出して処理する。
            for (const value of values) {
                // 表の1マスを画面に追加するHTML要素を作成した値で用意する。
                const cell = document.createElement('td');
                // 「cell」の表示文字を表示する値に設定する。
                cell.textContent = value;
                // 作成した要素を末尾へ追加する。
                row.append(cell);
            }
            // 作成した要素を末尾へ追加する。
            history.append(row);
        }
        // 条件「!state.trades.length」を確認し、当てはまるときに次の処理を行う。
        if (!state.trades.length) {
            // 表の1行を画面に追加するHTML要素を作成した値で用意する。
            const row = document.createElement('tr');
            // 表の1マスを画面に追加するHTML要素を作成した値で用意する。
            const cell = document.createElement('td');
            // cell.colSpanを5に設定する。
            cell.colSpan = 5;
            // cell.classNameを'empty-cell'に設定する。
            cell.className = 'empty-cell';
            // 「cell」の表示文字を'まだ取引していません。'に設定する。
            cell.textContent = 'まだ取引していません。';
            // 作成した要素を末尾へ追加する。
            row.append(cell);
            // 作成した要素を末尾へ追加する。
            history.append(row);
        }
    }
}
