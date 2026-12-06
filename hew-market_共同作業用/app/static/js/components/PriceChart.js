/** 取引画面と結果画面で使う折れ線チャート。HTMLのcanvasに描画し、枠の大きさが変わったときも描き直す。
 * 渡された公開済みの価格履歴だけを表示し、将来の価格を作り出す処理は持たない。 */
/** 価格履歴と色の組を受け取り、縦軸・時間軸・折れ線を描く表示部品。 */
export class PriceChart {
    /** 対象のcanvasを保存し、親要素のサイズ変更を監視する。履歴は空で開始する。 */
    constructor(canvas) {
        // this.canvasを描画先のcanvasに設定する。
        this.canvas = canvas;
        // this.seriesを指定した値の一覧に設定する。
        this.series = [];
        // this.observerをResizeObserverの新しいインスタンスに設定する。
        this.observer = new ResizeObserver(() => this.draw());
        // 対象要素のサイズ変更を監視する。
        this.observer.observe(canvas.parentElement);
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }

    /** 新しい系列を保存して再描画する。各系列のvaluesが価格配列、colorが線の色。 */
    update(series) {
        // this.seriesをseriesに設定する。
        this.series = series;
        // 現在のデータでチャートを描き直す。
        this.draw();
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }

    /** 画面を離れるときにサイズ監視を解除し、不要な描画を止める。 */
    destroy() {
        // サイズ変更の監視を終了する。
        this.observer.disconnect();
    // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
    }

    /** 表示領域と画面の密度に合わせて描画面を用意し、価格の最小・最大から縦軸を決める。
     * 横軸は12区間・1区間15秒の展示設定に対応する。履歴の末尾には現在位置の丸印を描く。 */
    draw() {
        // 描画先のcanvasをthis.canvasで用意する。
        const canvas = this.canvas;
        // 表示領域の横幅をcanvas.clientWidthで用意する。
        const width = canvas.clientWidth;
        // 表示領域の縦幅をcanvas.clientHeightで用意する。
        const height = canvas.clientHeight;
        // 条件「!width || !height」を確認し、当てはまるときに次の処理を行う。
        if (!width || !height) {
            // ここで処理を終え、後続の操作を行わない。
            return;
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
        // 高密度画面でも線がぼけないよう描画面を拡大する。負荷を抑えるため倍率は2まで。
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        // canvas.widthをMath.roundの呼び出し結果に設定する。
        canvas.width = Math.round(width * ratio);
        // canvas.heightをMath.roundの呼び出し結果に設定する。
        canvas.height = Math.round(height * ratio);
        // 図形を描くための機能をcanvas.getContextの呼び出し結果で用意する。
        const ctx = canvas.getContext('2d');
        // 描画座標を画面密度に合わせて拡大する。
        ctx.scale(ratio, ratio);
        // 描画範囲の左端を12で用意する。描画範囲の右端をwidth - 56で用意する。描画範囲の上端を15で用意する。描画範囲の下端をheight - 28で用意する。
        const left = 12, right = width - 56, top = 15, bottom = height - 28;
        // 表示する値の一覧をthis.series.flatMapの呼び出し結果で用意する。
        const values = this.series.flatMap(series => series.values.map(Number));
        // 縦軸の最小値をvalues.length ? Math.min(...values) : 9.9で用意する。
        let low = values.length ? Math.min(...values) : 9.9;
        // 縦軸の最大値をvalues.length ? Math.max(...values) : 10.1で用意する。
        let high = values.length ? Math.max(...values) : 10.1;
        // 価格が横ばいでも縦幅が0にならないようにし、上下に余白を確保する。
        const padding = Math.max((high - low) * .18, .015);
        // 縦軸の最小値を縦軸の上下余白に設定する。
        low -= padding;
        // 縦軸の最大値を縦軸の上下余白に設定する。
        high += padding;
        // 価格配列の位置と金額を、canvas上の横・縦座標へ変換する。
        const x = index => left + index / 12 * (right - left);
        // 価格を縦座標へ直す関数をvalue => top + (high - value) / (high - low) * (bottom - top)で用意する。
        const y = value => top + (high - value) / (high - low) * (bottom - top);
        // ctx.fontを'12px system-ui'に設定する。
        ctx.font = '12px system-ui';
        // ctx.textBaselineを'middle'に設定する。
        ctx.textBaseline = 'middle';
        // 目盛りの位置を順に変えながら、軸と案内を描画する。
        for (let i = 0; i <= 4; i++) {
            // pyをtop + i / 4 * (bottom - top)で用意する。
            const py = top + i / 4 * (bottom - top);
            // 表示する値をhigh - i / 4 * (high - low)で用意する。
            const value = high - i / 4 * (high - low);
            // ctx.strokeStyleを'#263246'に設定する。
            ctx.strokeStyle = '#263246';
            // ctx.lineWidthを1に設定する。
            ctx.lineWidth = 1;
            // 新しい線または図形の描画を始める。
            ctx.beginPath();
            // 線の描画位置を移動する。
            ctx.moveTo(left, py);
            // 指定座標までの線を追加する。
            ctx.lineTo(right, py);
            // 用意した線を指定色と太さで描く。
            ctx.stroke();
            // ctx.fillStyleを'#a7b4c7'に設定する。
            ctx.fillStyle = '#a7b4c7';
            // ctx.textAlignを'left'に設定する。
            ctx.textAlign = 'left';
            // 座標を指定して軸の文字を描く。
            ctx.fillText(value.toFixed(2), right + 8, py);
        // 直前に開始した関数・条件・繰り返し・データの範囲をここで閉じる。
        }
        // 対象の各要素について順番に処理する。
        [0, 4, 8, 12].forEach(index => {
            // ctx.fillStyleを'#a7b4c7'に設定する。
            ctx.fillStyle = '#a7b4c7';
            // ctx.textAlignをindex === 0 ? 'left' : index === 12 ? 'right' : 'center'に設定する。
            ctx.textAlign = index === 0 ? 'left' : index === 12 ? 'right' : 'center';
            // 座標を指定して軸の文字を描く。
            ctx.fillText(`${index * 15}秒`, x(index), height - 8);
        });
        // this.seriesから対象を1件ずつ取り出して処理する。
        for (const series of this.series) {
            // 数値に変換した価格履歴を各要素を別の値へ変換して一覧を作成した値で用意する。
            const points = series.values.map(Number);
            // 条件「!points.length」を確認し、当てはまるときに次の処理を行う。
            if (!points.length) {
                // 表示対象がないため、この系列を飛ばして次の系列へ進む。
                continue;
            }
            // ctx.strokeStyleをseries.colorに設定する。
            ctx.strokeStyle = series.color;
            // ctx.lineWidthを2.5に設定する。
            ctx.lineWidth = 2.5;
            // 新しい線または図形の描画を始める。
            ctx.beginPath();
            // 対象の各要素について順番に処理する。
            points.forEach((value, index) => {
                // 条件「!index」を確認し、当てはまるときに次の処理を行う。
                if (!index) {
                    // 線の描画位置を移動する。
                    ctx.moveTo(x(index), y(value));
                }
                else {
                    // 指定座標までの線を追加する。
                    ctx.lineTo(x(index), y(value));
                }
            });
            // 用意した線を指定色と太さで描く。
            ctx.stroke();
            // 最後の点の位置をpoints.length - 1で用意する。
            const last = points.length - 1;
            // 新しい線または図形の描画を始める。
            ctx.beginPath();
            // 現在位置の印となる円を用意する。
            ctx.arc(x(last), y(points[last]), 3.5, 0, Math.PI * 2);
            // ctx.fillStyleをseries.colorに設定する。
            ctx.fillStyle = series.color;
            // 用意した図形の内側を塗る。
            ctx.fill();
        }
    }
}
