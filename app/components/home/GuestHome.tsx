"use client";

import React from "react";
import type { Photo } from "@/lib/data/photos";
import type { HomePlaceCard } from "@/lib/data/homePlaceTiles";
import type { HomeSeasonal } from "@/lib/data/spotTopics";
import { ROUTES } from "@/lib/routes";
import { track } from "@/lib/utils/analytics";
import { HIDE_ON_ANDROID_ATTR } from "@/lib/utils/androidHide";
import HomeMosaic, { MOSAIC_PAGE_GRID } from "../HomeMosaic";
import SectionHead from "../SectionHead";
import { TextLink } from "../SpotList";
import SpotsEntry from "../SpotsEntry";
import SignUpBenefits from "../SignUpBenefits";
import { APP_STORE_URL } from "../AppInstallCard";
import { ArrowTopRightOnSquareIcon, MapIcon, PhotoIcon } from "@heroicons/react/24/outline";
import { EmptyState, ErrorState } from "../StateViews";
import PlaceTiles from "./PlaceTiles";
import HomePhotoGrid from "./HomePhotoGrid";
import HomeMoreRows from "./HomeMoreRows";
import HomeHero from "./HomeHero";
import HomeWeeklyPicks, { useWeeklyPicks } from "./HomeWeeklyPicks";
import HomeFirstSeats from "./HomeFirstSeats";
import { homeHeroCandidates, type HeroSetting } from "@/lib/utils/homeHeroPhoto";
import { picksWithoutHero } from "@/lib/utils/weeklyPicks";
import type { HomeHeroData, HomeStats, HomeFirstSeats as FirstSeats } from "@/lib/data/homeHero";

/** 最初の写真のひと回り（大きく1枚 → 2枚 → 2枚）。残りは「ほかの新しい写真」の格子へ */
export const GUEST_FIRST_RING = 5;
/** 最初に読む写真の数（大きい1枚＋最初の2枚の段・`HomeMosaic` と同じ） */
const PRIORITY = 3;

/** 読み込み中の写真のひと回りの骨組み。**高さを先に取る**（大きい1枚と2枚の段が2つ・`HomeMosaic` と同じ組み） */
export function MosaicSkeleton({ layout = "page" }: { layout?: "page" | "column" }) {
    const page = layout === "page";
    const bar = (width: number, height: number, top: number) => <div className="rounded-xs bg-surface-4" style={{ width, height, marginTop: top }} />;
    return (
        <div aria-hidden="true" data-testid="home-mosaic-skeleton" className={`grid grid-cols-1 gap-y-5 ${page ? `lg:gap-y-4 ${MOSAIC_PAGE_GRID}` : ""}`}>
            <div className={page ? "lg:row-span-2" : ""}>
                <div className="rounded-xl bg-surface-4" style={{ aspectRatio: "4 / 3" }} />
                {bar(140, 18, 12)}{bar(96, 12, 8)}
            </div>
            {[0, 1].map((k) => (
                <div key={k} className="grid grid-cols-2 gap-x-3">
                    {[0, 1].map((n) => (
                        <div key={n}>
                            <div className="rounded-xl bg-surface-4" style={{ aspectRatio: "4 / 3" }} />
                            {bar(96, 18, 12)}{bar(72, 12, 8)}
                        </div>
                    ))}
                </div>
            ))}
        </div>
    );
}

/**
 * **ログインしていない人のホーム**（札 journey.photo-ios#796。2026-12-26 の板 Home で組み直した）。
 *
 *     大きな写真と「探す」（`HomeHero`）
 *     → 今週のN枚 → みんなの写真（大きく1枚＋4枚）→ 場所から探す（6県）→ 今の季節の観光スポット
 *     → ほかの探し方（日本地図、スワイプ、今週のお題）→ ほかの新しい写真 → 写真から探す（撮影地、カテゴリ、機材、タグ）
 *     → 写真を募集中と「登録するとできること」
 *     （この下の「観光スポットを県から探す」は `app/page.tsx` の `HomeSpotEntry`）
 *
 * **PC は 1120 の幅いっぱいに1列で積む**（以前は左 640 の列＋右の柱で、柱が箱の中で送る形だった）。
 * 区画の間はスマホ 40、PC 64。登録のボタンは上の帯と「登録するとできること」にあるので、最初の画面には置かない。
 *
 * 写真が届く前（ビルド時の控えも空）は骨組み、取れなかったら「もう一度」、0枚なら空の知らせ。
 * 写真が少ない（ひと回りに満たない）ときは「新しい写真は、今はこの N 枚です」と言い、撮影地の地図へつなぐ
 */
export default function GuestHome({ locale, heading, hero = null, heroSetting, stats = null, builtAt = 0, firstSeats = null, photos, loaded, failed, onRetry, placeCards, seasonal, map, firstPostIds, offlineBand, discover = null }: {
    locale: "ja" | "en";
    /** 見出し（h1）と一言。描くのは親（見出しは HTML に1つだけ） */
    heading: React.ReactNode;
    /**
     * 最初の画面の大きな写真。写真がいちばん大きな絵になるので、下の写真の並びは先に読まない（`priorityCount` 0）
     */
    hero?: HomeHeroData | null;
    /** 大きな写真の管理者の設定（固定かランダム）。無ければ既定の1枚を固定（`DEFAULT_HERO_SETTING`） */
    heroSetting?: HeroSetting;
    /** 写真の下の数（観光スポット・国と地域・都道府県）。数えられなかったら `null` で行ごと出さない */
    stats?: HomeStats | null;
    /** ビルドの時刻（ミリ秒）。「今週の5枚」の「今週」を、載る前はこの時刻で決める（`useWeeklyPicks`） */
    builtAt?: number;
    /** 最初の1枚の席（利用者の写真がまだ無い季節の観光スポット・ビルド時に選ぶ）。無ければ節を出さない */
    firstSeats?: FirstSeats | null;
    /** 並べる写真（新着の順） */
    photos: readonly Photo[];
    loaded: boolean;
    failed: boolean;
    onRetry: () => void;
    placeCards: readonly HomePlaceCard[];
    seasonal: HomeSeasonal | null;
    map: React.ReactNode;
    firstPostIds: ReadonlySet<string>;
    offlineBand: React.ReactNode;
    /** カテゴリ・撮影地・機材・タグの入口（`DiscoverRail`。トップから集約ページへのリンクはここだけ） */
    discover?: React.ReactNode;
}) {
    const en = locale === "en";
    // 最初の画面に大きく出す利用者の写真（ひゃんさん「ドカンとユーザの写真」）。
    // **最初に描いたときに決めて、あとは変えない**（ビルドの時刻と、HTML に入った写真で選ぶ。後から届いた写真で
    // 大きな写真が入れ替わると、いちばん目立つ所がちらつく）。季節に合う写真が無ければ観光スポットの写真のまま
    // 2026-12-16 夜から、管理者の設定（固定かランダム）で決める。ランダムのときは候補を全部焼き、開いたときに1枚を見せる（`HomeHero`）
    const [heroPhotos] = React.useState(() => (hero ? homeHeroCandidates(photos, builtAt, hero.season, heroSetting) : []));
    // 1枚に決まっているときだけ、その写真を今週の5枚から外す（ランダムはどれが出るか描くときに分からない）
    const heroId = heroPhotos.length === 1 ? heroPhotos[0].photo.id : null;
    const heroIds = React.useMemo(() => new Set(heroPhotos.map((h) => h.photo.id)), [heroPhotos]);
    // 今週の5枚（頁27 の 27c）。大きな写真は外し、選んだ写真は下の新着から外す（同じ画面に同じ写真を2度出さない）
    const rawPicks = useWeeklyPicks(photos, builtAt);
    const picks = React.useMemo(() => picksWithoutHero(rawPicks, heroId), [rawPicks, heroId]);
    const newest = React.useMemo(() => {
        // 大きく出す写真（ランダムなら候補の全部）は、新着からいつも外す（いちばん上と同じ写真を、すぐ下にまた出さない）
        const base = heroIds.size > 0 ? photos.filter((p) => !heroIds.has(p.id)) : photos;
        if (!picks) return base;
        const picked = new Set(picks.photos.map((p) => p.id));
        const left = base.filter((p) => !picked.has(p.id));
        // 今週の5枚まで外すと新着のひと回りに満たないときは、そちらは外さない（新着が空や数枚になるより、重なる方がまし）
        return left.length >= GUEST_FIRST_RING ? left : base;
    }, [photos, picks, heroIds]);
    const first = newest.slice(0, GUEST_FIRST_RING) as Photo[];
    const rest = newest.slice(GUEST_FIRST_RING);
    const few = newest.length > 0 && newest.length < GUEST_FIRST_RING;

    const latest = newest.length > 0 ? (
        <>
            <HomeMosaic photos={first} locale={locale} priorityCount={hero ? 0 : PRIORITY} firstPostIds={firstPostIds} />
            {few && (
                <div className="mt-4" data-testid="home-few">
                    <p className="m-0 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>
                        {en ? `${newest.length} new ${newest.length === 1 ? "photo" : "photos"} for now. You can also see photos of tourist spots.`
                            : `新しい写真は、今はこの${newest.length}枚です。観光スポットの写真も見られます。`}
                    </p>
                    <TextLink href={ROUTES.MAP}>{en ? "Explore shooting places" : "撮影地を地図で探す"}</TextLink>
                </div>
            )}
        </>
    ) : !loaded && !failed ? (
        <MosaicSkeleton />
    ) : !loaded && failed ? (
        <ErrorState locale={locale} testId="home-error" title={en ? "Couldn't load photos" : "写真を読み込めませんでした"}
                          safe={en ? "You can still look for tourist spots below." : "観光スポットは、このまま下から探せます。"} onRetry={onRetry} />
    ) : (
        // 文言と一手は iOS のホームと同じ（`GalleryView.feedEmptyState`・`Labels.Gallery.empty`）
        <EmptyState icon={PhotoIcon} testId="gallery-empty" title={en ? "No photos yet" : "まだ写真がありません"}
                          message={en ? "Photos will appear here once they're posted.\nYou can find photo spots on the map." : "写真が投稿されると、ここに並びます。\n観光スポットは、地図から探せます。"}
                    lineAction={MapIcon} action={{ label: en ? "Explore shooting places" : "撮影地を地図で探す", href: ROUTES.MAP }} />
    );

    // アプリへの1行。アプリは iPhone 用なので Android には行ごと出さない（`AppInstallCard` と同じ）
    const app = (
        <div className="flex items-center justify-between gap-3 mt-1 lg:mt-2" data-testid="home-cta" {...{ [HIDE_ON_ANDROID_ATTR]: "" }}>
            <p className="m-0 text-text-3" style={{ fontSize: "13px", lineHeight: "18px" }}>{en ? "Also on iPhone" : "iPhone のアプリでも見られます"}</p>
            <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" data-testid="home-cta-app"
               onClick={() => track("app_store_click", { placement: "home" })}
               className="shrink-0 inline-flex items-center gap-1 min-h-[44px] font-semibold text-accent hover:text-accent-strong no-underline transition-colors rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
               style={{ fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" }}>
                {en ? "Open in the app" : "アプリで開く"}
                <ArrowTopRightOnSquareIcon aria-hidden="true" className="shrink-0" style={{ width: 16, height: 16 }} />
            </a>
        </div>
    );

    return (
        <div data-testid="home-guest" className="mx-auto w-full max-w-[592px] lg:max-w-none">
            {/* 圏外の帯は、大きな写真があるときもいちばん上に出す（写真の下に置くと、スクロールするまで「もう一度」が見えない） */}
            {offlineBand}
            {hero ? <HomeHero hero={hero} photos={heroPhotos} stats={stats} heading={heading} app={app} locale={locale} />
                  : <div className="pt-6 lg:pt-10">{heading}{app}</div>}

            <div className="mt-10 lg:mt-16 flex flex-col gap-10 lg:gap-16">
                <HomeWeeklyPicks picks={picks} locale={locale} firstPostIds={firstPostIds} />

                <section aria-labelledby="home-latest" className="home-reveal" data-testid="home-latest">
                    <SectionHead id="home-latest" eyebrow={en ? "New" : "新着"} title={en ? "Everyone's photos" : "みんなの写真"} className="mb-4" testId="home-latest-head" />
                    {latest}
                </section>

                <PlaceTiles cards={placeCards} locale={locale} />
                <SpotsEntry locale={locale} seasonal={seasonal} />
                <HomeMoreRows map={map} signedIn={false} photos={photos} firstSeats={firstSeats} locale={locale} />

                {rest.length > 0 && (
                    <section aria-labelledby="home-more-photos" className="home-reveal" data-testid="home-more-photos">
                        <SectionHead id="home-more-photos" eyebrow={en ? "Everyone's photos" : "みんなの写真"} title={en ? "More new photos" : "ほかの新しい写真"} className="mb-4" testId="home-more-head" />
                        <HomePhotoGrid gridId="new" photos={rest} locale={locale} moreLabel={en ? "Show more new photos" : "新しい写真をもっと見る"} />
                    </section>
                )}

                {discover}

                <div className="flex flex-col gap-4 lg:gap-6">
                    <HomeFirstSeats seats={firstSeats} locale={locale} />
                    <SignUpBenefits locale={locale} />
                </div>
            </div>
        </div>
    );
}
