"use client";

// app/today/TodayHub.tsx
//
// **「現在地で調べる」**（/today）。ボタンを押したときだけ位置を聞く。
//
// ## 約束（頁にも書いてある。見張りは `app/today/__tests__/hub.test.tsx`）
//
//   - `navigator.geolocation` は**ボタンを押したときだけ**呼ぶ（開いただけでは聞かない）
//   - 座標はこのコンポーネントの state の中だけ。サーバーにも GA4 にも送らず、保存せず、URL にも入れない
//   - 近くのスポットの索引（`/app/data/nearby.json`）は**ボタンを押して位置が取れたあと**にだけ読む。
//     読む URL に座標は付かない（全員同じ静的ファイルで、近い順の並べ替えは端末の中）
//   - 断られた・取れない・日本の外のときは、理由と「県を選ぶ」（頁の下の47県へ送る）を出す
//
// 結果の場所には、押す前から「今日の光」の札を置く（2026-12-26 の板 Today_hub）。取っている間は骨組み、取れたら同じ場所に値。
// 電話は上から順に、PC は札が右の列、近くの一覧が左の列
//
// 計測（`track`）は使わない。このファイルは `lib/utils/analytics` を import しない（試験が見る）。

import React from "react";
import Link from "next/link";
import { MapPinIcon } from "@heroicons/react/24/outline";
import { prefectureBySlug } from "@/lib/data/prefectures";
import { ROUTES } from "@/lib/routes";
import { inJapan, isNearbyRows, nearestSpots, type NearbyHit } from "@/lib/utils/todayLight";
import { BTN_FILL } from "@/app/components/buttonStyles";
import { OFFLINE_TITLE, RetryButton } from "@/app/components/StateViews";
import SectionHead from "@/app/components/SectionHead";
import { useOffline } from "@/lib/hooks/useOffline";
import JumpLink from "./JumpLink";
import NearbyList from "./NearbyList";
import TodayLightPanel, { CardHead, CARD_TITLE, NoScript } from "./TodayLightPanel";
import TodayNote from "./TodayNote";
import { CARD, LINE_BTN, MAIN_BTN, PREF_LIST_ID, hourDot } from "./todayShape";

/** 近くのスポットの索引。全員同じ静的ファイル（`app/app/data/nearby.json/route.ts`） */
export const NEARBY_INDEX_URL = "/app/data/nearby.json";
const SHOW = 12;
/** 近いスポットでもこれより遠いなら、日本の外にいると見なす（日本の外枠は粗い四角で、ソウルなども入る） */
const FAR_KM = 200;

type Coords = { lat: number; lng: number };
type Trouble = "denied" | "unavailable" | "timeout" | "unsupported" | "outside";
type State =
    | { kind: "idle" }
    | { kind: "locating" }
    | { kind: "trouble"; reason: Trouble }
    | { kind: "done"; coords: Coords; hits: NearbyHit[] | null };

const PICK = "県を選ぶと、県庁所在地の市付近の値を見られます。";
const TROUBLE: Record<Trouble, { title: string; note: string }> = {
    denied: { title: "位置情報の利用が許可されませんでした", note: PICK },
    unavailable: { title: "現在地を取得できませんでした", note: PICK },
    timeout: { title: "現在地の取得に時間がかかりすぎました", note: "上のボタンでもう一度試すか、県を選んでください。" },
    unsupported: { title: "このブラウザでは現在地を使えません", note: PICK },
    outside: { title: "日本国内の位置ではないようです", note: "このページは、日本国内の場所を日本時間で扱います。県を選ぶと、その県の値を見られます。" },
};

/** 位置が取れたあとにだけ索引を読む。URL に座標は付かない。読めなければ null */
async function loadNearby(coords: Coords): Promise<NearbyHit[] | null> {
    try {
        const res = await fetch(NEARBY_INDEX_URL);
        const rows: unknown = res.ok ? await res.json() : null;
        if (!isNearbyRows(rows)) return null;
        const hits = nearestSpots(rows, coords, SHOW);
        return hits.length > 0 ? hits : null;
    } catch {
        return null;
    }
}

/** `children` は頁の題と導入文（サーバーで描いたもの） */
export default function TodayHub({ children }: { children?: React.ReactNode }) {
    const [state, setState] = React.useState<State>({ kind: "idle" });
    const alive = React.useRef(true);
    const heading = React.useRef<HTMLHeadingElement>(null);
    React.useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; };
    }, []);

    /** 近くの一覧まで揃ったら出す。いちばん近い所が遠すぎれば、日本の外と見なす */
    const show = async (coords: Coords) => {
        const hits = await loadNearby(coords);
        if (!alive.current) return;
        setState(hits && hits[0].km > FAR_KM ? { kind: "trouble", reason: "outside" } : { kind: "done", coords, hits });
    };

    const busy = state.kind === "locating";
    const locate = () => {
        if (busy) return;
        if (typeof navigator === "undefined" || !navigator.geolocation) {
            setState({ kind: "trouble", reason: "unsupported" });
            return;
        }
        setState({ kind: "locating" });
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                if (!alive.current) return;
                const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                if (inJapan(coords)) void show(coords);
                else setState({ kind: "trouble", reason: "outside" });
            },
            (err) => {
                if (!alive.current) return;
                setState({ kind: "trouble", reason: err.code === 1 ? "denied" : err.code === 3 ? "timeout" : "unavailable" });
            },
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
        );
    };

    // 値が出たら、札の見出しへフォーカスを移し、札が画面に収まっていなければそこまで送る（押したあとに結果を探させない）
    const done = state.kind === "done";
    React.useEffect(() => {
        if (!done) return;
        const el = heading.current;
        if (!el) return;
        el.focus({ preventScroll: true });
        const card = el.closest("[data-ready]")?.getBoundingClientRect();
        if (card && (card.top < 0 || card.bottom > window.innerHeight)) el.scrollIntoView?.({ block: "start" });
    }, [done]);

    return (
        <div data-testid="today-hub" className="lg:grid lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:gap-x-16">
            <section aria-labelledby="today-here-heading" className="min-w-0">
                {children}
                {/* 見出しはすぐ下のボタンと同じ言葉なので、読み上げにだけ残す */}
                <h2 id="today-here-heading" className="sr-only">現在地で調べる</h2>
                <button type="button" onClick={locate} aria-disabled={busy || undefined} aria-describedby="today-privacy" data-testid="today-locate"
                        className={`${BTN_FILL} ${MAIN_BTN} mt-4 lg:mt-6`} style={{ touchAction: "manipulation" }}>
                    <MapPinIcon aria-hidden="true" className="h-5 w-5" />
                    {busy ? "現在地を取得しています" : "現在地で調べる"}
                </button>
                <p id="today-privacy" className="m-0 mt-3 text-sm text-text-2 lg:max-w-[480px]">
                    位置情報は、このボタンを押したときだけ、お使いのブラウザの中で使います。サーバーにもアクセス解析にも送らず、保存もしません。
                </p>
                <div role="status">
                    {state.kind === "trouble" && (
                        <TodayNote {...TROUBLE[state.reason]} className="mt-4" testId={state.reason === "outside" ? "today-outside" : "today-error"}>
                            <JumpLink to={PREF_LIST_ID} look="line">県を選ぶ</JumpLink>
                        </TodayNote>
                    )}
                </div>
            </section>

            <div className="mt-6 min-w-0 self-start lg:sticky lg:top-24 lg:row-span-2 lg:mt-0" data-testid={done ? "today-result" : undefined}>
                {busy || done ? (
                    <TodayLightPanel coords={done ? state.coords : null} heading="現在地の今日の光" headingRef={heading} busyLabel="読み込み中"
                                     fallback="近くの観光スポットは、そのまま見られます。" testId="today-here" />
                ) : <Preview />}
            </div>

            {done && (
                <section aria-labelledby="today-near-heading" className="mt-10 min-w-0">
                    <SectionHead id="today-near-heading" eyebrow="現在地の近く" title="近くの観光スポット" className="mb-4" />
                    {state.hits ? <Nearby hits={state.hits} /> : <NearbyFailed onRetry={() => show(state.coords)} />}
                </section>
            )}
        </div>
    );
}

/** 押す前の札。値はまだ無いので、何が分かるかだけを書く（どこかの県の値を仮に出すと、自分の場所の値と取り違える） */
function Preview() {
    const cols = [{ title: "朝", sun: "日の出", golden: [false, true] }, { title: "夕", sun: "日の入り", golden: [true, false] }];
    return (
        <section aria-label="今日の光" className={`${CARD} p-4 lg:p-5`} data-testid="today-preview">
            <CardHead foot={<p className="m-0 text-sm text-text-3" data-needs-js="">現在地で分かること</p>}>
                <p className={CARD_TITLE}>今日の光</p>
            </CardHead>
            <NoScript>
                <p className="m-0 mt-3 text-base text-white">現在地で調べるには JavaScript が要ります。</p>
                <p className="m-0 mt-1 mb-4 text-sm text-text-2">県を選ぶと、県庁所在地の市付近の月ごとの時刻表を見られます。</p>
                <JumpLink to={PREF_LIST_ID} look="line">県を選ぶ</JumpLink>
            </NoScript>
            <div data-needs-js="">
                <div className="mt-4 grid grid-cols-2 gap-4 lg:gap-8">
                    {cols.map((c) => (
                        <div key={c.title}>
                            <h3 className="m-0 eyebrow text-accent">{c.title}</h3>
                            <p className="m-0 mt-2 text-base font-semibold text-white">{c.sun}</p>
                            <p className="m-0 mt-0.5 text-xs text-text-3">時刻と方位</p>
                            <ul className="m-0 mt-3 list-none p-0">
                                {c.golden.map((g) => (
                                    <li key={String(g)} className="mt-2 flex items-center gap-2 text-sm text-text-2">
                                        <span aria-hidden="true" className={hourDot(g)} />{g ? "ゴールデンアワー" : "ブルーアワー"}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ))}
                </div>
                <p className="m-0 mt-4 border-t border-line pt-3 text-sm text-text-2">
                    現在地で調べると、ここに今日の値が出ます。<br />県を選ぶと、その県のページで見られます。
                </p>
            </div>
        </section>
    );
}

function Nearby({ hits }: { hits: NearbyHit[] }) {
    const pref = prefectureBySlug(hits[0].pref);
    return (
        <>
            <NearbyList items={hits.map((h) => ({ slug: h.slug, name: h.name, km: h.km, sub: h.kind }))} testId="today-nearby" />
            <p className="m-0 mt-3 text-xs text-text-3">距離は現在地からの直線距離です。観光スポットの位置は約1kmに丸めてあります。</p>
            {pref && (
                <Link href={ROUTES.TODAY_PREF(pref.slug)} prefetch={false} className={`${LINE_BTN} mt-4 w-full`}>
                    {pref.name}の月ごとの日の出と日の入りの表を見る
                </Link>
            )}
        </>
    );
}

function NearbyFailed({ onRetry }: { onRetry: () => Promise<void> }) {
    const offline = useOffline();
    return (
        <TodayNote offline={offline} testId="today-nearby-failed"
                   title={offline ? OFFLINE_TITLE.ja : "近くの観光スポットを読み込めませんでした"}
                   note={offline
                       ? "今日の時刻は端末で計算しているので、そのまま見られます。近くの観光スポットは、電波が戻ってから読み込めます。"
                       : "今日の時刻は、そのまま見られます。県を選ぶと、県庁所在地の近くの観光スポットを見られます。"}>
            <RetryButton onRetry={onRetry} />
            {/* まだ見ていない県の頁は、圏外では開けない */}
            {!offline && <JumpLink to={PREF_LIST_ID} look="text">県を選ぶ</JumpLink>}
        </TodayNote>
    );
}
