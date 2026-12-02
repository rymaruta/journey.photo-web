/**
 * 地図の印の DOM（写真のピン・写真の束・観光スポットのピンと束・現在地の点）。
 *
 * Apple の地図（MapKit JS）でも予備の地図（MapLibre）でも、**同じ DOM をそのまま渡す**（`lib/map/engine.ts`）。
 * 形はアプリの地図（iOS の `PhotoMapView`・`SpotMapMarker`）にそろえる。寸法と色は `app/globals.css` の
 * `.photo-map-pin`・`.photo-map-cluster`・`.spot-map-pin`・`.spot-map-cluster`・`.map-here-dot`。
 *
 * **文字列の HTML を組まない**（写真の URL・名前を通した差し込みの口になる）。入れてよい固定の文字列は
 * カメラの印の SVG と、件数の数字だけ。
 */

import { MARKER_ATTR } from "../../../lib/map/engine";
import { publicImageUrl } from "../../../lib/utils/seo";
import type { SpotPin } from "../../../lib/data/spotLink";
import type { Photo } from "../../../lib/data/photos";

type MapPhoto = Photo & { coords: { lat: number; lng: number } };

// 2026-10-31 束 2 M3: iOS の写真のピン（v2 の板 Map の `.pin`）= **44 の角丸 12 の白い札に、2 の余白で写真（角 10）**。
// 尖りは無い（下端が座標・iOS の `Annotation` の既定）。撮影スポット（真鍮の丸）と形で見分ける
export const PIN_PX = 44;
/** 札の中の写真（44 − 余白 2×2） */
export const PIN_IMG_PX = 40;
/** 束の札（後ろに1枚ずらして重ねる・iOS の束）。ずらし 3 のぶん大きい */
export const CLUSTER_PX = PIN_PX + 3;
// 2026-10-31 束 2 M3: iOS の `SpotMapMarker`。写真の無いスポットは **真鍮の丸 32 に墨のカメラの印・白92%の縁 2**
// （寸法は CSS の `.spot-map-pin`）、代表写真があれば **写真の丸 40・真鍮の縁 3**。尖りは無い
export const SPOT_PHOTO_PIN_PX = 40;
/** 撮影スポットのピンの押せる範囲（見た目は 32／40 のまま、真ん中に置く・2026-10-31 束 2 の確かめ） */
export const SPOT_PIN_HIT_PX = 44;
/** 観光スポットの束の丸 */
export const SPOT_CLUSTER_PX = 36;

/** 撮影スポットのピンのカメラの印（墨・14・飾りなので読み上げから外す）。固定の文字列で、利用者の入力は入らない */
const SPOT_CAMERA_SVG = '<svg class="spot-map-pin__icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 9a3.75 3.75 0 1 0 0 7.5A3.75 3.75 0 0 0 12 9Z"/><path fill-rule="evenodd" d="M9.344 3.071a49.52 49.52 0 0 1 5.312 0c.967.052 1.83.585 2.332 1.39l.821 1.317c.24.383.645.643 1.11.71.386.054.77.113 1.152.177 1.432.239 2.429 1.493 2.429 2.909V18a3 3 0 0 1-3 3h-15a3 3 0 0 1-3-3V9.574c0-1.416.997-2.67 2.429-2.909.382-.064.766-.123 1.151-.178a1.56 1.56 0 0 0 1.11-.71l.822-1.315a2.942 2.942 0 0 1 2.332-1.39ZM6.75 12.75a5.25 5.25 0 1 1 10.5 0 5.25 5.25 0 0 1-10.5 0Zm12-1.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Z" clip-rule="evenodd"/></svg>';

/**
 * 押せる印の外枠。読み上げの名前・Tab で来られること・Enter と Space で押せることを、どちらの描き手でも同じにする
 * （Apple の地図も MapLibre も、印の中身は画面の DOM）。押したことは描き手が `onActivate` へ渡す
 */
export function markerShell(className: string, label: string | null, size: { w: number; h: number }, onActivate?: () => void): HTMLElement {
    const el = document.createElement("div");
    el.className = className;
    el.setAttribute(MARKER_ATTR, "");
    el.style.width = `${size.w}px`;
    el.style.height = `${size.h}px`;
    if (label) {
        el.setAttribute("role", "button");
        el.tabIndex = 0;
        el.setAttribute("aria-label", label);
        el.title = label;
    } else {
        el.setAttribute("aria-hidden", "true");
    }
    if (onActivate) {
        el.addEventListener("keydown", (e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            e.stopPropagation();
            onActivate();
        });
    }
    return el;
}

/** 写真1枚ぶんの札（白い角丸に写真） */
export function photoPinBody(photo: MapPhoto): HTMLElement {
    const wrap = document.createElement("span");
    wrap.className = "photo-map-pin";
    const thumb = photo.thumbSm || photo.thumbSrc || photo.src;
    if (thumb) {
        const img = document.createElement("img");
        img.className = "photo-map-pin__img";
        // 出す URL はサイトのドメインに揃える（`Thumb` と同じ理由）
        img.src = publicImageUrl(thumb);
        img.alt = "";           // 名前は外枠の `aria-label` が持つ
        img.decoding = "async";
        // **px を書く。** 読み込み前に幅 0、読み込み後に元の幅（256px）で化けないように
        img.width = PIN_IMG_PX;
        img.height = PIN_IMG_PX;
        img.draggable = false;
        // 読めなかったら壊れた画像の枠を出さない（白い札だけ残す）
        img.addEventListener("error", () => { img.remove(); }, { once: true });
        wrap.appendChild(img);
    }
    return wrap;
}

/**
 * 束（同じ升にまとまった写真）の中身（iOS の束: 後ろに白55%の札をもう1枚ずらし、
 * 前の札に先頭の1枚、右上に件数のバッジ＝真鍮＋墨＋黒 2 の縁）。数字だけで利用者の入力は入らない
 */
export function photoClusterBody(cover: MapPhoto, count: number): HTMLElement {
    const wrap = document.createElement("span");
    wrap.className = "photo-map-cluster__stack";
    const back = document.createElement("span");
    back.className = "photo-map-cluster__back";
    wrap.appendChild(back);
    wrap.appendChild(photoPinBody(cover));
    const badge = document.createElement("span");
    badge.className = "map-count-badge";
    badge.textContent = String(count);
    badge.setAttribute("aria-hidden", "true");
    wrap.appendChild(badge);
    return wrap;
}

/** 観光スポットのピンの中身（代表写真の丸、無ければ真鍮の丸にカメラの印） */
export function spotPinBody(sp: SpotPin, selected: boolean): HTMLElement {
    const el = document.createElement("span");
    el.className = "spot-map-pin";
    if (selected) el.classList.add("is-selected");
    const coverSrc = sp.cover?.src;
    if (coverSrc) {
        el.classList.add("has-photo");
        const img = document.createElement("img");
        img.className = "spot-map-pin__img";
        img.src = coverSrc;
        img.alt = "";
        img.decoding = "async";
        img.loading = "lazy";
        img.width = SPOT_PHOTO_PIN_PX;
        img.height = SPOT_PHOTO_PIN_PX;
        img.draggable = false;
        // 読めなかったら真鍮の地だけ残す（iOS も読めなければ真鍮の地が見える）
        img.addEventListener("error", () => { img.remove(); }, { once: true });
        el.appendChild(img);
    } else {
        // カメラの印（iOS の `camera.fill`）。線ではなく塗りの絵
        el.insertAdjacentHTML("beforeend", SPOT_CAMERA_SVG);
    }
    return el;
}

/** 観光スポットの束の中身（白地に真鍮の枠と数字） */
export function spotClusterBody(n: number): HTMLElement {
    const el = document.createElement("span");
    el.className = "spot-map-cluster__badge";
    el.textContent = String(n);
    return el;
}

/** 現在地の点（写真のピンとは別の形・押せない） */
export function hereDot(): HTMLElement {
    const el = markerShell("map-here", null, { w: 18, h: 18 });
    const dot = document.createElement("span");
    dot.className = "map-here-dot";
    el.appendChild(dot);
    return el;
}
