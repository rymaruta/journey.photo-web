/**
 * **地図の描き手の決まり**（札 journey.photo-ios#798・2026-12-02 owner「Web でも Apple の地図（MapKit JS）を使う」）。
 *
 * 地図は2つの描き手のどちらかで描く:
 *   - `mapkit`   … Apple の地図（MapKit JS）。アプリの地図と同じ見た目。トークンの口（`GET /mapkit/token`）がトークンを出した日だけ
 *   - `maplibre` … 予備の地図（MapLibre GL JS と OpenFreeMap のベクターの地図・鍵も費用も要らない）。トークンが取れない・
 *                  上限に届いた日・MapKit JS が読めない・途中で Apple に断られたとき
 *
 * 画面（`app/components/PhotoMap.tsx`）は**この決まりだけ**を使う。ピンの形・束ね方・操作のボタン・シートは
 * どちらで描いても同じ（ピンは画面が作った DOM をそのまま渡す）。描き手が替わっても見ている場所と広げ具合は保つ
 * （`getView` → 新しい描き手の `initial`）。
 *
 * ズームはどちらも **256px のタイルの物差し**（`lib/utils/mapClusters.ts` の冒頭）で受け渡す。
 */

import type { MapBounds } from "../utils/mapFilter";
import type { MapView } from "../utils/mapView";

export type EngineKind = "mapkit" | "maplibre";

/** 地図に立てる印1つ。`el` は画面が作った DOM（文字列の HTML は渡さない） */
export type MarkerSpec = {
    /** 描き直しても同じ印なら同じ鍵（同じ鍵の印は DOM を作り直さない） */
    key: string;
    lat: number;
    lng: number;
    el: HTMLElement;
    /** 座標を指す所。`bottom` は下端の真ん中、`center` は真ん中 */
    anchor: "bottom" | "center";
    /** 重なり順（大きいほど手前） */
    z: number;
    /**
     * 印どうしが重なったときに残す順（Apple の地図だけ。予備の地図は重ねて出す）。`required` は必ず出す。
     * 低いものは、重なっている間だけ Apple の地図が隠す（寄れば出る）
     */
    priority: "required" | "high" | "normal" | "low";
    /** 押された（無ければ押せない印＝現在地の点） */
    onActivate?: () => void;
};

/** 最初に見せる所。`view` が無ければ `bounds` に合わせる */
export type InitialView = { view: MapView } | { bounds: MapBounds; padding: number; maxZoom: number };

export type EngineEvents = {
    /** 動き終わった（印を立て直す・控えを書く・一覧の並びを直す） */
    onMoveEnd: () => void;
    /** 人が動かし始めた（指・ホイール・キー。プログラムで動かしたときは呼ばない） */
    onUserMoveStart: () => void;
    /** 地図の余白（印でない所）を押した */
    onEmptyTap: () => void;
    /** 途中で描けなくなった（Apple に断られた・トークンが切れて取り直せない）。画面は予備の描き手に替える */
    onFatal: () => void;
};

export type EngineOptions = {
    initial: InitialView;
    locale: "ja" | "en";
    reduceMotion: boolean;
    minZoom: number;
    maxZoom: number;
    /** 作るときの下の覆い（px・`setBottomInset`） */
    bottomInset?: number;
    events: EngineEvents;
};

export interface MapEngine {
    readonly kind: EngineKind;
    getView(): MapView;
    getBounds(): MapBounds;
    setView(view: MapView): void;
    fitBounds(bounds: MapBounds, opts: { padding: number; maxZoom: number }): void;
    zoomBy(delta: 1 | -1): void;
    /** 印を全部入れ替える（同じ鍵の印は動かすだけ） */
    setMarkers(markers: readonly MarkerSpec[]): void;
    /** 地名の言葉を替える（地図は作り直さない） */
    setLocale(locale: "ja" | "en"): void;
    /** 枠の大きさが変わった */
    resize(): void;
    /**
     * 枠の下で、ほかの物（下のタブ、押したピンのシート）に覆われている高さ（px）。見ている所と範囲は残りの見える所で数え、
     * 出所の表示（Apple のロゴと「リーガル」）もその上に出す（利用の決まり）。中心は変えない
     */
    setBottomInset(px: number): void;
    destroy(): void;
}

/** 印の DOM に付ける目印。余白を押したかどうかの見分けに使う（`closest`） */
export const MARKER_ATTR = "data-map-marker";

/** 押したものが印の中か */
export function isOnMarker(target: EventTarget | null | undefined): boolean {
    const el = target as Element | null | undefined;
    return typeof el?.closest === "function" && !!el.closest(`[${MARKER_ATTR}]`);
}
