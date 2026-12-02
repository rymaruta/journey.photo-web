/**
 * Apple の地図（MapKit JS）で描く（`engine.ts` の決まり）。
 *
 * 見た目はアプリ（iOS の MapKit）に合わせる: 暗い表示・日本語の地名・回さない。Apple の著作の表示とロゴは
 * **隠さない・変えない**（利用の決まり。`app/globals.css` は `.mk-` の部品に触らない・試験で守る）。
 * Apple の操作の部品（ズーム・方位・地図の種類・現在地）は出さず、画面の自前のボタンを使う（予備の地図と同じ操作）。
 *
 * 🔴 **`new mapkit.Map` は描き手1つにつき1回**（地図の表示1回＝トークン1回・`mapkitToken.ts`）。
 */

import type { EngineOptions, MapEngine, MarkerSpec } from "./engine";
import { isOnMarker } from "./engine";
import type { MapkitGlobal } from "./mapkitLoader";
import { onMapkitFatal } from "./mapkitLoader";
import { fitView, regionForView, viewForRegion, type Region } from "./viewMath";
import { normalizeBounds, type MapBounds } from "../utils/mapFilter";
import type { MapView } from "../utils/mapView";

/* eslint-disable @typescript-eslint/no-explicit-any */
export function createMapkitEngine(mk: MapkitGlobal, container: HTMLElement, opts: EngineOptions): MapEngine {
    const size = () => ({ width: container.clientWidth || 1, height: container.clientHeight || 1 });
    const clampZoom = (z: number) => Math.max(opts.minZoom, Math.min(opts.maxZoom, z));
    const toRegion = (r: Region) => new mk.CoordinateRegion(new mk.Coordinate(r.lat, r.lng), new mk.CoordinateSpan(r.latDelta, r.lngDelta));
    const startView: MapView = "view" in opts.initial
        ? opts.initial.view
        : fitView(opts.initial.bounds, size(), { padding: opts.initial.padding, maxZoom: opts.initial.maxZoom, minZoom: opts.minZoom });

    const hidden = mk.FeatureVisibility.Hidden;
    const map = new mk.Map(container, {
        colorScheme: mk.Map.ColorSchemes?.Dark ?? "dark",
        isRotationEnabled: false,
        showsCompass: hidden,
        showsZoomControl: false,
        showsMapTypeControl: false,
        showsUserLocationControl: false,
        showsUserLocation: false,
        showsScale: hidden,
        region: toRegion(regionForView({ ...startView, zoom: clampZoom(startView.zoom) }, size())),
    });

    let destroyed = false;
    let lastZoom = startView.zoom;
    /**
     * プログラムで動かしている数（人の操作と分ける）。同じ所へ動かすと Apple の地図は知らせを出さないので、
     * 数が残ったままにならないよう、動かしてから 2 秒で 0 に戻す
     */
    let programmatic = 0;
    let programmaticTimer: ReturnType<typeof setTimeout> | null = null;
    const annotations = new Map<string, { a: any; spec: MarkerSpec }>();
    const byAnnotation = new Map<any, MarkerSpec>();

    const view = (): MapView => {
        const r = map.region;
        return viewForRegion({ lat: r.center.latitude, lng: r.center.longitude, latDelta: r.span.latitudeDelta, lngDelta: r.span.longitudeDelta }, size());
    };
    const go = (v: MapView) => {
        programmatic++;
        if (programmaticTimer) clearTimeout(programmaticTimer);
        programmaticTimer = setTimeout(() => { programmatic = 0; }, 2000);
        map.setRegionAnimated(toRegion(regionForView({ ...v, zoom: clampZoom(v.zoom) }, size())), !opts.reduceMotion);
    };

    const onStart = () => { if (programmatic === 0) opts.events.onUserMoveStart(); };
    const onEnd = () => {
        if (programmatic > 0) programmatic--;
        opts.events.onMoveEnd();
        const z = view().zoom;
        if (Math.abs(z - lastZoom) > 0.01) { lastZoom = z; opts.events.onZoomEnd(); }
    };
    // 印を押した: Apple の地図は印を「選ぶ」ので、こちらの押した扱いにして、すぐ選びを外す（続けて押せるように）
    const onSelect = (e: any) => {
        const spec = byAnnotation.get(e?.annotation);
        if (!spec) return;
        spec.onActivate?.();
        map.selectedAnnotation = null;
    };
    const onTap = (e: any) => {
        const target = e?.domEvents?.[0]?.target;
        if (!isOnMarker(target)) opts.events.onEmptyTap();
    };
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
                const h = spec.el.offsetHeight || Number.parseFloat(spec.el.style.height) || 0;
                const a = new mk.Annotation(new mk.Coordinate(spec.lat, spec.lng), () => spec.el, {
                    calloutEnabled: false,
                    enabled: !!spec.onActivate,
                    // 既定は下端の真ん中が座標。`center` の印は高さの半分だけ下げる
                    anchorOffset: new DOMPoint(0, spec.anchor === "center" ? h / 2 : 0),
                    // Apple の地図が重なった印を勝手に隠さない（1000 は「必ず出す」。束ねるのはこちら）
                    displayPriority: 1000,
                });
                annotations.set(spec.key, { a, spec });
                byAnnotation.set(a, spec);
                fresh.push(a);
            }
            if (fresh.length) map.addAnnotations(fresh);
        },
        setLocale(locale) {
            (mk as { language: string }).language = locale;
        },
        resize() {
            // Apple の地図は枠の大きさの変化を自分で拾う
        },
        destroy() {
            destroyed = true;
            if (programmaticTimer) clearTimeout(programmaticTimer);
            offFatal();
            map.removeEventListener("region-change-start", onStart);
            map.removeEventListener("region-change-end", onEnd);
            map.removeEventListener("select", onSelect);
            map.removeEventListener("single-tap", onTap);
            map.destroy();
        },
    };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
