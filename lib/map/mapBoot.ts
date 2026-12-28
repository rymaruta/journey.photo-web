import { MAPKIT_CALLBACK, MAPKIT_LIBRARIES, MAPKIT_SCRIPT_URL } from "./mapkitLoader";
import { MAPKIT_BOOT_TOKEN, MAPKIT_FALLBACK_DAY_KEY } from "./mapkitToken";

/**
 * `/map` の HTML に書く小さな命令（2026-12-28 owner「Appleの地図が重い」「開く時」）。
 *
 * 頁を動かす部品がそろうのを待たずに、**HTML が届いた瞬間に、地図の鍵と Apple の地図の部品を取り始める**
 * （待ってから取ると、鍵の往復のぶんだけ地図が遅れる）。`/map` は必ず地図を出す頁なので、ここだけに置く。
 *
 *   - 鍵は1回だけ頼み、`requestMapkitToken` の1回目がその返事を使う（表示1回＝鍵1回のまま）
 *   - 今日の上限に届いた日（`MAPKIT_FALLBACK_DAY_KEY`）は、どちらも取りに行かない
 *   - サイトの中のリンクで移ってきたときは動かない（ブラウザは差し込まれた script を実行しない）。そのときは今までの順番
 */
export function mapBootScript(apiBase: string): string {
    const v = (x: string) => JSON.stringify(x).replace(/</g, "\\u003c");
    return `(function(w,d){try{if(localStorage.getItem(${v(MAPKIT_FALLBACK_DAY_KEY)})===new Date(Date.now()+324e5).toISOString().slice(0,10))return}catch(e){}`
        + `try{var t=fetch(${v(`${apiBase.replace(/\/+$/, "")}/mapkit/token`)},{cache:"no-store",credentials:"omit"});t.catch(function(){});w[${v(MAPKIT_BOOT_TOKEN)}]=t;`
        + `var s=d.createElement("script");s.src=${v(MAPKIT_SCRIPT_URL)};s.async=true;s.crossOrigin="anonymous";`
        + `s.dataset.libraries=${v(MAPKIT_LIBRARIES.join(","))};s.dataset.callback=${v(MAPKIT_CALLBACK)};`
        + `w[${v(MAPKIT_CALLBACK)}]=function(){};s.onerror=function(){s.dataset.failed="1"};d.head.appendChild(s)}catch(e){}})(window,document)`;
}
