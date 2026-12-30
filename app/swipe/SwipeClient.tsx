"use client";

import React from "react";
import Link from "next/link";
import { ArrowUturnLeftIcon, ChevronRightIcon, MapIcon, XMarkIcon } from "@heroicons/react/24/outline";
import WantFlagIcon from "../components/WantFlagIcon";
import { useAuth } from "../auth/context";
import { useLocale } from "../i18n/context";
import { useToast } from "../../lib/hooks/useToast";
import { useSavedSpots } from "../../lib/hooks/useSavedSpots";
import { loginWithNext, ROUTES } from "../../lib/routes";
import { signupBenefitsSignupHref } from "../../lib/auth/signupBenefits";
import { userFetch } from "../../lib/utils/api";
import { spotSavedKey } from "../../lib/utils/savedSpotKey";
import {
    addSwipeSeen, buildSwipeDeck, markSwipeStarted, parseSwipeDeck,
    readSwipeSeen, removeSwipeSeen, resetSwipeSeen, showsSwipePause, type SwipeCard,
} from "../../lib/utils/spotSwipe";
import { addGuestSpot, GUEST_SPOTS_MAX, guestSpotsFullMessage, removeGuestSpot } from "../../lib/utils/guestSpots";
import { TopicCreditLine } from "../components/SpotTopicLists";
import { queueSpotWant, unqueueSpotWant, useFlushSpotWantsOnLeave } from "../../lib/utils/spotWants";
import { BTN_FILL, BTN_LINE } from "../components/buttonStyles";

/**
 * **観光スポットをスワイプで選ぶ**（`/swipe`・2026-11-11 owner の要望の①・iOS の `SpotSwipeView`／`TripPickerView`）。
 *
 * 写真を1枚ずつ大きく出し、右へ払う＝行きたい・左へ払う＝見送る。下のボタン（見送る・ひとつ戻す・行きたい）、
 * キーボードの ← →、読み上げ（ボタンの名前と、結果を知らせる `role="status"`）でも同じことができる。
 *
 *  - **未ログインでも払える。** 「行きたい」は観光スポットの頁の「行きたい」と同じ端末の控えに入る
 *    （最大 50・`lib/utils/guestSpots.ts`。2026-12-16 まではこの画面だけの控えを別に持っていた）。
 *    地図と旅行プランはログインしてから——挟む札と足元の「地図で見る」が `/login?next=/swipe&via=swipe` へ
 *  - **ログインしたら**、端末の控えは `useSavedSpots` がアカウントへ移す（どの頁で登録しても同じ）
 *  - ログイン中は払った瞬間に「行きたい場所」へ（同じ口）。ひとつ戻すと、この画面で足したものだけ外す
 *  - 5枚払って「行きたい」が1つ以上なら、山の中に札を1枚だけ挟む（窓で止めない・左へ払えば続く・次は10枚あと）
 *  - 写真の上には白しか置かない。写真の出典は撮影スポットの頁と同じ決まり（`TopicCreditLine`）で写真のすぐ下に
 */

type Decision = { card: SwipeCard; choice: "want" | "skip"; added: boolean };
type Load = { state: "loading" } | { state: "failed" } | { state: "ready"; cards: SwipeCard[] };

/**
 * 札の高さ。縦 4:5 を上限に、**電話の1画面に札・名前と出典・ボタン・足元が収まる**高さまで縮める
 * （2026-11-11 Playwright・390×844 の実測: 4:5 のままだとボタンが下のタブの裏に隠れ、押す前に送る手間が増えた）
 */
const CARD_HEIGHT = "max(240px, min(calc((min(100vw, 576px) - 32px) * 1.25), calc(100dvh - 480px)))";
const THRESHOLD = 110;
const FLY_MS = 200;

export default function SwipeClient() {
    const { locale } = useLocale();
    const en = locale === "en";
    const { isAuthenticated, loading } = useAuth();
    const { showToast } = useToast();
    const saved = useSavedSpots(isAuthenticated, loading);

    const [load, setLoad] = React.useState<Load>({ state: "loading" });
    const [attempt, setAttempt] = React.useState(0);
    const [deck, setDeck] = React.useState<SwipeCard[] | null>(null);
    const [decisions, setDecisions] = React.useState<Decision[]>([]);
    const [continuedAt, setContinuedAt] = React.useState<number | null>(null);
    /** 行きたいの数（行きたい場所の一覧＋この画面で足した分） */
    const [wishCount, setWishCount] = React.useState(0);
    const [dx, setDx] = React.useState(0);
    const [flying, setFlying] = React.useState(false);
    const [dragging, setDragging] = React.useState(false);
    const [said, setSaid] = React.useState("");
    const reduceMotion = usePrefersReducedMotion();
    useFlushSpotWantsOnLeave();

    // 札の山（ビルドで書き出した小さな JSON）
    React.useEffect(() => {
        let alive = true;
        (async () => {
            try {
                const res = await fetch("/app/data/swipe.json");
                if (!res.ok) throw new Error(String(res.status));
                const cards = parseSwipeDeck(await res.json());
                if (alive) setLoad({ state: "ready", cards });
            } catch {
                if (alive) setLoad({ state: "failed" });
            }
        })();
        return () => { alive = false; };
    }, [attempt]);

    React.useEffect(() => { markSwipeStarted(); }, []);

    // 山を作る（1回だけ）。「行きたい場所」の一覧が分かってから（入れた場所を出さない。
    // ログインした直後は、端末の控えを移し終えるまで `pending`）
    React.useEffect(() => {
        if (deck !== null || load.state !== "ready" || loading || saved.pending) return;
        const wanted = new Set<string>(saved.slugs);
        const built = buildSwipeDeck(load.cards, wanted, new Set(readSwipeSeen()));
        if (built.restarted) resetSwipeSeen();
        setDeck(built.deck);
        setWishCount(wanted.size);
    }, [deck, load, loading, saved.pending, saved.slugs]);

    const current = deck && deck[decisions.length] ? deck[decisions.length] : null;
    const upcoming = deck && deck[decisions.length + 1] ? deck[decisions.length + 1] : null;
    const wants = decisions.filter((d) => d.choice === "want").length;
    const paused = current !== null && showsSwipePause(decisions.length, wants, continuedAt);
    const mapHref = isAuthenticated ? ROUTES.SAVED_SPOTS_MAP : loginWithNext(ROUTES.SWIPE, "swipe");
    // 挟む札の主ボタン。ログインしていない人は新規登録を主にし、ログインは下の文字のリンク
    // （札 journey.photo-ios#630、2026-11-15 判断。本番の会員は約7人で、ここに来る人の多くは未登録）
    const pauseHref = isAuthenticated ? ROUTES.SAVED_SPOTS_MAP : signupBenefitsSignupHref(ROUTES.SWIPE, "swipe");

    /**
     * ログイン中の「行きたい」で、まだサーバーの答えを待っている札（slug → 入れられたか）。
     * ひとつ戻すときは、この答えを待ってから外す
     */
    const pendingAdds = React.useRef(new Map<string, Promise<boolean>>());

    /**
     * 決める。**札は待たずにその場で次へ送る**（2026-11-12 owner「払っている所に次の写真が映る」）。
     * 以前はログイン中の「行きたい」で `POST /user/spots` の答えを待ってから送っていたので、
     * 飛ばした札がいったん真ん中へ戻り、答えが来てから次の写真に替わっていた。
     * サーバーへ入れるのは裏で続け、答えが来たら `added` と足元の数を直す
     */
    const commit = React.useCallback((choice: "want" | "skip") => {
        if (!current) return;
        const card = current;
        let added = false;
        if (choice === "want") {
            const key = spotSavedKey(card.slug);
            if (isAuthenticated) {
                const already = saved.slugs.includes(key);
                if (!already) {
                    const request = (async () => {
                        try {
                            const res = await userFetch("/user/spots", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ slug: key }),
                            });
                            return res.ok;
                        } catch {
                            return false;
                        }
                    })();
                    pendingAdds.current.set(card.slug, request);
                    void request.then((ok) => {
                        if (pendingAdds.current.get(card.slug) === request) pendingAdds.current.delete(card.slug);
                        if (!ok) {
                            showToast(en ? "Couldn't save. Check your connection." : "行きたい場所に入れられませんでした。通信を確かめてください。", "error");
                            return;
                        }
                        setDecisions((d) => d.map((x) => (x.card.slug === card.slug && x.choice === "want" ? { ...x, added: true } : x)));
                        setWishCount((n) => n + 1);
                    });
                }
            } else if (!saved.slugs.includes(key)) {
                added = addGuestSpot(key, { name: card.name, image: card.src, ...(card.region ? { place: card.region } : {}) });
                if (added) setWishCount((n) => n + 1);
            }
        }
        // みんなの「行きたい」に数える（②・端末のでたらめな ID と一緒にまとめて送る）。見送るは数えない
        if (choice === "want") queueSpotWant(card.slug);
        addSwipeSeen(card.slug);
        setDecisions((d) => [...d, { card, choice, added }]);
        setSaid(choice === "want"
            ? (en ? `Saved: ${card.name}` : `行きたいに入れました: ${card.name}`)
            : (en ? `Passed: ${card.name}` : `見送りました: ${card.name}`));
    }, [current, isAuthenticated, saved.slugs, showToast, en]);

    /** 払う・押す・キーの3つがここに来る（飛ばしてから決める） */
    const choose = React.useCallback((choice: "want" | "skip") => {
        if (flying || !current) return;
        if (paused) {
            // 挟んだ札はどちらへ払っても続ける
            const go = () => { setDx(0); setContinuedAt(decisions.length); };
            if (reduceMotion) { go(); return; }
            setFlying(true);
            setDx(choice === "want" ? 600 : -600);
            window.setTimeout(() => { go(); setFlying(false); }, FLY_MS);
            return;
        }
        if (choice === "want" && !isAuthenticated && !saved.slugs.includes(spotSavedKey(current.slug))
            && saved.slugs.length >= GUEST_SPOTS_MAX) {
            setDx(0);
            showToast(guestSpotsFullMessage(en), "error");
            return;
        }
        if (reduceMotion) { setDx(0); commit(choice); return; }
        setFlying(true);
        setDx(choice === "want" ? 600 : -600);
        // 飛び終えたら、決める・dx を 0 に戻す・飛ぶのをやめるを**同じ描画で**。札は `key` で作り直すので、
        // 次の写真は真ん中に動かずに出る（同じ箱を使い回すと、次の写真が -600 から戻ってきていた）
        window.setTimeout(() => {
            setDx(0);
            commit(choice);
            setFlying(false);
        }, FLY_MS);
    }, [flying, current, paused, decisions.length, reduceMotion, isAuthenticated, saved.slugs, showToast, en, commit]);

    const undo = React.useCallback(async () => {
        if (flying) return;
        const last = decisions[decisions.length - 1];
        if (!last) return;
        setDecisions((d) => d.slice(0, -1));
        if (continuedAt !== null && decisions.length - 1 < continuedAt) setContinuedAt(null);
        removeSwipeSeen(last.card.slug);
        if (last.choice === "want") unqueueSpotWant(last.card.slug);
        // ログイン中で、まだ入れている途中なら答えを待つ（入っていたら外す）
        const pending = last.choice === "want" ? pendingAdds.current.get(last.card.slug) : undefined;
        const added = pending ? await pending : last.added;
        if (last.choice === "want" && added) {
            const key = spotSavedKey(last.card.slug);
            if (isAuthenticated) {
                try {
                    await userFetch(`/user/spots/${encodeURIComponent(key)}`, { method: "DELETE" });
                } catch { /* 外せなくても札は戻す（行きたい場所の一覧から外せる） */ }
            } else {
                removeGuestSpot(key);
            }
            setWishCount((n) => Math.max(0, n - 1));
        }
        setSaid(en ? `Undid: ${last.card.name}` : `ひとつ戻しました: ${last.card.name}`);
    }, [flying, decisions, continuedAt, isAuthenticated, en]);

    // キーボード: → 行きたい・← 見送る（入力欄にいるときは使わない）。
    // **`useLayoutEffect`**: 札が画面に出るのと同時に替える。`useEffect` だと描いたあとに走るので、
    // 出た直後のキーを前の `choose`（まだ札が無い）が受けて、捨てていた
    React.useLayoutEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null;
            if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
            if (e.key === "ArrowRight") { e.preventDefault(); choose("want"); }
            else if (e.key === "ArrowLeft") { e.preventDefault(); choose("skip"); }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [choose]);

    // 指・マウスで払う
    const start = React.useRef<{ x: number; t: number } | null>(null);
    const onPointerDown = (e: React.PointerEvent) => {
        if (flying) return;
        start.current = { x: e.clientX, t: e.timeStamp };
        setDragging(true);
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: React.PointerEvent) => {
        if (!start.current || flying) return;
        setDx(e.clientX - start.current.x);
    };
    /**
     * 取り消された（ブラウザが縦のスクロールに切り替えた・着信など）ときは**送らずに戻すだけ**。
     * `pointercancel` の座標は当てにならない（Chromium は (0,0) を返す・2026-11-12 本番の実測）ので、
     * 距離として読むと、縦にスクロールしただけで「見送る」になっていた
     */
    const onPointerCancel = () => {
        start.current = null;
        setDragging(false);
        if (!flying) setDx(0);
    };
    const onPointerEnd = (e: React.PointerEvent) => {
        const s = start.current;
        start.current = null;
        setDragging(false);
        if (!s || flying) return;
        const distance = e.clientX - s.x;
        const speed = distance / Math.max(1, e.timeStamp - s.t);
        // 速さだけで決めない（押しただけの小さな揺れで飛ばさない）
        if (distance > THRESHOLD || (distance > 24 && speed > 0.8)) choose("want");
        else if (distance < -THRESHOLD || (distance < -24 && speed < -0.8)) choose("skip");
        else setDx(0);
    };

    const cardStyle: React.CSSProperties = {
        transform: `translateX(${dx}px) rotate(${dx / 24}deg)`,
        transition: dragging || reduceMotion ? "none" : `transform ${FLY_MS}ms ease-out`,
        touchAction: "pan-y",
    };
    const stamp = (dir: 1 | -1) => Math.max(0, Math.min(1, (dx * dir) / THRESHOLD));

    return (
        <section aria-label={en ? "Swipe photo spots" : "観光スポットをスワイプで選ぶ"} className="mt-4" data-testid="swipe">
            <p className="sr-only" role="status" aria-live="polite">{said}</p>

            {load.state === "failed" ? (
                <div className="rounded-2xl bg-surface py-12 px-6 flex flex-col items-center text-center gap-3">
                    <p role="alert" className="m-0 text-white/70" style={{ fontSize: "14px" }}>{en ? "Couldn't load photo spots." : "観光スポットを読み込めませんでした。"}</p>
                    <button type="button" onClick={() => { setLoad({ state: "loading" }); setAttempt((n) => n + 1); }}
                            className={`${BTN_LINE}`} style={{ touchAction: "manipulation" }}>
                        {en ? "Try again" : "もう一度"}
                    </button>
                </div>
            ) : deck === null ? (
                <div className="w-full rounded-2xl bg-surface animate-pulse" style={{ height: CARD_HEIGHT }} aria-hidden="true" />
            ) : !current ? (
                <div className="rounded-2xl bg-surface py-12 px-6 flex flex-col items-center text-center gap-3" data-testid="swipe-done">
                    <p className="m-0 font-serif font-bold text-white" style={{ fontSize: "20px" }}>{en ? "That's all for now" : "ここまでで全部です"}</p>
                    <p className="m-0 text-text-2" style={{ fontSize: "14px" }}>{en ? "Come back later for more." : "また開くと、続きから選べます。"}</p>
                    {decisions.length > 0 && (
                        <button type="button" onClick={() => void undo()} className={`${BTN_LINE} inline-flex items-center gap-2`}>
                            <ArrowUturnLeftIcon aria-hidden="true" style={{ width: 16, height: 16 }} />
                            {en ? "Undo" : "ひとつ戻す"}
                        </button>
                    )}
                </div>
            ) : (
                <>
                    <div className="relative w-full mx-auto select-none" style={{ height: CARD_HEIGHT }}>
                        {/* 次の札を下に重ねる（めくった先があると分かる・先に読み込ませる） */}
                        {upcoming && !paused && (
                            <div aria-hidden="true" className="absolute inset-0 rounded-2xl overflow-hidden bg-surface" style={{ transform: "scale(0.95)", opacity: 0.5 }}>
                                {/* **札ごとに新しい `<img>`。** src だけ差し替えると、次の絵が届くまで前の絵（いま上に出た写真）が残っていた */}
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img key={upcoming.slug} src={upcoming.src} alt="" className="absolute inset-0 w-full h-full object-cover" decoding="async" data-testid="swipe-upcoming" />
                            </div>
                        )}
                        {paused ? (
                            <div key={`pause-${decisions.length}`} className="absolute inset-0 rounded-2xl bg-surface ring-1 ring-inset ring-line p-6 flex flex-col justify-center gap-3 cursor-grab"
                                 style={cardStyle} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerCancel}
                                 data-testid="swipe-pause">
                                <MapIcon aria-hidden="true" className="text-accent" style={{ width: 28, height: 28 }} />
                                <h2 className="m-0 font-serif font-bold text-white" style={{ fontSize: "22px", lineHeight: "30px" }}>
                                    {en ? `See your ${wants} place${wants === 1 ? "" : "s"} on a map and in a trip` : `選んだ ${wants} か所を、地図と旅行プランで`}
                                </h2>
                                <p className="m-0 text-text-2" style={{ fontSize: "14px", lineHeight: "20px" }}>
                                    {isAuthenticated
                                        ? (en ? "They're in your saved places." : "行きたい場所に入っています。地図で並べて見られます。")
                                        : (en ? "They're in your saved places on this device. Sign in to see them on a map." : "この端末の行きたい場所に入っています。ログインすると、地図で並べて見られます。")}
                                </p>
                            </div>
                        ) : (
                            // **札ごとに新しい箱**（`key`）。使い回すと、飛ばした位置（±600）から次の写真が戻ってきた
                            <div key={current.slug} className="absolute inset-0 rounded-2xl overflow-hidden bg-surface cursor-grab"
                                 style={cardStyle} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerCancel}
                                 role="img" aria-label={current.region ? `${current.name}、${current.region}` : current.name}
                                 data-testid="swipe-card" data-slug={current.slug}>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img key={current.slug} src={current.src} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover pointer-events-none" decoding="async" />
                                {/* 払っている向きの札（写真の上なので白・黒の敷き） */}
                                <Stamp text={en ? "Want to go" : "行きたい"} side="left" opacity={stamp(1)} />
                                <Stamp text={en ? "Pass" : "見送る"} side="right" opacity={stamp(-1)} />
                            </div>
                        )}
                    </div>

                    {paused ? (
                        <div className="mt-4 flex flex-col gap-2">
                            {/* 写真の無い札の主ボタン＝真鍮の塗りに墨 */}
                            <Link href={pauseHref} prefetch={false} data-testid="swipe-pause-action"
                                  className={`${BTN_FILL} bg-accent-fill text-ink inline-flex items-center justify-center`}>
                                {isAuthenticated ? (en ? "See on map" : "地図で見る") : (en ? "Sign up to see" : "新規登録して見る")}
                            </Link>
                            <button type="button" onClick={() => choose("skip")} className={BTN_LINE} data-testid="swipe-continue">
                                {en ? "Keep swiping" : "続けて選ぶ"}
                            </button>
                            {!isAuthenticated && (
                                <Link href={mapHref} prefetch={false} data-testid="swipe-pause-login"
                                      className="inline-flex items-center justify-center self-center text-text-2 no-underline hover:text-white"
                                      style={{ minHeight: 44, minWidth: 44, fontSize: "13px" }}>
                                    {en ? "Log in to see" : "ログインして見る"}
                                </Link>
                            )}
                        </div>
                    ) : (
                        <>
                            <div className="mt-3 flex flex-col gap-1">
                                <h2 className="m-0 font-serif font-bold text-white" style={{ fontSize: "22px", lineHeight: "30px" }} data-testid="swipe-name">
                                    <Link href={`/spots/${current.slug}`} prefetch={false} className="hover:underline underline-offset-4">{current.name}</Link>
                                </h2>
                                {current.region && <p className="m-0 text-text-2" style={{ fontSize: "13px" }}>{current.region}</p>}
                                {/* 出典は写真と必ず一緒に（CC BY・CC BY-SA の条件・撮影スポットの頁と同じ形） */}
                                {current.credit && <TopicCreditLine credit={current.credit} />}
                            </div>
                            <div className="mt-4 flex items-center gap-3">
                                <button type="button" onClick={() => choose("skip")} data-testid="swipe-pass"
                                        className={`${BTN_LINE} flex-1 inline-flex items-center justify-center gap-2 min-h-[52px]`}>
                                    <XMarkIcon aria-hidden="true" style={{ width: 18, height: 18, strokeWidth: 2 }} />
                                    {en ? "Pass" : "見送る"}
                                </button>
                                <button type="button" onClick={() => void undo()} disabled={decisions.length === 0 || flying}
                                        aria-label={en ? "Undo" : "ひとつ戻す"} data-testid="swipe-undo"
                                        className="flex-shrink-0 w-[52px] h-[52px] rounded-full ring-1 ring-inset ring-outline text-white inline-flex items-center justify-center disabled:opacity-40">
                                    <ArrowUturnLeftIcon aria-hidden="true" style={{ width: 18, height: 18, strokeWidth: 2 }} />
                                </button>
                                {/* 写真のある画面の主ボタン＝白の塗りに墨。印は「行きたい」の旗（2026-12-02 判断・Web の「行きたい」をそろえる。
                                    白い塗りの上なので墨のまま。真鍮は黒地の上だけ） */}
                                <button type="button" onClick={() => choose("want")} data-testid="swipe-want"
                                        className={`${BTN_FILL} flex-1 bg-primary text-ink inline-flex items-center justify-center gap-2 min-h-[52px]`}>
                                    <WantFlagIcon style={{ width: 18, height: 18 }} />
                                    {en ? "Want to go" : "行きたい"}
                                </button>
                            </div>
                        </>
                    )}
                </>
            )}

            {/* 足元: 行きたいの数と、地図で見る（未ログインはログインへ） */}
            <div className="mt-5 pt-3 border-t border-line flex items-center gap-3">
                <span className="flex-1 text-text-2 tabular-nums" style={{ fontSize: "13px" }} data-testid="swipe-count">
                    {en ? `${wishCount} saved` : `行きたい ${wishCount} か所`}
                </span>
                <Link href={mapHref} prefetch={false} data-testid="swipe-map"
                      className="inline-flex items-center gap-1 min-h-[44px] text-accent font-semibold" style={{ fontSize: "14px" }}>
                    {en ? "See on map" : "地図で見る"}
                    <ChevronRightIcon aria-hidden="true" style={{ width: 14, height: 14, strokeWidth: 2 }} />
                </Link>
            </div>
        </section>
    );
}

function Stamp({ text, side, opacity }: { text: string; side: "left" | "right"; opacity: number }) {
    return (
        <span aria-hidden="true"
              className={`absolute top-4 ${side === "left" ? "left-4" : "right-4"} px-3 py-2 rounded-full text-white font-semibold`}
              style={{ opacity, fontSize: "14px", background: "rgba(0,0,0,.6)", boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,.9)" }}>
            {text}
        </span>
    );
}

function usePrefersReducedMotion(): boolean {
    const [reduce, setReduce] = React.useState(false);
    React.useEffect(() => {
        try {
            const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
            setReduce(mq.matches);
            const on = () => setReduce(mq.matches);
            mq.addEventListener?.("change", on);
            return () => mq.removeEventListener?.("change", on);
        } catch {
            return undefined;
        }
    }, []);
    return reduce;
}
