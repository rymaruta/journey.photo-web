"use client";

import React from "react";
import dynamic from "next/dynamic";
import type { Photo } from "@/lib/data/photos";
import type { HomePlaceCard } from "@/lib/data/homePlaceTiles";
import type { HomeFirstSeats } from "@/lib/data/homeHero";
import type { HomeSeasonal } from "@/lib/data/spotTopics";
import { useSavedSpots } from "@/lib/hooks/useSavedSpots";
import { useIsWide } from "@/lib/hooks/useIsWide";
import { useReturnState } from "@/lib/hooks/useReturnState";
import { nextTabIndex } from "@/lib/utils/tabKeys";
import { ROUTES } from "@/lib/routes";
import HomeMosaic from "../HomeMosaic";
import SectionHead from "../SectionHead";
import SpotsEntry from "../SpotsEntry";
import StickyTabRow from "../StickyTabRow";
import TimelineFeed from "../TimelineFeed";
import FeedSkeleton from "./FeedSkeleton";
import DailyFeed, { useDailyFeed } from "./DailyFeed";
import { TAB_ON, TAB_OFF, TAB_BASE, TAB_ROW } from "../tabStyles";
import { MapIcon, PhotoIcon } from "@heroicons/react/24/outline";
import { EmptyState, ErrorState } from "../StateViews";
import PlaceTiles from "./PlaceTiles";
import MemberRail from "./MemberRail";
import HomeMoreRows from "./HomeMoreRows";
import HomePhotoGrid from "./HomePhotoGrid";
import { GUEST_FIRST_RING, MosaicSkeleton } from "./GuestHome";

/**
 * ストーリーの輪の列。**ホームの最初の JS に載せない**（マイページと同じ遅延読み込み・`UserProfileClient`）。
 * 投稿の下ごしらえ・ビューアまで抱える大きな部品で、未ログインでは何も描かない（静的書き出しの HTML にも出ない）
 */
const StoriesBar = dynamic(() => import("../stories/StoriesBar"), { ssr: false });

/**
 * ホームのタブ（ログインしている人だけ）。**順番が矢印キーの順番**。開いたときは「フォロー中」。
 * 2026-12-02（札 journey.photo-ios#796）: 「新着」は「おすすめ」の中へまとめ、タブを2つにした（迷う所を1つ減らす）。
 * URL の `?scope=all`（前の「新着」・写真を開く道 `?photo=` のあと）は「おすすめ」の面に新しい順で出す
 */
export const HOME_TABS = [
    { key: "following", ja: "フォロー中", en: "Following" },
    { key: "featured", ja: "おすすめ", en: "For you" },
] as const;
export type HomeTabKey = (typeof HOME_TABS)[number]["key"];
/** 日常の札（1枚も無ければ出さない）。写真の並びの元が違うので、`scope`（URL）には載せずここだけで持つ */
const DAILY_TAB = { key: "daily", ja: "日常", en: "Daily" } as const;
const HOME_PANEL_ID = "home-tabpanel";

/**
 * タブの面の最低の高さ＝「見えている高さ − 見出し − 切り替えの行（44＋線 1＋下の間 12）」（iOS の `ProfileTabScroll.minPageHeight`）。
 * 短い一覧へ替えても頁が縮んで送りの位置が詰められず、留まった行の真下から新しい一覧が始まる
 */
export const HOME_PANEL_MIN_HEIGHT = "calc(100dvh - var(--header-h) - 57px)";

/**
 * **ログインしている人のホーム**（札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」・案の模型 `memberHome`）。
 *
 *     （上のバー: メッセージ・お知らせ・メニュー＝`HeaderNav`）
 *     → ストーリーの輪 → タブ「フォロー中」「おすすめ」と、あれば「日常」（開いたときはフォロー中）
 *     → フォロー中: 写真を1枚ずつ。その場でいいね・コメント・送る・行きたい（`TimelineFeed`）。1枚目の下に行きたい場所の棚
 *     → おすすめ: 写真のひと回り → 今の季節の観光スポット → 場所の札 → 残りの写真
 *
 * 押す回数: フォロー中の新着を見る 約1.6画面送ってタブ → 開いてすぐ／フォロー中の写真にいいね 3回 → 1回。
 *
 * **PC（1024px 以上）は真ん中にフォロー中、右の柱（352）に自分、メッセージ、行きたい場所**（`MemberRail`）。
 * 柱はどちらのタブでも同じ（タブを替えても見出しと並びが横へ跳ねない）。写真の列は 640px（2026-12-26 の板。投稿するは上の帯にあるので柱には置かない）。
 *
 * 行きたい場所はここで1回だけ引いて、フォロー中（旗と棚）と柱に配る
 */
export default function MemberHome({ locale, userId, scope, onScope, recommended, allPhotos, loaded, failed, onRetry, placeCards, seasonal, map, firstPostIds, featured, offlineBand, firstSeats = null }: {
    locale: "ja" | "en";
    userId: string;
    scope: string;
    onScope: (next: HomeTabKey) => void;
    /** おすすめの面に並べる写真（おすすめの順。`?scope=all` のときは新しい順） */
    recommended: readonly Photo[];
    /** 公開の写真の全部（柱の「写真 N枚」と行きたい場所の名前） */
    allPhotos: readonly Photo[];
    loaded: boolean;
    failed: boolean;
    onRetry: () => void;
    placeCards: readonly HomePlaceCard[];
    seasonal: HomeSeasonal | null;
    map: React.ReactNode;
    firstPostIds: ReadonlySet<string>;
    /** 運営が選んだ写真の段（選ばれた写真があるときだけ・`FeaturedSections`） */
    featured: React.ReactNode;
    offlineBand: React.ReactNode;
    /** まだ写真の無い観光スポット（今週のお題の替わり・`HomeMoreRows`） */
    firstSeats?: HomeFirstSeats | null;
}) {
    const en = locale === "en";
    const spots = useSavedSpots(true, false);
    const wide = useIsWide();
    const daily = useDailyFeed(locale);
    const [dailyOpen, setDailyOpen] = React.useState(false);
    // 写真を見て「戻る」で帰ってきたら、日常のまま
    useReturnState("home:daily", dailyOpen, React.useCallback((v: unknown) => { if (v === true) setDailyOpen(true); }, []));
    const hasDaily = daily.items.length > 0;
    const tabs = React.useMemo(() => [...HOME_TABS, ...(hasDaily ? [DAILY_TAB] : [])], [hasDaily]);
    const active = dailyOpen && hasDaily ? "daily" : scope === "following" ? "following" : "featured";
    const pick = React.useCallback((key: (typeof tabs)[number]["key"]) => {
        setDailyOpen(key === "daily");
        if (key !== "daily") onScope(key);
    }, [onScope]);

    const onKeyDown = React.useCallback((e: React.KeyboardEvent<HTMLButtonElement>) => {
        const order = tabs.map((t) => t.key as string);
        const to = nextTabIndex(e.key, order.indexOf(active), order.length);
        if (to === null) return;
        e.preventDefault();          // 矢印での横スクロールを起こさない
        const next = tabs[to].key;
        pick(next);
        // roving tabindex なので、選んだタブへフォーカスも移す（移さないと次の Tab が一覧を飛ばす）
        document.getElementById(`home-tab-${next}`)?.focus();
    }, [active, tabs, pick]);

    const recommendedPanel = recommended.length === 0 ? (
        !loaded && !failed ? <MosaicSkeleton layout="column" />
            : !loaded && failed ? <ErrorState locale={locale} testId="home-error" title={en ? "Couldn't load photos" : "写真を読み込めませんでした"}
                          safe={en ? "Photos under Following are still there." : "「フォロー中」の写真は、そのまま見られます。"} onRetry={onRetry} />
                : <EmptyState icon={PhotoIcon} testId="gallery-empty" title={en ? "No photos yet" : "まだ写真がありません"}
                          message={en ? "Photos will appear here once they're posted.\nYou can find photo spots on the map." : "写真が投稿されると、ここに並びます。\n観光スポットは、地図から探せます。"}
                              lineAction={MapIcon} action={{ label: en ? "Explore shooting places" : "撮影地を地図で探す", href: ROUTES.MAP }} />
    ) : (
        <div className="flex flex-col gap-10 pt-5 pb-2">
            {featured}
            <HomeMosaic layout="column" photos={recommended.slice(0, GUEST_FIRST_RING) as Photo[]} locale={locale} priorityCount={3} firstPostIds={firstPostIds} />
            {/* 季節は写真のひと回りのすぐ後ろ（iOS のホームと同じ）、場所の札はその次（PC も真ん中。柱は自分の節が持つ） */}
            <SpotsEntry locale={locale} seasonal={seasonal} layout="column" />
            <PlaceTiles cards={placeCards} locale={locale} layout="column" />
            {recommended.length > GUEST_FIRST_RING && (
                <section aria-labelledby="home-rest-photos" data-testid="home-rest-photos">
                    <SectionHead id="home-rest-photos" eyebrow={en ? "Everyone's photos" : "みんなの写真"} title={en ? "More photos" : "ほかの写真"} className="mb-4" />
                    <HomePhotoGrid gridId="recommended" photos={recommended.slice(GUEST_FIRST_RING)} locale={locale} layout="column" moreLabel={en ? "Show more photos" : "写真をもっと見る"} />
                </section>
            )}
            <HomeMoreRows map={map} signedIn photos={allPhotos} firstSeats={firstSeats} locale={locale} layout="column" />
        </div>
    );

    return (
        <div className="lg:grid lg:grid-cols-[minmax(0,640px)_352px] lg:justify-between lg:gap-x-8 lg:items-start lg:pt-4" data-testid="home-member">
            <div className="w-full max-w-[592px] mx-auto lg:max-w-none">
                {offlineBand}
                <StoriesBar />
                {/* 切り替えは写真の一覧の頭。**下へ送ると見出しの下に留まる**（iOS の `pinnedFeedRow`・`StickyTabRow`） */}
                <StickyTabRow className="mb-1" resetKey={active}>
                    <div role="tablist" aria-label={en ? "Which photos" : "どの写真を見るか"} className={TAB_ROW} style={{ borderBottomWidth: 0 }}>
                        {tabs.map((t) => {
                            const on = active === t.key;
                            return (
                                <button key={t.key} type="button" role="tab" id={`home-tab-${t.key}`}
                                        aria-selected={on} aria-controls={HOME_PANEL_ID} tabIndex={on ? 0 : -1}
                                        onClick={() => pick(t.key)} onKeyDown={onKeyDown}
                                        className={`${TAB_BASE} ${on ? TAB_ON : TAB_OFF}`} style={{ touchAction: "manipulation" }}>
                                    {en ? t.en : t.ja}
                                </button>
                            );
                        })}
                    </div>
                </StickyTabRow>
                <div id={HOME_PANEL_ID} role="tabpanel" aria-labelledby={`home-tab-${active}`} style={{ minHeight: HOME_PANEL_MIN_HEIGHT }}>
                    {active === "daily" ? <DailyFeed feed={daily} locale={locale} /> : active === "following"
                        ? <div className="-mx-4 sm:mx-0"><TimelineFeed locale={locale} spots={spots} /></div>
                        : recommendedPanel}
                </div>
            </div>
            {/* **PC のときだけ組む**（2026-12-02 確かめ役）。CSS で隠すだけだと、スマホでも見えない柱がフォローの数（`GET /users/{自分}/follow`）と
                行きたい場所の札を引いていた。幅は `useIsWide`（静的な HTML と最初の描画はスマホの形） */}
            {wide && (
                <aside className="hidden lg:block lg:sticky lg:top-[calc(var(--header-h)_+_16px)] lg:max-h-[calc(100vh_-_var(--header-h)_-_var(--bottom-bar-h,84px)_-_32px)] lg:overflow-y-auto no-scrollbar pt-3"
                       data-testid="home-rail" aria-label={en ? "You" : "あなた"}>
                    <MemberRail userId={userId} locale={locale} photos={allPhotos} spots={spots} />
                </aside>
            )}
        </div>
    );
}

/**
 * **ログインを確かめている間の骨組み**（ログインしていそうな端末だけに出る・`lib/utils/signedInHint.ts`）。
 * ログインのあとのホームと同じ並び（輪の列 → タブの行 → 投稿の形）で高さを取り、確かめ終わって中身に替わっても位置が飛ばない
 */
export function MemberHomeSkeleton({ locale }: { locale: "ja" | "en" }) {
    // 本物（`MemberHome`）と同じグリッドと真ん中の段の幅。確かめ終わって中身に替わっても横へ跳ばない
    return (
        <div className="lg:grid lg:grid-cols-[minmax(0,640px)_352px] lg:justify-between lg:gap-x-8 lg:items-start lg:pt-4" aria-busy="true">
            <div className="w-full max-w-[592px] mx-auto lg:max-w-none">
                {/* 輪は自分の1つ（ログインした人の輪の列はまず自分から） */}
                <div aria-hidden="true" className="flex py-2" style={{ minHeight: 96 }}>
                    <span className="rounded-full bg-surface-4" style={{ width: 66, height: 66 }} />
                </div>
                <div aria-hidden="true" className="border-b border-line mb-1" style={{ height: 45 }} />
                <div className="-mx-4 sm:mx-0"><FeedSkeleton locale={locale} /></div>
            </div>
        </div>
    );
}

