/**
 * 地図の印の DOM（写真のピン、写真の束、観光スポットのピンと束、現在地の点）。
 *
 * Apple の地図（MapKit JS）でも予備の地図（MapLibre）でも、**同じ DOM をそのまま渡す**（`lib/map/engine.ts`）。
 * 形は板 Map_main。寸法と色は `app/globals.css` の
 * `.photo-map-pin`・`.photo-map-cluster`・`.spot-map-pin`・`.spot-map-cluster`・`.map-here-dot`。
 *
 * **文字列の HTML を組まない**（写真の URL・名前を通した差し込みの口になる）。入れてよい固定の文字列は
 * カメラの印の SVG と、件数の数字だけ。
 */

import { MARKER_ATTR } from "../../../lib/map/engine";
import { publicImageUrl } from "../../../lib/utils/seo";
import type { Photo } from "../../../lib/data/photos";
import type { SpotPin } from "../../../lib/data/spotLink";
import { spotRowThumbPath } from "../../../lib/utils/spotThumbPath";

type MapPhoto = Photo & { coords: { lat: number; lng: number } };

/** 写真のピン: 44 の角丸の写真に白い縁 2。尖りは無く、下端が座標 */
export const PIN_PX = 44;
/** 束の枚数の札が、写真の下へ出る高さ（間 6 ＋ 札 16）。Apple のロゴに重ねないための見積もり（`mapkitEngine.ts`） */
export const CLUSTER_LABEL_PX = 22;
/** 観光スポットのピンの押せる範囲（見た目の丸は真ん中） */
export const SPOT_PIN_HIT_PX = 44;
/** 観光スポットの束の丸 */
export const SPOT_CLUSTER_PX = 44;

/** 撮影スポットのピンのカメラの印（墨・16・飾りなので読み上げから外す）。固定の文字列で、利用者の入力は入らない */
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

/** 写真1枚ぶんのピン（写真に白い縁） */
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
        img.width = PIN_PX;
        img.height = PIN_PX;
        img.draggable = false;
        // 読めなかったら壊れた画像の枠を出さない（縁のある四角だけ残す）
        img.addEventListener("error", () => { img.remove(); }, { once: true });
        wrap.appendChild(img);
    }
    return wrap;
}

/** 束（同じ升にまとまった写真）の中身: 先頭の1枚と、そのすぐ下に枚数の札 */
export function photoClusterBody(cover: MapPhoto, count: number, en: boolean): HTMLElement {
    const wrap = document.createElement("span");
    wrap.className = "photo-map-cluster__stack";
    wrap.appendChild(photoPinBody(cover));
    const label = document.createElement("span");
    label.className = "map-count-label";
    label.textContent = en ? String(count) : `${count}枚`;
    label.setAttribute("aria-hidden", "true");
    wrap.appendChild(label);
    return wrap;
}

/** 観光スポットの写真の丸 */
const SPOT_PHOTO_PX = 40;

/**
 * 観光スポットのピンの中身（iOS の `SpotMapMarker`）。写真のある所は写真の丸 40 に真鍮の縁、無い所と読めなかった所は
 * 真鍮の丸 32 にカメラの印。みんなの写真のピン（白い縁の四角）とは、丸と縁の色で見分ける。
 * ここではカメラの印だけを作り、写真は `showSpotPhoto` が入れる
 */
export function spotPinBody(): HTMLElement {
    const el = document.createElement("span");
    el.className = "spot-map-pin";
    el.insertAdjacentHTML("beforeend", SPOT_CAMERA_SVG);
    return el;
}

/**
 * 観光スポットのピンに写真（小さい版）を入れる。**見えている範囲に入ったピンにだけ呼ぶ**——印は画面の外にも立てるので、
 * 全部で読むと地図を止めるたびに見えていない写真まで取りに行く。`loading="lazy"` は画面の近くも読むので当てにしない。
 * 1つのピンで1回だけ（読めなかった写真を、描き直すたびに取り直さない）
 */
export function showSpotPhoto(el: HTMLElement, spot: Pick<SpotPin, "slug" | "thumb">): void {
    if (!spot.thumb || el.dataset.photo) return;
    el.dataset.photo = "1";
    el.replaceChildren();
    el.classList.add("has-photo");
    const img = document.createElement("img");
    img.className = "spot-map-pin__img";
    img.loading = "lazy";
    img.decoding = "async";
    img.alt = "";           // 名前は外枠の `aria-label` が持つ
    img.width = SPOT_PHOTO_PX;
    img.height = SPOT_PHOTO_PX;
    img.draggable = false;
    img.addEventListener("error", () => { img.remove(); el.classList.remove("has-photo"); el.insertAdjacentHTML("beforeend", SPOT_CAMERA_SVG); }, { once: true });
    img.src = spotRowThumbPath(spot.slug);
    el.appendChild(img);
}

/** 観光スポットの束の中身（白地に真鍮の縁、墨の数字） */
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
