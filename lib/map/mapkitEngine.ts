/**
 * Apple の地図（MapKit JS）で描く（`engine.ts` の決まり）。
 *
 * 見た目はアプリ（iOS の MapKit）に合わせる: 暗い表示・日本語の地名・回さない。Apple の著作の表示とロゴは
 * **隠さない・変えない**（利用の決まり。`app/globals.css` は `.mk-` の部品に触らない・試験で守る）。
 * Apple の操作の部品（ズーム・方位・地図の種類・現在地）は出さず、画面の自前のボタンを使う（予備の地図と同じ操作）。
 *
 * 🔴 **`new mapkit.Map` は描き手1つにつき1回**（地図の表示1回＝トークン1回・`mapkitToken.ts`）。
 *
 * 2026-12-02 判断（本番の画面写真で見つかったもの・札 journey.photo-ios#798）:
 *   - 地図は `colorScheme: Dark`・`mapType: Standard`（iOS のアプリの地図と同じ）。店などの印は出さない
 *     （`PointOfInterestFilter.excludingAllCategories`。写真とスポットの印が主役）。日本全体くらいまで引くと、
 *     暗い表示でも陸は緑・海は青の絵になる（Apple の地図の作り・iOS も同じ。東京まで寄ると暗い灰色の街の地図）
 *   - **Apple のロゴと「リーガル」の上に印を載せない**（利用の決まり・ロゴと法律の表示は見えていること）。
 *     Apple の地図は印をロゴより手前に描くので、左下のロゴの場所（`LEGAL_ZONE`）にかかる印は、かかっている間だけ隠す
 *   - **人が動かしたときだけ「動かし始めた」と知らせる。** Apple の地図は作った直後や、こちらが動かしたときにも
 *     `region-change-start` を出すので、指・ホイール・キーの入力があったかで見分ける（開いたときから「このエリアを
 *     検索」が出ていた）
 *   - 印どうしの重なりは `collisionMode: Circle` と `displayPriority`（写真 ＞ 観光スポット ＞ スポットの束）で減らす。
 *     束ねはこちら（`mapClusters.ts`）で済ませているので、Apple の `clusteringIdentifier` は使わない
 *     （使うと、こちらの束と Apple の束が二重になり、数の丸が2種類出る）
 */

/**
 * Apple のロゴと「リーガル」が出る場所（地図の左下・CSS px）。本番の 1280px と 390px の画面で測った大きさに余白を足した
 * （「マップ」のロゴ＋「リーガル」で幅 約 115・高さ 約 22）。Apple は形を公開していないので、少し広めに取る
 */
export const LEGAL_ZONE = { width: 140, height: 34 };
/** 印の残す順 → Apple の地図の `displayPriority`（Required 1000・High 750・Low 250） */
const PRIORITY = { required: 1000, high: 750, normal: 500, low: 250 } as const;
/** 人の入力のあと、この間に始まった動きは人の操作とみなす（ホイール・キーは押しっぱなしにならないので） */
const USER_INPUT_WINDOW_MS = 800;

import type { EngineOptions, MapEngine, MarkerSpec } from "./engine";
import { isOnMarker } from "./engine";
import type { MapkitGlobal } from "./mapkitLoader";
import { onMapkitFatal } from "./mapkitLoader";
import { fitView, regionForView, viewForRegion, type Region } from "./viewMath";
import { normalizeBounds, type MapBounds } from "../utils/mapFilter";
import type { MapView } from "../utils/mapView";

/* eslint-disable @typescript-eslint/no-explicit-any */
export function createMapkitEngine(mk: MapkitGlobal, container: HTMLElement, opts: EngineOptions): MapEngine {
    let inset = Math.max(0, opts.bottomInset ?? 0);
    // Apple の地図の範囲（`region`）は、余白（`padding`）を引いた所の範囲（本番の 5.81.72 で測った・2026-12-27）
    const size = () => ({ width: container.clientWidth || 1, height: Math.max(1, container.clientHeight - inset) });
    const clampZoom = (z: number) => Math.max(opts.minZoom, Math.min(opts.maxZoom, z));
    const toRegion = (r: Region) => new mk.CoordinateRegion(new mk.Coordinate(r.lat, r.lng), new mk.CoordinateSpan(r.latDelta, r.lngDelta));
    const startView: MapView = "view" in opts.initial
        ? opts.initial.view
        : fitView(opts.initial.bounds, size(), { padding: opts.initial.padding, maxZoom: opts.initial.maxZoom, minZoom: opts.minZoom });

    const hidden = mk.FeatureVisibility.Hidden;
    const map = new mk.Map(container, {
        colorScheme: mk.Map.ColorSchemes?.Dark ?? "dark",
        mapType: mk.Map.MapTypes?.Standard ?? "standard",
        pointOfInterestFilter: mk.PointOfInterestFilter?.excludingAllCategories,
        isRotationEnabled: false,
        showsCompass: hidden,
        showsZoomControl: false,
        showsMapTypeControl: false,
        showsUserLocationControl: false,
        showsUserLocation: false,
        showsScale: hidden,
        padding: new mk.Padding(0, 0, inset, 0),
        region: toRegion(regionForView({ ...startView, zoom: clampZoom(startView.zoom) }, size())),
    });

    // 作るときの指定が効かない版があっても暗い表示にする（後から入れ直す）
    map.colorScheme = mk.Map.ColorSchemes?.Dark ?? "dark";

    let destroyed = false;
    /** 人の入力（指・ホイール・キー）。押している間と、最後の入力から少しの間は「人が動かした」とみなす */
    let pointerDown = false;
    let lastInputAt = -Infinity;
    const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
    const onPointerDown = () => { pointerDown = true; lastInputAt = now(); };
    const onPointerUp = () => { pointerDown = false; lastInputAt = now(); };
    const onInput = () => { lastInputAt = now(); };
    const onKey = (e: KeyboardEvent) => { if (!isOnMarker(e.target)) lastInputAt = now(); };
    container.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    container.addEventListener("touchstart", onPointerDown, { capture: true, passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("touchend", onPointerUp, { passive: true });
    container.addEventListener("wheel", onInput, { capture: true, passive: true });
    container.addEventListener("keydown", onKey, { capture: true });
    const userIsMoving = () => pointerDown || now() - lastInputAt < USER_INPUT_WINDOW_MS;
    const annotations = new Map<string, { a: any; spec: MarkerSpec }>();
    const byAnnotation = new Map<any, MarkerSpec>();

    const view = (): MapView => {
        const r = map.region;
        return viewForRegion({ lat: r.center.latitude, lng: r.center.longitude, latDelta: r.span.latitudeDelta, lngDelta: r.span.longitudeDelta }, size());
    };
    /** こちらが動かし始めた（`region-change-end` まで） */
    let going = false;
    const go = (v: MapView) => {
        going = true;
        map.setRegionAnimated(toRegion(regionForView({ ...v, zoom: clampZoom(v.zoom) }, size())), !opts.reduceMotion);
    };

    /**
     * ロゴの場所にかかる印を隠す（動き終わるたび・印を入れ替えるたび・作った直後）。
     *
     * 2026-12-02 判断（本番の 1280px で「リーガル」の上に束が残っていた）: **印の要素そのものを `visibility: hidden` にする。**
     * 最初は Apple の `annotation.visible = false` で隠していたが、自前の要素を渡した印（`new Annotation(座標, () => 要素)`）には
     * 効かない（MapKit JS 5.81.72 の本番の頁で、`visible` は false になるが要素は出たままだった・Playwright で確かめた）。
     * 隠した印は Tab でも届かない（visibility: hidden は読み上げと Tab の順から外れる）。地図を動かして外れたら戻す
     */
    const keepLegalClear = () => {
        const rect = container.getBoundingClientRect();
        // `convertCoordinateToPointOnPage` は頁の座標（送った分を含む）。枠の位置もそろえる
        const left = rect.left + (typeof window !== "undefined" ? window.scrollX : 0);
        const top = rect.top + (typeof window !== "undefined" ? window.scrollY : 0);
        const zoneTop = rect.height - inset - LEGAL_ZONE.height;
        // 🔴 **先に全部を測り、そのあとでまとめて書く**（2026-12-13 判断）。測る・書くを1件ずつ交互にすると、
        // 書いたあとの測りのたびに頁の組み直しが走り、印の数だけ画面が止まる（印が多いと数秒）。
        // 大きさは印に書いてある px を先に使う（`markerShell` が付ける。測らずに済む）
        const hide: [HTMLElement, boolean][] = [];
        for (const { spec } of annotations.values()) {
            let p: { x: number; y: number };
            try {
                p = map.convertCoordinateToPointOnPage(new mk.Coordinate(spec.lat, spec.lng));
            } catch {
                continue;
            }
            const w = Number.parseFloat(spec.el.style.width) || spec.el.offsetWidth || 0;
            const h = Number.parseFloat(spec.el.style.height) || spec.el.offsetHeight || 0;
            const x = p.x - left;
            // 写真の束は、枠の下に枚数の札が出る（`data-below`・`mapPins.ts`）
            const bottom = (p.y - top) + (spec.anchor === "center" ? h / 2 : 0) + (Number(spec.el.dataset.below) || 0);
            hide.push([spec.el, x - w / 2 < LEGAL_ZONE.width && bottom > zoneTop]);
        }
        for (const [el, overLegal] of hide) {
            const v = overLegal ? "hidden" : "";
            if (el.style.visibility !== v) el.style.visibility = v;
        }
    };

    /**
     * **最初の絵が描き終わるまで、印の写しを同じ場所に先に出す**（2026-12-28 owner「もっと早くならないの？」）。
     *
     * Apple の地図は、渡した印を、最初の絵を描き終える（`complete`）まで画面に出さない（電話で数秒待つことがある）。
     * 出すのは印の要素の写しで、Apple の部品には触らない。`complete` が来たら外す。動いている間は出さない。
     * ロゴの場所と、残す順の高い印に重なる所には出さない（本物の並びとそろえる）。
     * **写しは指を受けない**（印の上から始めた動かす・つまむ操作も、下の地図へ届くように）。押した所は `onEarlyClick` が見分ける
     */
    let early: HTMLElement | null = document.createElement("div");
    let earlyTimer: ReturnType<typeof setTimeout> | undefined;
    let earlyFrame = 0;
    let earlyTapAt = -Infinity;
    let moving = false;
    let shown: { x: number; y: number; w: number; h: number; z: number; key: string }[] = [];
    /** 元の印が変わっていなければ、同じ写しを使い回す（写真を読み直して、ちらつかせない） */
    const copies = new WeakMap<HTMLElement, { html: string; copy: HTMLElement }>();
    early.dataset.earlyMarkers = "";
    early.setAttribute("aria-hidden", "true");
    early.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:1";
    container.appendChild(early);
    const placeEarly = () => {
        if (!early || moving) return;
        const rect = container.getBoundingClientRect();
        shown = [];
        const nodes: HTMLElement[] = [];
        const specs = [...annotations.values()].map((v) => v.spec).sort((a, b) => PRIORITY[b.priority] - PRIORITY[a.priority] || b.lat - a.lat);
        for (const spec of specs) {
            let p: { x: number; y: number };
            try {
                p = map.convertCoordinateToPointOnPage(new mk.Coordinate(spec.lat, spec.lng));
            } catch {
                continue;
            }
            const w = Number.parseFloat(spec.el.style.width) || 0;
            const h = Number.parseFloat(spec.el.style.height) || 0;
            const x = p.x - rect.left - window.scrollX;
            const y = p.y - rect.top - window.scrollY - (spec.anchor === "center" ? 0 : h / 2);
            const bottom = y + h / 2 + (Number(spec.el.dataset.below) || 0);
            if (x - w / 2 < LEGAL_ZONE.width && bottom > rect.height - inset - LEGAL_ZONE.height) continue;
            if (spec.priority !== "required" && shown.some((k) => Math.hypot(k.x - x, k.y - y) < ((k.w + w) / 2) * 0.8)) continue;
            shown.push({ x, y, w, h, z: spec.z, key: spec.key });
            const html = spec.el.outerHTML;
            let had = copies.get(spec.el);
            if (had?.html !== html) {
                had = { html, copy: spec.el.cloneNode(true) as HTMLElement };
                had.copy.removeAttribute("tabindex");
                copies.set(spec.el, had);
            }
            Object.assign(had.copy.style, {
                position: "absolute", left: `${x - w / 2}px`, top: `${y - h / 2}px`, zIndex: String(spec.z), visibility: "", pointerEvents: "none",
            });
            nodes.push(had.copy);
        }
        if (nodes.length !== early.children.length || nodes.some((n, k) => early?.children[k] !== n)) early.replaceChildren(...nodes);
        early.style.display = "";
    };
    /** 同じ間に何度頼まれても、描くのは1回 */
    const queueEarly = () => {
        if (!early || earlyFrame) return;
        earlyFrame = requestAnimationFrame(() => { earlyFrame = 0; placeEarly(); });
    };
    // 選んだ印は、画面（`PhotoMap`）が元の要素の class だけを変える。写しにも移す
    const watchEarly = typeof MutationObserver === "function" ? new MutationObserver(queueEarly) : null;
    /** 写しの上を押した。いちばん手前の印を動かす（すぐあとに来る「余白を押した」は数えない） */
    const onEarlyClick = (e: MouseEvent) => {
        if (!early || moving) return;
        const rect = container.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const hit = shown.filter((k) => Math.abs(k.x - x) <= k.w / 2 && Math.abs(k.y - y) <= k.h / 2 && annotations.get(k.key)?.spec.onActivate)
            .sort((a, b) => b.z - a.z)[0];
        if (!hit) return;
        earlyTapAt = now();
        annotations.get(hit.key)?.spec.onActivate?.();
    };
    container.addEventListener("click", onEarlyClick);
    const dropEarly = () => {
        cancelAnimationFrame(earlyFrame);
        clearTimeout(stillTimer);
        watchEarly?.disconnect();
        container.removeEventListener("click", onEarlyClick);
        early?.remove();
        early = null;
    };
    // 本物が出そろってから外す（少し重ねて、消える間を作らない）
    const onComplete = () => { earlyTimer ??= setTimeout(dropEarly, 300); };
    map.addEventListener("complete", onComplete);

    /** 「終わった」が来ないまま地図が止まっていたら（作った直後に触った）、印を出し直す */
    let stillTimer: ReturnType<typeof setTimeout> | undefined;
    const watchStill = (last?: string) => {
        clearTimeout(stillTimer);
        stillTimer = setTimeout(() => {
            if (!early || !moving) return;
            const at = JSON.stringify(view());
            if (pointerDown || at !== last) { watchStill(at); return; }
            moving = false;
            going = false;
            queueEarly();
        }, 200);
    };
    const onStart = () => {
        // 🔴 作った直後にも「動き始めた」だけが来て、最初の絵が出るまで「終わった」が来ない（本物で測った）。それは数えない
        if (going || userIsMoving()) {
            moving = true;
            if (early) {
                early.style.display = "none";
                watchStill();
            }
        }
        if (userIsMoving()) opts.events.onUserMoveStart();
    };
    const onEnd = () => {
        moving = false;
        going = false;
        opts.events.onMoveEnd();
        keepLegalClear();
        queueEarly();
    };
    // 印を押した: Apple の地図は印を「選ぶ」ので、こちらの押した扱いにして、すぐ選びを外す（続けて押せるように）
    const onSelect = (e: any) => {
        const spec = byAnnotation.get(e?.annotation);
        if (!spec) return;
        if (now() - earlyTapAt > USER_INPUT_WINDOW_MS) spec.onActivate?.();
        map.selectedAnnotation = null;
    };
    const onTap = (e: any) => {
        const target = e?.domEvents?.[0]?.target;
        if (!isOnMarker(target) && now() - earlyTapAt > USER_INPUT_WINDOW_MS) opts.events.onEmptyTap();
    };
    // 作った直後は、枠の大きさが決まりきる前に印を入れることがある。少しあとにもう一度見る
    const settleTimer = setTimeout(() => { keepLegalClear(); queueEarly(); }, 500);
    map.addEventListener("region-change-start", onStart);
    map.addEventListener("region-change-end", onEnd);
    map.addEventListener("select", onSelect);
    map.addEventListener("single-tap", onTap);
    const offFatal = onMapkitFatal(() => { if (!destroyed) opts.events.onFatal(); });

    return {
        kind: "mapkit",
        getView: view,
        getBounds(): MapBounds {
            const r = map.region;
            const half = r.span.longitudeDelta / 2;
            return normalizeBounds({
                south: r.center.latitude - r.span.latitudeDelta / 2, north: r.center.latitude + r.span.latitudeDelta / 2,
                west: r.center.longitude - half, east: r.center.longitude + half,
            });
        },
        setView: go,
        fitBounds(b, o) {
            go(fitView(b, size(), { padding: o.padding, maxZoom: o.maxZoom, minZoom: opts.minZoom }));
        },
        zoomBy(delta) {
            const v = view();
            go({ ...v, zoom: v.zoom + delta });
        },
        setMarkers(markers) {
            const next = new Set(markers.map((m) => m.key));
            const gone = [...annotations.entries()].filter(([k]) => !next.has(k));
            if (gone.length) {
                map.removeAnnotations(gone.map(([, v]) => v.a));
                for (const [k, v] of gone) { annotations.delete(k); byAnnotation.delete(v.a); }
            }
            const fresh: any[] = [];
            for (const spec of markers) {
                const had = annotations.get(spec.key);
                if (had && had.spec.el === spec.el) {
                    had.a.coordinate = new mk.Coordinate(spec.lat, spec.lng);
                    byAnnotation.set(had.a, spec);
                    had.spec = spec;
                    continue;
                }
                if (had) { map.removeAnnotation(had.a); byAnnotation.delete(had.a); }
                spec.el.style.zIndex = String(spec.z);
                const h = Number.parseFloat(spec.el.style.height) || spec.el.offsetHeight || 0;
                const a = new mk.Annotation(new mk.Coordinate(spec.lat, spec.lng), () => spec.el, {
                    calloutEnabled: false,
                    enabled: !!spec.onActivate,
                    // 既定は下端の真ん中が座標。`center` の印は高さの半分だけ下げる。🔴 **正の値は上へ動く**
                    // （正で渡していて、束の印が高さ1つぶん北へずれていた・本物の地図で測った・2026-12-28）
                    anchorOffset: new DOMPoint(0, spec.anchor === "center" ? -h / 2 : 0),
                    // 重なったら、残す順の低い方を Apple の地図が隠す（寄れば出る）
                    displayPriority: PRIORITY[spec.priority],
                    collisionMode: mk.Annotation?.CollisionMode?.Circle ?? "circle",
                });
                annotations.set(spec.key, { a, spec });
                if (early) watchEarly?.observe(spec.el, { subtree: true, attributes: true, attributeFilter: ["class"] });
                byAnnotation.set(a, spec);
                fresh.push(a);
            }
            if (fresh.length) map.addAnnotations(fresh);
            keepLegalClear();
            queueEarly();
        },
        setLocale(locale) {
            (mk as { language: string }).language = locale;
        },
        setBottomInset(px) {
            const next = Math.max(0, Math.round(px));
            if (next === inset) return;
            inset = next;
            map.padding = new mk.Padding(0, 0, inset, 0);
            keepLegalClear();
            queueEarly();
        },
        resize() {
            // Apple の地図は枠の大きさの変化を自分で拾う
        },
        destroy() {
            destroyed = true;
            clearTimeout(settleTimer);
            clearTimeout(earlyTimer);
            dropEarly();
            map.removeEventListener("complete", onComplete);
            offFatal();
            container.removeEventListener("pointerdown", onPointerDown, { capture: true });
            container.removeEventListener("touchstart", onPointerDown, { capture: true });
            window.removeEventListener("pointerup", onPointerUp);
            window.removeEventListener("touchend", onPointerUp);
            container.removeEventListener("wheel", onInput, { capture: true });
            container.removeEventListener("keydown", onKey, { capture: true });
            map.removeEventListener("region-change-start", onStart);
            map.removeEventListener("region-change-end", onEnd);
            map.removeEventListener("select", onSelect);
            map.removeEventListener("single-tap", onTap);
            map.destroy();
        },
    };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
