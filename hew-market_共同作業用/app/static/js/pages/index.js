/** base.htmlから読み込む画面別処理の入口。bodyのdata-pageと同じ名前の処理だけを読み込む。
 * 登録・ランキング・運営画面など、専用処理が不要な画面では読込対象を増やさない。 */
// テンプレートのpageブロックと対応する画面モジュールの一覧。
const pages = {
    // 「trade」の項目に、() => import('./trade.js')を設定する。
    trade: () => import('./trade.js'),
    // 「waiting」の項目に、() => import('./waiting.js')を設定する。
    waiting: () => import('./waiting.js'),
    // 「result」の項目に、() => import('./result.js')を設定する。
    result: () => import('./result.js'),
// 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
};
// 対象の各要素について順番に処理する。
document.querySelectorAll('[data-reload]').forEach(button => button.addEventListener('click', () => location.reload()));
// URL文字列ではなく、HTMLに埋め込まれた画面名から必要な処理を選ぶ。
const loadPage = pages[document.body.dataset.page];
// 条件「loadPage」を確認し、当てはまるときに次の処理を行う。
if (loadPage) {
    // loadPage().then(page => page.mount()).catchを実行する。
    loadPage().then(page => page.mount()).catch(() => {
        // 画面に表示する案内を画面に追加するHTML要素を作成した値で用意する。
        const message = document.createElement('p');
        // message.classNameを'alert'に設定する。
        message.className = 'alert';
        // 「message」の表示文字を'画面の読み込みに失敗しました。ページを再読み込みしてください。'に設定する。
        message.textContent = '画面の読み込みに失敗しました。ページを再読み込みしてください。';
        // 作成した要素を先頭へ追加する。
        document.querySelector('main').prepend(message);
    // 登録したコールバック関数の本体と、その関数を渡す呼び出しをここで閉じる。
    });
// 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
}
