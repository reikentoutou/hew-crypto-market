/** 金額・数量・増減率・時間の表示形式をそろえる共通関数。注文の識別子と通知表示もまとめる。
 * 金額をNumberへ変換するのは表示目的で、Python側の正確な残高計算とは分けている。 */
/** 金額を日本語の桁区切りで表示する。小数桁数placesは省略時2桁。 */
export function formatAmount(value, places = 2) {
    // function toLocaleString() { [native code] }を呼び出し元へ返して処理を終える。
    return Number(value).toLocaleString('ja-JP', {
        // 「minimumFractionDigits」の項目に、placesを設定する。
        minimumFractionDigits: places, maximumFractionDigits: places
    // 登録したコールバック関数の本体と、その関数を渡す呼び出しをここで閉じる。
    });
// 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
}
/** 保有数量を小数点以下最大8桁で表示する。端数の売買計算自体は行わない。 */
export function formatQuantity(value) {
    // function toLocaleString() { [native code] }を呼び出し元へ返して処理を終える。
    return Number(value).toLocaleString('ja-JP', {
        // 「maximumFractionDigits」の項目に、8を設定する。
        maximumFractionDigits: 8
    // 登録したコールバック関数の本体と、その関数を渡す呼び出しをここで閉じる。
    });
// 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
}
/** 増減率にプラスまたはマイナスの符号とパーセント記号を付ける。 */
export function formatChange(value) {
    // `${Number(value) >= 0 ? '+' : ''}${formatAmount(value)}%`を呼び出し元へ返して処理を終える。
    return `${Number(value) >= 0 ? '+' : ''}${formatAmount(value)}%`;
}
/** 秒数を切り上げ、負数を0に抑えて「分:秒」の2桁表示に変換する。 */
export function formatTime(seconds) {
    // 表示する値をMath.maxの呼び出し結果で用意する。
    const value = Math.max(0, Math.ceil(seconds));
    // `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`を呼び出し元へ返して処理を終える。
    return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}
/** 暗号学的乱数からUUID第4版形式の注文IDを作る。
 * 新しい注文ごとに発行し、結果不明の注文を再送するときは同じIDを使う。 */
export function createOrderId() {
    // 注文IDを作る16バイトの乱数を注文IDに使う暗号学的乱数を取得した結果で用意する。
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    // bytes[6]を(bytes[6] & 15) | 64に設定する。
    bytes[6] = (bytes[6] & 15) | 64;
    // bytes[8]を(bytes[8] & 63) | 128に設定する。
    bytes[8] = (bytes[8] & 63) | 128;
    // 乱数を16進数で表した文字列をArray.from(bytes, byte => byte.toString(16).padStart(2, '0')).joinの呼び出し結果で用意する。
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    // `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`を呼び出し元へ返して処理を終える。
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
/** 数値の正負に応じてCSSの増減色を付ける。0ではどちらの色も付けない。 */
export function setChange(element, value) {
    // 条件に合わせてCSSクラスを付け外しする。
    element.classList.toggle('positive', Number(value) > 0);
    // 条件に合わせてCSSクラスを付け外しする。
    element.classList.toggle('negative', Number(value) < 0);
}
/** base.htmlの通知領域にメッセージを1件表示し、4.5秒後に取り除く。文字列をHTMLとして挿入しない。 */
export function toast(message) {
    // 通知を表示する領域を指定した目印のHTML要素を取得した結果で用意する。
    const root = document.querySelector('#toast-region');
    // 表示中の子要素を指定した内容に置き換える。
    root.replaceChildren();
    // 追加する通知要素を画面に追加するHTML要素を作成した値で用意する。
    const item = document.createElement('div');
    // item.classNameを'toast'に設定する。
    item.className = 'toast';
    // 「item」の表示文字を画面に表示する案内に設定する。
    item.textContent = message;
    // 作成した要素を末尾へ追加する。
    root.append(item);
    // 指定した待ち時間の後に処理する予約を作る。
    setTimeout(() => item.remove(), 4500);
}
