"use client";

import React from "react";
import Link from "next/link";
import { ArrowUturnLeftIcon, CheckIcon, ChevronRightIcon, MapIcon, XMarkIcon } from "@heroicons/react/24/outline";
import WantFlagIcon from "../components/WantFlagIcon";
import { useAuth } from "../auth/context";
import { useLocale } from "../i18n/context";
import { useToast } from "../../lib/hooks/useToast";
import { useSavedSpots } from "../../lib/hooks/useSavedSpots";
import { loginWithNext, ROUTES, signupWithNext } from "../../lib/routes";
import { signupBenefitsSignupHref } from "../../lib/auth/signupBenefits";
import { userFetch } from "../../lib/utils/api";
import { dedupeSavedKeys, spotSavedKey } from "../../lib/utils/savedSpotKey";
import {
    addSwipeSeen, buildSwipeDeck, markSwipeStarted, parseSwipeDeck,
    readSwipeSeen, removeSwipeSeen, resetSwipeSeen, showsSwipePause, type SwipeCard,
} from "../../lib/utils/spotSwipe";
import { addGuestSpot, GUEST_SPOTS_MAX, guestSpotsFullParts, removeGuestSpot } from "../../lib/utils/guestSpots";
import type { TopicCredit } from "../../lib/data/spotTopics";
import PlaceName from "../components/PlaceName";
import { HIT_44 } from "../components/chipStyles";
import { queueSpotWant, unqueueSpotWant, useFlushSpotWantsOnLeave } from "../../lib/utils/spotWants";
import { BTN_FILL, BTN_LINE } from "../components/buttonStyles";
import { EmptyState, ErrorState } from "../components/StateViews";

/**
 * **観光スポットをスワイプで選ぶ**（`/swipe`・2026-11-11 owner の要望の①・iOS の `SpotSwipeView`／`TripPickerView`）。
 *
 * 写真を1枚ずつ大きく出し、右へ払う＝行きたい・左へ払う＝見送る。下のボタン（見送る・ひとつ戻す・行きたい）、
 * キーボードの ← →、読み上げ（ボタンの名前と、結果を知らせる `role="status"`）でも同じことができる。
 *
 *  - **未ログインでも払える。** 「行きたい」は観光スポットの頁の「行きたい」と同じ端末の控えに入る
 *    （最大 50・`lib/utils/guestSpots.ts`。2026-12-16 まではこの画面だけの控えを別に持っていた）。
 *    地図と旅行プランはログインしてから——挟む札が登録とログインへ（`via=swipe`）。足元は端末の一覧（`/saved-spots`）へ
 *  - **ログインしたら**、端末の控えは `useSavedSpots` がアカウントへ移す（どの頁で登録しても同じ）
 *  - ログイン中は払った瞬間に「行きたい場所」へ（同じ口）。ひとつ戻すと、この画面で足したものだけ外す
 *  - 5枚払って「行きたい」が1つ以上なら、山の中に札を1枚だけ挟む（窓で止めない・左へ払えば続く・次は10枚あと）
 *  - 写真の箱は 4:3 で固定し、切り抜かずに全体を収める（縦の写真は左右を空ける）。箱の高さが変わらないので、札が替わっても
 *    ボタンが動かない。写真の上には何も重ねない——払う向きは、下のボタンの縁で示す（板 Saved_swipe・2026-12-26）
 *  - 写真の出典（作者とライセンス）は必ず写真と一緒に出す
 *  - PC は左に写真と出典、右に題と名前と操作（`head` は頁が静的な HTML に入れる題と使い方）
 */

type Decision = { card: SwipeCard; choice: "want" | "skip"; added: boolean };
type Load = { state: "loading" } | { state: "failed" } | { state: "ready"; cards: SwipeCard[] };

const THRESHOLD = 110;
const FLY_MS = 200;

/** 写真の箱（挟む札も骨組みも同じ） */
const BOX = "relative w-full aspect-[4/3] rounded-[14px] overflow-hidden bg-surface";
/** PC の2列。左の写真と右の3つの塊（題・名前・操作）で、余った高さは最後の塊が受ける（塊の間が開かない） */
const GRID = "lg:grid lg:grid-cols-[minmax(0,17fr)_minmax(0,10fr)] lg:grid-rows-[auto_auto_1fr] lg:gap-x-10 lg:items-start";
const LEFT = "lg:col-start-1 lg:row-start-1 lg:row-span-3";
const RIGHT = "lg:col-start-2";

export default function SwipeClient({ head }: { head?: React.ReactNode }) {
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
    }, [deck, load, loading, saved.pending, saved.slugs]);

    const current = deck && deck[decisions.length] ? deck[decisions.length] : null;
    const upcoming = deck && deck[decisions.length + 1] ? deck[decisions.length + 1] : null;
    const wants = decisions.filter((d) => d.choice === "want").length;
    const paused = current !== null && showsSwipePause(decisions.length, wants, continuedAt);
    /** 行きたい場所の数（一覧と、この画面で入れられた分）。一覧が読めないときは出さない（0 と言い切らない） */
    const wishCount = saved.failed ? null : dedupeSavedKeys([
        ...saved.slugs, ...decisions.filter((d) => d.added).map((d) => spotSavedKey(d.card.slug)),
    ]).length;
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
                            // 札はもう先へ進んでいるので、どこを入れられなかったかを名前で言う
                            showToast(en ? `Couldn't add ${card.name} to Want to go` : `${card.name}を行きたい場所に入れられませんでした`, "error", 6000, undefined, undefined,
                                en ? "Check your connection, then add it again from the spot's page." : "通信を確かめて、観光スポットのページから入れ直してください。");
                            return;
                        }
                        setDecisions((d) => d.map((x) => (x.card.slug === card.slug && x.choice === "want" ? { ...x, added: true } : x)));
                    });
                }
            } else if (!saved.slugs.includes(key)) {
                added = addGuestSpot(key, { name: card.name, image: card.src, ...(card.region ? { place: card.region } : {}) });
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
            // 観光スポットの頁の「行きたい」と同じ知らせ。札は進めない
            const full = guestSpotsFullParts(en);
            showToast(full.title, "error", 6000,
                { label: en ? "Sign up" : "新規登録する", href: signupWithNext(ROUTES.SWIPE, "swipe") },
                { label: en ? "See list" : "行きたい場所を見る", href: ROUTES.SAVED_SPOTS }, full.detail);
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
        }
        setSaid(en ? `Undid: ${last.card.name}` : `ひとつ戻しました: ${last.card.name}`);
    }, [flying, decisions, continuedAt, isAuthenticated, en]);

    // キーボード: → 行きたい・← 見送る（入力欄にいるときは使わない）
    React.useEffect(() => {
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
    /** 払っている向きのボタンの縁の濃さ（0〜1） */
    const pull = (dir: 1 | -1) => (paused ? 0 : Math.max(0, Math.min(1, (dx * dir) / THRESHOLD)));
    const edge = (dir: 1 | -1): React.CSSProperties | undefined => {
        const a = pull(dir);
        if (a === 0) return undefined;
        return { boxShadow: dir === 1 ? `0 0 0 3px rgb(201 166 107 / ${a})` : `inset 0 0 0 2px rgb(255 255 255 / ${a})` };
    };
    const drag = { style: cardStyle, onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel };
    const waiting = load.state !== "failed" && deck === null;
    const finished = load.state !== "failed" && deck !== null && !current;
    const focus = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
    const lines = (a: string, b: string) => <><span className="inline-block">{a}</span><span className="inline-block">{b}</span></>;

    return (
        <section aria-label={en ? "Swipe photo spots" : "観光スポットをスワイプで選ぶ"} className={GRID} data-testid="swipe">
            <p className="sr-only" role="status" aria-live="polite">{said}</p>
            {head && <div className={`${RIGHT} lg:row-start-1`}>{head}</div>}

            <div className={`mt-5 lg:mt-0 ${LEFT}`}>
                {load.state === "failed" ? (
                    <div role="alert" className="rounded-[14px] bg-surface px-6">
                        <ErrorState
                            className="!pt-12 !pb-10"
                            locale={en ? "en" : "ja"}
                            title={en ? "Couldn't load photo spots" : "観光スポットを\n読み込めませんでした"}
                            safe={en ? "The places you saved are still there." : "行きたい場所に入れた分は、そのまま残っています。"}
                            onRetry={() => { setLoad({ state: "loading" }); setAttempt((n) => n + 1); }}
                        />
                    </div>
                ) : finished ? (
                    <div className="rounded-[14px] bg-surface px-6 pb-10 flex flex-col items-center" data-testid="swipe-done">
                        <EmptyState
                            className="!pt-12 !pb-0" icon={CheckIcon}
                            title={en ? "That's all for now" : "ここまでで全部です"}
                            // 札が1枚も無いまま着くのは、ここに出る所が全部もう入っているとき（`buildSwipeDeck`）
                            message={decisions.length > 0
                                ? (en ? "Come back later for more." : "また開くと、続きから選べます。")
                                : (en ? "Every spot shown here is already on your list." : lines("ここに出る観光スポットは、", "どれも行きたい場所に入っています。"))}
                            action={{ label: en ? "See your Want to go list" : "行きたい場所を見る", href: ROUTES.SAVED_SPOTS }}
                        />
                        {decisions.length > 0 && (
                            <button type="button" onClick={() => void undo()} className={`${BTN_LINE} ${focus} mt-3 inline-flex items-center gap-2 hover:bg-white/5`}>
                                <ArrowUturnLeftIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                                {en ? "Undo" : "ひとつ戻す"}
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="relative select-none">
                        {/* 後ろに次の札があると分かる灰の帯。次の写真は見せず、先に読み込むだけ */}
                        {!paused && upcoming && (
                            <div aria-hidden="true" className="absolute inset-x-3 -bottom-1.5 lg:inset-x-4 lg:-bottom-2 h-6 rounded-[14px] bg-surface-3" />
                        )}
                        {upcoming && !paused && (
                            // **札ごとに新しい `<img>`。** src だけ差し替えると、次の絵が届くまで前の絵が残る
                            // eslint-disable-next-line @next/next/no-img-element
                            <img key={upcoming.slug} src={upcoming.src} alt="" className="hidden" decoding="async" data-testid="swipe-upcoming" />
                        )}
                        {waiting || !current ? (
                            <div className={`${BOX} !bg-surface-4 motion-safe:animate-pulse`} role="status" aria-label={en ? "Loading" : "読み込み中"} data-testid="swipe-loading" />
                        ) : paused ? (
                            <div key={`pause-${decisions.length}`} className={`${BOX} p-6 lg:p-10 flex flex-col justify-center gap-3 cursor-grab`} {...drag} data-testid="swipe-pause">
                                <MapIcon aria-hidden="true" className="text-accent" style={{ width: 28, height: 28 }} />
                                <h2 className="m-0 font-serif font-bold text-white text-[22px] leading-[28px] lg:text-[26px] lg:leading-[32px]">
                                    {en ? `See your ${wants} place${wants === 1 ? "" : "s"} on a map and in a trip` : lines(`選んだ ${wants}か所を、`, "地図と旅行プランで")}
                                </h2>
                                <p className="m-0 text-text-2 text-[13px] leading-[18px] lg:text-[15px] lg:leading-[22px]">
                                    {isAuthenticated
                                        ? (en ? "They're in your saved places." : lines("行きたい場所に入っています。", "地図で並べて見られます。"))
                                        : (en ? "They're in your saved places on this device. Sign in to see them on a map." : lines("この端末の行きたい場所に入っています。", "ログインすると、地図で並べて見られます。"))}
                                </p>
                            </div>
                        ) : (
                            // **札ごとに新しい箱**（`key`）。使い回すと、飛ばした位置（±600）から次の写真が戻ってきた
                            <div key={current.slug} className={`${BOX} cursor-grab`} {...drag}
                                 role="img" aria-label={current.region ? `${current.name}、${current.region}` : current.name}
                                 data-testid="swipe-card" data-slug={current.slug}>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={current.src} alt="" draggable={false} className="absolute inset-0 w-full h-full object-contain pointer-events-none" decoding="async" />
                            </div>
                        )}
                    </div>
                )}
            </div>

            {waiting ? (
                <>
                    <div aria-hidden="true" className={`mt-5 ${RIGHT} lg:row-start-2 lg:mt-8 lg:pt-6 lg:border-t lg:border-line`}>
                        <div className="h-[44px] flex items-center"><Bone className="w-[46%] h-[22px]" /></div>
                        <div className="-mt-1 lg:mt-0 h-[18px] lg:h-[22px] flex items-center"><Bone className="w-[30%] h-3" /></div>
                    </div>
                    <div aria-hidden="true" className={`mt-1 h-4 flex items-center ${LEFT} lg:mt-[calc(75%+20px)]`}><Bone className="w-[78%] lg:w-[40%] h-3" /></div>
                </>
            ) : current && !paused && (
                <>
                    <div className={`mt-5 ${RIGHT} lg:row-start-2 lg:mt-8 lg:pt-6 lg:border-t lg:border-line`}>
                        <h2 className="m-0 font-serif font-bold text-white text-[22px] leading-[28px] lg:text-[26px] lg:leading-[32px]" data-testid="swipe-name">
                            <Link href={`/spots/${current.slug}`} prefetch={false}
                                  className={`inline-flex items-center gap-1 lg:gap-1.5 min-h-[44px] rounded no-underline hover:text-white/80 ${focus}`}>
                                <span className="min-w-0 [word-break:auto-phrase]"><PlaceName name={current.name} /></span>
                                <ChevronRightIcon aria-hidden="true" className="flex-none text-text-3 w-4 h-4 lg:w-[18px] lg:h-[18px]" />
                            </Link>
                        </h2>
                        {current.region && <p className="m-0 -mt-1 lg:mt-0 text-text-2 text-[13px] leading-[18px] lg:text-[15px] lg:leading-[22px]">{current.region}</p>}
                    </div>
                    {/* 出典は写真と必ず一緒に（CC BY・CC BY-SA の条件）。PC では写真のすぐ下（箱の高さ＝幅の 75% ＋ 20） */}
                    {current.credit && <Credit credit={current.credit} en={en} className={`mt-1 ${LEFT} lg:mt-[calc(75%+20px)]`} />}
                </>
            )}

            <div className={`${RIGHT} lg:row-start-3`}>
                {waiting ? (
                    <div aria-hidden="true" className="mt-6 lg:mb-[84px] flex items-center gap-3">
                        <Bone className="flex-1 h-[52px] !rounded-full" /><Bone className="flex-none w-[52px] h-[52px] !rounded-full" /><Bone className="flex-1 h-[52px] !rounded-full" />
                    </div>
                ) : paused ? (
                    <div className="mt-4 lg:mt-8 flex flex-col gap-2">
                        {/* 写真の無い札の主ボタン＝真鍮の塗りに墨 */}
                        <Link href={pauseHref} prefetch={false} data-testid="swipe-pause-action"
                              className={`${BTN_FILL} ${focus} bg-accent-fill text-ink inline-flex items-center justify-center no-underline hover:brightness-110`}>
                            {isAuthenticated ? (en ? "See on map" : "地図で見る") : (en ? "Sign up to see" : "新規登録して見る")}
                        </Link>
                        <button type="button" onClick={() => choose("skip")} className={`${BTN_LINE} ${focus} hover:bg-white/5`} data-testid="swipe-continue">
                            {en ? "Keep swiping" : "続けて選ぶ"}
                        </button>
                        {!isAuthenticated && (
                            <Link href={loginWithNext(ROUTES.SWIPE, "swipe")} prefetch={false} data-testid="swipe-pause-login"
                                  className={`inline-flex items-center justify-center self-center rounded text-text-2 no-underline hover:text-white ${focus}`}
                                  style={{ minHeight: 44, minWidth: 44, fontSize: "13px" }}>
                                {en ? "Log in to see" : "ログインして見る"}
                            </Link>
                        )}
                    </div>
                ) : current && load.state !== "failed" && (
                    <>
                        <div className="mt-6 flex items-center gap-3">
                            <button type="button" onClick={() => choose("skip")} data-testid="swipe-pass"
                                    className={`${BTN_LINE} ${focus} !px-3 !text-[16px] flex-1 inline-flex items-center justify-center gap-2 min-h-[52px] hover:bg-white/5`} style={edge(-1)}>
                                <XMarkIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                                {en ? "Pass" : "見送る"}
                            </button>
                            {/* 1枚目は戻す先が無い。読み上げで場所が分かるよう、消さずに「使えない」と伝える */}
                            <button type="button" onClick={() => void undo()} aria-disabled={decisions.length === 0 || undefined}
                                    aria-label={en ? "Undo" : "ひとつ戻す"} data-testid="swipe-undo"
                                    className={`${focus} flex-none w-[52px] h-[52px] rounded-full ring-1 ring-inset ring-line-strong text-white inline-flex items-center justify-center hover:bg-white/5 aria-disabled:opacity-40`}>
                                <ArrowUturnLeftIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                            </button>
                            {/* 写真のある画面の主ボタン＝白の塗りに墨。印は「行きたい」の旗（白い塗りの上なので墨のまま） */}
                            <button type="button" onClick={() => choose("want")} data-testid="swipe-want"
                                    className={`${BTN_FILL} ${focus} !px-3 flex-1 bg-primary text-ink inline-flex items-center justify-center gap-2 min-h-[52px] hover:brightness-110`} style={edge(1)}>
                                <WantFlagIcon style={{ width: 20, height: 20 }} />
                                {en ? "Want to go" : "行きたい"}
                            </button>
                        </div>
                        {/* キーとマウスで選べることは、その2つがある画面でだけ言う */}
                        <p className="hidden lg:block m-0 mt-4 text-text-3 text-[13px] leading-[18px]">
                            {en ? <>Press ← to pass, → to save.<br />You can also drag the photo left or right with a mouse.</>
                                : <>キーボードの ← で見送る、→ で行きたい。<br />写真をマウスで左右に動かしても選べます。</>}
                        </p>
                    </>
                )}

                {/* 足元: 行きたい場所の数と、集めた先。地図はログインしてからなので、ログイン前は端末の一覧へ */}
                <div className="mt-6 lg:mt-8 pt-2 border-t border-line flex items-center justify-between gap-3 min-h-[53px]">
                    <p className="m-0 text-text-2 tabular-nums" style={{ fontSize: "13px", lineHeight: "18px" }} data-testid="swipe-count">
                        <Count n={loading || saved.pending ? undefined : wishCount} guest={!loading && !isAuthenticated} en={en} />
                    </p>
                    {!loading && !(finished && !isAuthenticated) && (
                        <Link href={isAuthenticated ? ROUTES.SAVED_SPOTS_MAP : ROUTES.SAVED_SPOTS} prefetch={false} data-testid="swipe-map"
                              className={`flex-none inline-flex items-center gap-1 min-h-[44px] rounded text-accent font-semibold no-underline hover:text-accent-strong ${focus}`} style={{ fontSize: "13px", lineHeight: "18px" }}>
                            {isAuthenticated ? (en ? "See on map" : "地図で見る") : (en ? "See your list" : "行きたい場所を見る")}
                            <ChevronRightIcon aria-hidden="true" style={{ width: 16, height: 16 }} />
                        </Link>
                    )}
                </div>
            </div>
        </section>
    );
}

function Bone({ className }: { className: string }) {
    return <div className={`rounded bg-surface-4 motion-safe:animate-pulse ${className}`} />;
}

/** 「行きたい場所 12か所」。`undefined` は読んでいる途中（数の所だけ灰）、`null` は読めなかった（数を言わない） */
function Count({ n, guest, en }: { n: number | null | undefined; guest: boolean; en: boolean }) {
    const name = guest ? (en ? "Saved on this device" : "この端末の行きたい場所") : (en ? "Want to go" : "行きたい場所");
    if (n === null) return <>{name}</>;
    if (n === undefined) return <>{name} <span aria-hidden="true" className="inline-block w-5 h-3 mx-0.5 rounded bg-surface-4" style={{ verticalAlign: "-1px" }} />{en ? "" : "か所"}</>;
    return <>{en ? `${name}: ${n}` : `${name} ${n}か所`}</>;
}

/** 札の写真の出典。リンクの字は 12 のまま、当たりだけ 44 */
function Credit({ credit, en, className }: { credit: TopicCredit; en: boolean; className: string }) {
    const photo = en ? "Photo: " : "写真: ";
    const sep = en ? ", " : "、";
    const a = `${HIT_44} rounded text-accent underline underline-offset-[3px] decoration-accent/45 hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`;
    return (
        <p className={`m-0 text-text-3 wrap-anywhere ${className}`} style={{ fontSize: "12px", lineHeight: "16px" }} data-testid="topic-credit">
            {/* ライセンス名の無い写真は、求められた表記をそのまま出す */}
            {credit.license || !credit.text ? `${photo}${credit.author}` : credit.text}
            {credit.license && <>{sep}{credit.licenseUrl
                ? <a href={credit.licenseUrl} target="_blank" rel="noopener noreferrer license" className={a}>{credit.license}</a> : credit.license}</>}
            {credit.license && credit.sourceUrl && <>{sep}<a href={credit.sourceUrl} target="_blank" rel="noopener noreferrer" className={a}>Wikimedia Commons</a></>}
        </p>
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
