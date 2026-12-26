"use client";

import React from "react";
import Link from "next/link";
import type { Photo } from "@/lib/data/photos";
import type { HomePlaceCard } from "@/lib/data/homePlaceTiles";
import type { HomeSeasonal } from "@/lib/data/spotTopics";
import { ROUTES } from "@/lib/routes";
import { SIGNUP_BENEFITS_SIGNUP } from "@/lib/auth/signupBenefits";
import { track } from "@/lib/utils/analytics";
import { HIDE_ON_ANDROID_ATTR } from "@/lib/utils/androidHide";
import HomeMosaic from "../HomeMosaic";
import SectionHead from "../SectionHead";
import SpotsEntry from "../SpotsEntry";
import SignUpBenefits from "../SignUpBenefits";
import { APP_STORE_URL } from "../AppInstallCard";
import { PhotoIcon } from "@heroicons/react/24/outline";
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

/** 最初の写真のひと回り（大きく1枚 → 2枚 → 2枚）。この後ろに場所の札が来る */
export const GUEST_FIRST_RING = 5;
/** 最初に読む写真の数（大きい1枚＋最初の2枚の段・`HomeMosaic` と同じ） */
const PRIORITY = 3;

/** 白の主ボタンと線のボタン（板 03: 主 白・副 線。高さ 44） */
// 押したときに少し沈む（2026-12-16 ひゃんさん「モダンに」。動きを減らす設定では沈まない）
export const HOME_BTN = "flex-1 lg:flex-none inline-flex items-center justify-center rounded-full font-semibold no-underline whitespace-nowrap px-[18px] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent transition-transform duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100";
export const HOME_BTN_STYLE: React.CSSProperties = { minHeight: 44, fontSize: "15px", lineHeight: "20px", touchAction: "manipulation" };

/** 読み込み中の写真のひと回りの骨組み。**高さを先に取る**（大 16:9・2枚 1:1。中身が来ても下が飛ばない） */
export function MosaicSkeleton() {
    return (
        <div aria-hidden="true" data-testid="home-mosaic-skeleton" className="-mx-4 sm:mx-0 grid grid-cols-2" style={{ gap: 4 }}>
            <div className="col-span-2 bg-surface-4" style={{ aspectRatio: "16 / 9" }} />
            <div className="bg-surface-4" style={{ aspectRatio: "1 / 1" }} />
            <div className="bg-surface-4" style={{ aspectRatio: "1 / 1" }} />
        </div>
    );
}

/**
 * **ログインしていない人のホーム**（札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」）。
 *
 * ひと目で「旅の写真の SNS で、観光スポットも探せる」と分かる形（案の模型 `guestHome`）:
 *
 *     見出し（h1・変えない）と一言 → 「新規登録」（白）「アプリで開く」（線）
 *     → 新着「みんなの写真」（大きく1枚 → 2枚 → 2枚）
 *     → 場所「場所から探す」（6県の札）→ 今の季節の観光スポット
 *     → 「登録するとできること」→ 新着「ほかの新しい写真」（3列）→ 日本地図・スワイプ・今週のお題の行
 *
 * 以前は上段の札3枚・アプリの札・日本地図が先で、写真は上から約1,240px（スマホで約1.5画面）だった。
 * 押す回数: 写真を見る 送って1回 → 開いてすぐ／県の観光スポットの一覧 地図で2回 → 札で1回。
 *
 * **PC（1024px 以上）は左に写真、右の柱に場所の札と季節の観光スポット**。左の幅は 40rem まで（写真の派生は 512w まで。
 * 引き伸ばさない・前の `HomeColumns` と同じ線）。柱は送っても留まる。
 *
 * 写真が届く前（ビルド時の控えも空）は骨組み、取れなかったら「もう一度」、0枚なら空の知らせ。
 * 写真が少ない（ひと回りに満たない）ときは「新しい写真は、今はこの N 枚です」と言い、観光スポットの節へ続ける
 */
export default function GuestHome({ locale, heading, hero = null, heroSetting, stats = null, builtAt = 0, firstSeats = null, photos, loaded, failed, onRetry, placeCards, seasonal, map, firstPostIds, offlineBand, discover = null, checking = false }: {
    locale: "ja" | "en";
    /** 見出し（h1）と一言。描くのは親（見出しは HTML に1つだけ）。`hero` があるときは写真の上に重ねる */
    heading: React.ReactNode;
    /**
     * 最初の画面の季節の写真（2026-12-16・デザインの板 頁27 の 27b）。あるときは見出しを写真に重ね、PC では左右の段の上に
     * 全幅で置く。写真がいちばん大きな絵になるので、下の写真の並びは先に読まない（`priorityCount` 0）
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
    /** PC の柱の下のカテゴリ・撮影地・機材・タグの入口（`DiscoverRail`。トップから集約ページへのリンクはここだけ） */
    discover?: React.ReactNode;
    /** ログインを確かめている間（静的な HTML も同じ）。登録のボタンは見せない（ログインしている人に一瞬出さない）。高さは取ったまま */
    checking?: boolean;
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
                <p className="m-0 mt-2 text-text-3" style={{ fontSize: "12px", lineHeight: "18px" }} data-testid="home-few">
                    {en ? `${newest.length} new ${newest.length === 1 ? "photo" : "photos"} for now. You can also see photos of tourist spots.`
                        : `新しい写真は、今はこの${newest.length}枚です。観光スポットの写真も見られます。`}
                </p>
            )}
        </>
    ) : !loaded && !failed ? (
        <MosaicSkeleton />
    ) : !loaded && failed ? (
        <ErrorState locale={locale} testId="home-error" title={en ? "Couldn't load photos" : "写真を読み込めませんでした"}
                          safe={en ? "The photos haven't been removed." : "写真が消えたわけではありません。"} onRetry={onRetry} />
    ) : (
        // 文言と一手は iOS のホームと同じ（`GalleryView.feedEmptyState`・`Labels.Gallery.empty`）
        <EmptyState icon={PhotoIcon} testId="gallery-empty" title={en ? "No photos yet" : "まだ写真がありません"}
                          message={en ? "Photos will appear here once they're posted.\nYou can find photo spots on the map." : "写真が投稿されると、ここに並びます。\n観光スポットは、地図から探せます。"}
                    action={{ label: en ? "Explore shooting places" : "撮影地を地図で探す", href: ROUTES.MAP }} />
    );

    // 登録する（白・主）とアプリで開く（線）。どちらも押す回数 1回
    const cta = (
                <div className="flex gap-2 mt-3" data-testid="home-cta" aria-hidden={checking || undefined} style={checking ? { visibility: "hidden" } : undefined}>
                    {/* 押された数は数えない（新しい計測は owner の承認が要る・報告に書いた）。アプリの方は前のホームのアプリの札と同じ数え方 */}
                    <Link href={ROUTES.SIGNUP} prefetch={false} data-testid="home-cta-signup"
                          className={`${HOME_BTN} bg-primary text-ink hover:brightness-110`} style={HOME_BTN_STYLE}>
                        {en ? SIGNUP_BENEFITS_SIGNUP.en : SIGNUP_BENEFITS_SIGNUP.ja}
                    </Link>
                    {/* アプリは iPhone 用。Android には出さない（`AppInstallCard` と同じ） */}
                    <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" data-testid="home-cta-app"
                       {...{ [HIDE_ON_ANDROID_ATTR]: "" }}
                       onClick={() => track("app_store_click", { placement: "home" })}
                       className={`${HOME_BTN} border border-line-strong text-white hover:bg-white/5`} style={HOME_BTN_STYLE}>
                        {en ? "Open in the app" : "アプリで開く"}
                    </a>
                </div>
    );

    return (
        <div data-testid="home-guest">
            {/* 圏外の帯は、大きな写真があるときもいちばん上に出す（写真の下に置くと、スクロールするまで「もう一度」が見えない） */}
            {hero && offlineBand}
            {hero && (
                <div className="mb-7">
                    <HomeHero hero={hero} photos={heroPhotos} stats={stats} heading={heading} locale={locale} />
                    <div className="max-w-xl mx-auto lg:mx-0">{cta}</div>
                </div>
            )}
        <div className="lg:grid lg:grid-cols-[minmax(0,40rem)_minmax(0,1fr)] lg:gap-8 lg:items-start">
            <div className="max-w-xl mx-auto w-full lg:mx-0 lg:max-w-none">
                {!hero && offlineBand}
                {!hero && (
                    <>
                        {heading}
                        {cta}
                    </>
                )}

                <HomeWeeklyPicks picks={picks} locale={locale} firstPostIds={firstPostIds} />
                <HomeFirstSeats seats={firstSeats} locale={locale} />

                <section aria-labelledby="home-latest" className={`home-reveal ${hero ? "" : "pt-6"}`} data-testid="home-latest">
                    <SectionHead id="home-latest" eyebrow={en ? "New" : "新着"} title={en ? "Everyone's photos" : "みんなの写真"} testId="home-latest-head" />
                    {latest}
                </section>

                {/* スマホは写真の後ろに場所の札と季節（PC は右の柱） */}
                <div className="lg:hidden flex flex-col gap-7 pt-7">
                    <PlaceTiles cards={placeCards} locale={locale} />
                    <SpotsEntry locale={locale} seasonal={seasonal} />
                </div>

                <div className="home-reveal pt-7">
                    <SignUpBenefits locale={locale} variant="card" />
                </div>

                {rest.length > 0 && (
                    <section aria-labelledby="home-more-photos" className="home-reveal pt-7" data-testid="home-more-photos">
                        <SectionHead id="home-more-photos" eyebrow={en ? "New" : "新着"} title={en ? "More new photos" : "ほかの新しい写真"} testId="home-more-head" />
                        <HomePhotoGrid photos={rest} locale={locale} />
                    </section>
                )}

                <div className="pt-7">
                    <HomeMoreRows map={map} signedIn={false} photos={photos} firstSeats={firstSeats} locale={locale} />
                </div>
            </div>

            <aside className="hidden lg:flex lg:flex-col lg:gap-6 lg:sticky lg:top-[calc(var(--header-h)_+_16px)] lg:max-h-[calc(100vh_-_var(--header-h)_-_var(--bottom-bar-h,84px)_-_32px)] lg:overflow-y-auto no-scrollbar"
                   data-testid="home-rail" aria-label={en ? "Find places" : "場所から探す"}>
                <PlaceTiles cards={placeCards} locale={locale} layout="rail" />
                <SpotsEntry locale={locale} seasonal={seasonal} layout="rail" />
                {discover}
            </aside>
        </div>
        </div>
    );
}
