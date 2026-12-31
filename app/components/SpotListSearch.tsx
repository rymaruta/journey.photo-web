"use client";

import React from "react";
import Link from "next/link";
import { ChevronDownIcon, ChevronRightIcon, MagnifyingGlassIcon, MapPinIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { ROUTES } from "@/lib/routes";
import { OVERSEAS_SLUG } from "@/lib/data/prefectures";
import { SEARCH_FIELD, SEARCH_FIELD_STYLE, SEARCH_ICON, SEARCH_ICON_STYLE } from "./fieldStyles";
import { JUMP_STICKY } from "./SpotJumpBand";
import OfflineBand from "./OfflineBand";
import { SpotLineRows, type SpotRow } from "./SpotRows";
import { LoadingState, STATE_LAYOUT, STATE_RETRY_CLASS, StateMark, StateMessage, StateTitle } from "./StateViews";
import { useSpotSearchIndex } from "@/lib/hooks/useSpotSearchIndex";
import { useUrlSearch } from "@/lib/hooks/useUrlSearch";
import { useSearchTracking } from "@/lib/hooks/useSearchTracking";
import { searchSpotList, matchSpotAreas, type SpotAreaLike } from "@/lib/utils/spotListSearch";
import { spotRowThumbPath } from "@/lib/utils/spotThumbPath";
import { withNextHistoryState } from "@/lib/utils/historyState";
import { isImeKey } from "@/lib/utils/ime";
import type { SpotSearchRow } from "@/lib/utils/spots";

/**
 * **撮影スポット一覧（`/spots`）の検索窓**（2026-11-09 owner「撮影スポットを探す一覧に検索窓がほしい」）。
 * 検索の規則は `lib/utils/spotListSearch.ts`（iOS もこの規則に合わせる・`docs/spot-list-search.md`）。
 *
 * ## 2026-11-09 判断
 *
 * - **索引は新しく作らない。** 「さがす」・地図と同じ名前だけの索引（`/app/data/spot-search.json`・約130KB）を
 *   `useSpotSearchIndex` で**語が入ったときに1回だけ**取る。探さない人には1バイトも増えない（新しい API・費用なし）
 * - **静的HTMLの県の一覧は消さない。** 検索の表示はクライアントだけで、`children`（県の一覧と切り口の節）は
 *   最初から HTML に在る。結果があるあいだだけ `hidden` にする（DOM には残る）
 * - **入力は `?q=` に残す**（`history.replaceState`・履歴は積まない）。スポットを開いて戻ると復元され、URL を共有できる。
 *   `useSearchParams` は静的書き出しで一覧の静的HTMLを空にするので使わない（`useUrlSearch`）。
 *   書くのは 250ms の間を置く（Safari は `replaceState` を 30秒に100回までしか許さない）。結果のリンクを押す直前に流す
 * - **変換中（IME の確定前）は絞らない。** `compositionend` で絞る。確定の Enter はキーボードを閉じるだけ
 * - **語は外へ送らない**（`spots_search`＝長さと件数だけ）
 * - 0件と失敗のときは県の一覧を残し、そこから探せるようにする
 *
 * ## 頁の並び（2026-12-26 の板 Spots_entry）
 *
 * 題と検索欄（左）・今の季節の棚（右）→ 県の一覧など → 写真の出典、の入れ物もここが持つ。検索の状態で隠す物が
 * 画面の幅で違うため: 結果があるあいだ、電話は下を全部、PC は近道と県の一覧だけを隠す（棚は右に残り、
 * 棚の写真の作者とライセンスを示す「写真の出典」も一緒に残す）。0件と失敗の知らせは検索欄のすぐ下
 */

/** 最初に出す件数と、「さらに表示」で足す件数 */
export const SPOT_LIST_PAGE = 30;
/** URL へ書くまでの間（ミリ秒） */
const URL_WRITE_MS = 250;

/** 索引の1行 → 一覧の行。写真は、索引の写真が小さい版（`spotRowThumbPath`）のときだけ（大きい写真は読まない） */
function toRow(r: SpotSearchRow): SpotRow {
    return {
        slug: r.s, name: r.n, region: r.g,
        ...(r.image?.src === spotRowThumbPath(r.s) ? { thumb: true as const } : {}),
    };
}

/** URL の `?q=` を書き換える（履歴は積まない。Next の内部の state は持ち越す） */
function writeQueryToUrl(q: string): void {
    try {
        const url = new URL(window.location.href);
        if (q) url.searchParams.set("q", q); else url.searchParams.delete("q");
        const next = url.pathname + url.search + url.hash;
        if (next === window.location.pathname + window.location.search + window.location.hash) return;
        window.history.replaceState(withNextHistoryState({}), "", next);
    } catch {
        // URL に残せなくても、検索そのものは動く
    }
}

/** 検索に当たった地域の行（「山口県の観光スポット　63か所 ›」・高さ 56） */
function AreaRow({ area, isJa }: { area: SpotAreaLike; isJa: boolean }) {
    const n = area.count.toLocaleString("en-US");
    return (
        <Link href={ROUTES.SPOT_AREA(area.slug)} prefetch={false}
              className="flex items-center gap-3 min-h-[56px] px-4 py-2 rounded-xl bg-surface ring-1 ring-inset ring-line-strong text-white hover:bg-white/10 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
            <MapPinIcon aria-hidden="true" className="shrink-0 w-5 h-5 text-accent" />
            <span className="flex-1 min-w-0 font-serif text-lg font-bold wrap-anywhere">
                {isJa ? `${area.name}の観光スポット` : area.slug === OVERSEAS_SLUG ? "Photo spots outside Japan" : `Photo spots in ${area.nameEn}`}
            </span>
            <span className="shrink-0 text-sm tabular-nums text-text-2">{isJa ? `${n}か所` : `${n} spot${area.count === 1 ? "" : "s"}`}</span>
            <ChevronRightIcon aria-hidden="true" className="shrink-0 w-4 h-4 text-text-3" />
        </Link>
    );
}

/** 結果の中の小さい題（12・600・灰） */
const SMALL_HEAD = "m-0 text-xs font-semibold text-text-2";

export default function SpotListSearch({ areas, isJa, head, jump, shelf, credits, children }: {
    areas: Array<SpotAreaLike>;
    isJa: boolean;
    /** 題と導入文（検索欄の上） */
    head?: React.ReactNode;
    /** 頁の中の近道（検索欄の下） */
    jump?: React.ReactNode;
    /** 今の季節の棚（PC は右の柱） */
    shelf?: React.ReactNode;
    /** 写真の出典（頁の下） */
    credits?: React.ReactNode;
    /** 県の一覧と切り口の節（サーバーで描いた静的HTML）。検索結果があるあいだだけ隠す */
    children: React.ReactNode;
}) {
    const urlQ = new URLSearchParams(useUrlSearch()).get("q") ?? "";
    /** 入力欄に見えている文字 */
    const [draft, setDraft] = React.useState("");
    /** 絞り込みに使う語（変換中は動かさない） */
    const [applied, setApplied] = React.useState("");
    const composingRef = React.useRef(false);
    /** 人が打った（または消した）ことがあるか。**復元された `?q=` では計測しない**（打っていない人を数えない） */
    const [typed, setTyped] = React.useState(false);
    /** 「さらに表示」のあとに、フォーカスを移したい行の番号（新しく出た最初の行） */
    const focusRowRef = React.useRef<number | null>(null);
    const rowsBoxRef = React.useRef<HTMLDivElement>(null);
    /** 最後に URL へ書いた（または URL から受けた）値。これと違う `?q=` は外から変わったもの */
    const syncedRef = React.useRef("");
    const inputRef = React.useRef<HTMLInputElement>(null);

    // URL → 入力欄（最初の読み込み・戻る・ほかの導線で `?q=` が変わったとき）
    React.useEffect(() => {
        if (urlQ === syncedRef.current) return;
        syncedRef.current = urlQ;
        setDraft(urlQ);
        setApplied(urlQ);
    }, [urlQ]);

    // 入力欄 → URL（間を置いて書く）。流す関数は結果のリンクを押す直前にも呼ぶ
    const appliedRef = React.useRef(applied);
    React.useEffect(() => { appliedRef.current = applied; }, [applied]);
    const flushUrl = React.useCallback(() => {
        const q = appliedRef.current.trim();
        if (q === syncedRef.current) return;
        syncedRef.current = q;
        writeQueryToUrl(q);
    }, []);
    React.useEffect(() => {
        const t = setTimeout(flushUrl, URL_WRITE_MS);
        return () => clearTimeout(t);
    }, [applied, flushUrl]);

    const q = applied.trim();
    const { rows, failed: readFailed, retry } = useSpotSearchIndex(q);
    const hits = React.useMemo(() => (q && rows ? searchSpotList(rows, q) : []), [rows, q]);
    const areaHits = React.useMemo(() => (q ? matchSpotAreas(areas, q) : []), [areas, q]);
    // 索引が届く前の 0 を「0件」として数えない
    useSearchTracking(rows && typed ? q : "", hits.length, "spots_search");

    /** 開いた件数。**語が変わったら自然に戻る**（effect で戻さない） */
    const [more, setMore] = React.useState<{ q: string; n: number }>({ q: "", n: SPOT_LIST_PAGE });
    const shownCount = more.q === q ? more.n : SPOT_LIST_PAGE;
    const shown = hits.slice(0, shownCount);
    // 「さらに表示」を押したら、新しく出た最初の行へフォーカスを移す（押したボタンは消えることがある。キーボード・読み上げで迷子にしない）
    React.useEffect(() => {
        const i = focusRowRef.current;
        if (i === null) return;
        focusRowRef.current = null;
        rowsBoxRef.current?.querySelectorAll<HTMLElement>("a")[i]?.focus();
    }, [shownCount]);

    /**
     * 索引を読めなかったことがあり、まだ読めていない。**読み直している間も失敗の帯を出したまま**にする
     * （帯と一覧を引っ込めて骨組みに替えると、駄目だったときにまた戻って、画面が2回跳ねる）
     */
    const [trouble, setTrouble] = React.useState(false);
    if (readFailed && !trouble) setTrouble(true);
    if (rows && trouble) setTrouble(false);

    const searching = !!q;
    const failed = searching && !rows && (readFailed || trouble);
    const hasHits = hits.length > 0;
    const empty = searching && !!rows && !hasHits;
    /** 索引を待っているあいだ（語はある・まだ0件とも言えない）。一覧を戻すと、届いた瞬間にまた隠れて画面が跳ねる */
    const waiting = searching && !rows && !failed;
    /** 結果が県の一覧の場所を取っているか */
    const covering = hasHits || waiting;
    const n = hits.length.toLocaleString("en-US");
    const failedTitle = isJa ? "検索の準備ができませんでした" : "Couldn't load the search data";
    const statusText = !searching ? ""
        : failed ? failedTitle
            : waiting ? (isJa ? "探しています" : "Searching")
                : empty
                    ? (isJa ? `「${q}」の観光スポットは見つかりませんでした` : `No photo spots found for "${q}"`)
                    : (isJa ? `「${q}」の観光スポットが ${n}か所見つかりました。` : `${n} photo spot${hits.length === 1 ? "" : "s"} found for "${q}".`);
    const clear = () => {
        composingRef.current = false;
        setDraft(""); setApplied(""); setTyped(true);
        inputRef.current?.focus();
    };
    const areaList = areaHits.length > 0 && (
        <div className="mt-5" data-testid="spots-search-areas">
            <p className={SMALL_HEAD}>{isJa ? "地域の一覧を見る" : "Browse by area"}</p>
            <ul className={`grid grid-cols-1 gap-2 lg:gap-x-10 mt-2 mb-0 p-0 ${covering ? "lg:grid-cols-2" : ""}`} style={{ listStyle: "none" }}>
                {areaHits.map((a) => <li key={a.slug}><AreaRow area={a} isJa={isJa} /></li>)}
            </ul>
        </div>
    );
    const label = isJa ? "観光スポットを検索" : "Search photo spots";

    return (
        <>
            {/* スマホは2つの箱を解く（跳ぶチップの帯が、下の一覧を流しているあいだも上に残る） */}
            <div className="max-lg:contents lg:grid lg:grid-cols-2 lg:gap-x-10 lg:items-start xl:grid-cols-[minmax(0,1fr)_560px] xl:gap-x-16">
                <div className="min-w-0 max-lg:contents">
                    {head}
                    <form role="search" aria-label={label} className="mt-4 lg:mt-5" data-testid="spots-search"
                          onSubmit={(e) => { e.preventDefault(); inputRef.current?.blur(); }}>
                        <div className="relative max-lg:max-w-2xl">
                            <label htmlFor="spots-search-input" className="sr-only">{label}</label>
                            <MagnifyingGlassIcon aria-hidden="true" className={SEARCH_ICON} style={SEARCH_ICON_STYLE} />
                            <input
                                ref={inputRef}
                                id="spots-search-input"
                                name="q"
                                type="search"
                                value={draft}
                                data-testid="spots-search-input"
                                onChange={(e) => {
                                    setDraft(e.target.value);
                                    setTyped(true);
                                    // 変換中かは**イベント自身**（`isComposing`）を優先する。`compositionend` が来ずに ref が `true` のまま
                                    // 固まっても（端末・キーボードによる）、次の入力で絞り込みが動く。値が無い環境だけ ref を見る
                                    const native = e.nativeEvent as { isComposing?: boolean };
                                    const composing = typeof native.isComposing === "boolean" ? native.isComposing : composingRef.current;
                                    composingRef.current = composing;
                                    if (!composing) setApplied(e.target.value);
                                }}
                                onBlur={(e) => {
                                    // 変換の途中で離れても、絞り込みは入力欄の字に追いつく
                                    composingRef.current = false;
                                    setApplied(e.currentTarget.value);
                                }}
                                onCompositionStart={() => { composingRef.current = true; }}
                                onCompositionEnd={(e) => {
                                    composingRef.current = false;
                                    setTyped(true);
                                    setApplied(e.currentTarget.value);
                                }}
                                onKeyDown={(e) => {
                                    // 確定キー（iPhone では「検索」）でキーボードを閉じる。結果は打つたびに出ている。変換の確定の Enter は除く
                                    if (e.key === "Enter" && !isImeKey(e.nativeEvent)) { e.preventDefault(); e.currentTarget.blur(); }
                                }}
                                enterKeyHint="search"
                                autoComplete="off"
                                autoCapitalize="off"
                                autoCorrect="off"
                                spellCheck={false}
                                placeholder={isJa ? "観光スポット名、県、エリア" : "Spot, prefecture or area"}
                                className={SEARCH_FIELD}
                                style={SEARCH_FIELD_STYLE}
                            />
                            {draft && (
                                <button type="button" data-testid="spots-search-clear"
                                        aria-label={isJa ? "検索を消す" : "Clear search"}
                                        onClick={clear}
                                        className="absolute right-0 top-1/2 -translate-y-1/2 inline-flex items-center justify-center rounded-full text-text-3 hover:text-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                        style={{ width: "44px", height: "44px", touchAction: "manipulation" }}>
                                    <XMarkIcon aria-hidden="true" className="w-4 h-4" />
                                </button>
                            )}
                        </div>
                    </form>
                    {/* 失敗と0件は、欄のすぐ下（結果のリンクを押す直前に、いまの語を URL へ流すのは下の結果と同じ） */}
                    {(failed || empty) && (
                        <div data-testid="spots-search-results" onClickCapture={flushUrl}>
                            {failed && (
                                <OfflineBand className="mt-3" locale={isJa ? "ja" : "en"} testId="spots-search-failed" onRetry={retry} busy={!readFailed}
                                    failed={{
                                        title: isJa ? <><span className="inline-block">検索の準備が</span><span className="inline-block">できませんでした</span></> : failedTitle,
                                        note: isJa ? "下の一覧は使えます" : "You can still use the lists below",
                                    }} />
                            )}
                            {empty && (
                                <div className={`${STATE_LAYOUT} !px-2 !pt-8 !pb-2`} data-testid="spots-search-empty">
                                    <StateMark icon={MagnifyingGlassIcon} tone="accent" />
                                    <StateTitle level={2} text={isJa ? `「${q}」の観光スポットは\n見つかりませんでした` : `No photo spots found for "${q}"`} />
                                    <StateMessage>
                                        {isJa ? "県名や市区町村名、ひらがなでも探せます。\n下の一覧から、地域を選んでも探せます。" : "Try a prefecture, a city or the reading in kana.\nYou can also pick an area from the lists below."}
                                    </StateMessage>
                                    <button type="button" onClick={clear} className={`mt-2 ${STATE_RETRY_CLASS}`} style={{ touchAction: "manipulation" }}>
                                        {isJa ? "検索を消す" : "Clear search"}
                                    </button>
                                </div>
                            )}
                            {areaList}
                        </div>
                    )}
                    {jump && <div hidden={covering} className={`${JUMP_STICKY} ${empty ? "mt-8" : failed ? "mt-6" : "mt-3 lg:mt-4"}`}>{jump}</div>}
                </div>
                {shelf && <div className={`min-w-0 mt-8 lg:mt-0 ${covering ? "max-lg:hidden" : ""}`} data-testid="spots-shelf-column">{shelf}</div>}
            </div>

            {/* 🔴 件数の読み上げ欄は**常に描き、中身だけ入れ替える**（語が入ったときに初めて描くと、読み上げが最初の知らせを拾わない）。
                見えるのは結果と「探しています」だけ。失敗と0件は、欄のすぐ下の知らせが同じことを目に見せる */}
            <p role="status" aria-live="polite" data-testid="spots-search-status"
               className={covering ? "m-0 mt-4 lg:mt-10 text-sm text-text-2 tabular-nums wrap-anywhere" : "sr-only"}>
                {statusText}
            </p>

            {covering && (
                // 結果のリンクを押す直前に、いまの語を URL へ流す（押したあとの `pushState` に上書きされない・戻ると復元される）
                <div data-testid="spots-search-results" onClickCapture={flushUrl}>
                    {areaList}
                    <p className={`${SMALL_HEAD} mt-6 mb-1`}>{isJa ? "観光スポット" : "Photo spots"}</p>
                    {hasHits && <div ref={rowsBoxRef}><SpotLineRows rows={shown.map(toRow)} isJa={isJa} columns={2} /></div>}
                    {waiting && (
                        // 結果の行と同じ形の骨組み（PC は2列）。読み上げは上の「探しています」が言う
                        <div aria-hidden="true" className="lg:grid lg:grid-cols-2 lg:gap-x-10" data-testid="spots-search-waiting">
                            <LoadingState kind="places" testId="spots-search-bones" />
                            <LoadingState kind="places" testId="spots-search-bones" className="max-lg:hidden" />
                        </div>
                    )}
                    {hits.length > shownCount && (
                        <button type="button" data-testid="spots-search-more"
                                onClick={() => { focusRowRef.current = shownCount; setMore({ q, n: shownCount + SPOT_LIST_PAGE }); }}
                                className={`mt-4 w-full ${STATE_RETRY_CLASS}`}>
                            {isJa ? "さらに表示する" : "Show more"}
                            <span className="font-normal tabular-nums text-text-3">{isJa ? `残り${(hits.length - shownCount).toLocaleString("en-US")}か所` : `${(hits.length - shownCount).toLocaleString("en-US")} left`}</span>
                            <ChevronDownIcon aria-hidden="true" className="w-5 h-5" />
                        </button>
                    )}
                </div>
            )}

            {/* 静的HTMLの一覧。**消さずに隠す**（クローラー向けのリンクを HTML に残す）。結果があるあいだだけ隠す */}
            <div hidden={covering} data-testid="spots-default-list" className="[&_h2]:scroll-mt-[calc(var(--header-h)+84px)] lg:[&_h2]:scroll-mt-[calc(var(--header-h)+40px)]">
                {children}
            </div>
            {credits && <div className={covering ? "max-lg:hidden" : undefined} data-testid="spots-credits">{credits}</div>}
        </>
    );
}
