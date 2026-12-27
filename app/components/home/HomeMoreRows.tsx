"use client";

import React from "react";
import Link from "next/link";
import { MapIcon, BriefcaseIcon, CameraIcon, ChevronDownIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { ROUTES } from "@/lib/routes";
import type { HomeFirstSeats } from "@/lib/data/homeHero";
import { tagKey } from "@/lib/utils/collections";
import { pickOfWeek, themeHasEnoughPhotos, weeklyThemeFor } from "@/lib/utils/weeklyTheme";
import { readSwipeStarted } from "@/lib/utils/spotSwipe";
import { PREF_HASH_KEY } from "@/lib/utils/japanMap";

const subscribeNone = () => () => {};
const subscribeHash = (fn: () => void) => {
    window.addEventListener("hashchange", fn);
    return () => window.removeEventListener("hashchange", fn);
};

/**
 * **ホームの下のほうの行**（札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」）。
 *
 * 以前ホームの上にあった3つ（日本地図、観光スポットをスワイプで選ぶ札、今週のお題の札）を、案のとおり1行ずつにして下へ移した。
 * 上は写真と「場所から探す」の札に譲る（初めて来た人が最初の画面で写真の SNS だと分かるように）。
 *
 * - **日本地図から探す** … 行を押すと、その場で地図が開く（`<details>`）。地図（`HomeJapanMap`）は**閉じていても HTML に在る**
 *   ——県の 47 本のリンクは検索の入口なので HTML から消さない。県の頁から地図に戻る道（`/#pref=<県>`・`AreaBackToMap`）で来たときは
 *   開いた形で出す
 * - **スワイプで探す** … 観光スポットを写真のスワイプで選ぶ画面（`/swipe`）。一度始めた端末は「続きから選ぶ」
 * - **今週のお題** … 今週のお題のタグの写真（さがす）。お題は描いたあとに決める（静的な HTML はさがすの頁へ）。
 *   下の行はお題の一言（「澄んだ空気の中の山を。」など・iOS の札と同じ文）。2026-12-15 のレビューで、決まり文句だけでは何を撮るのか伝わらないと言われた。
 *   2026-12-25 owner: お題のタグの写真が8枚（`THEME_MIN_PHOTOS`）に満たない週は、まだ誰も写真を載せていない観光スポット1か所の
 *   お題に替える（`firstSeats` から週ごとに1つ）。それも無ければ行ごと出さない
 */
export default function HomeMoreRows({ map, signedIn, photos, firstSeats = null, locale = "ja", layout = "page" }: {
    map: React.ReactNode;
    signedIn: boolean;
    /** 公開の写真の全部（お題のタグの枚数を数える） */
    photos: readonly { tags?: unknown }[];
    /** まだ写真の無い観光スポット（ビルドの時に選ぶ・`homeFirstSeats`） */
    firstSeats?: HomeFirstSeats | null;
    locale?: "ja" | "en";
    /** `page` は PC で3つの札を横に並べる。`column`（ログイン後の 640 の列）は PC でも行のまま */
    layout?: "page" | "column";
}) {
    const en = locale === "en";
    const page = layout === "page";
    const row = page ? `${ROW} ${ROW_CARD_LG}` : ROW;
    // 今週のお題と「一度スワイプを始めたか」は見ている端末の日付と覚えで決まるので、描いたあとに読む（静的な HTML には焼かない）。
    // お題は決まった一覧の1つを返す（同じ週なら同じもの）
    const theme = React.useSyncExternalStore(subscribeNone, () => weeklyThemeFor(), () => null);
    const enough = React.useMemo(() => theme !== null && themeHasEnoughPhotos(theme, photos, tagKey), [theme, photos]);
    const seat = theme && !enough ? pickOfWeek(firstSeats?.spots ?? []) : null;
    const weekly = !theme
        // 描く前（静的な HTML）は、どの週かがまだ決まらない
        ? { href: ROUTES.SEARCH, title: en ? "This week's theme" : "今週のお題", sub: en ? "Everyone shoots the same theme" : "みんなで同じテーマを撮る" }
        : enough
            ? {
                href: `${ROUTES.SEARCH}?tags=${encodeURIComponent(theme.tag)}`,
                title: en ? `This week's theme: ${theme.title.en}` : `今週のお題「${theme.title.ja}」`,
                sub: en ? theme.prompt.en : theme.prompt.ja,
            }
            : seat && {
                href: `/spots/${seat.slug}`,
                title: en ? "This week's theme: a first photo" : `今週のお題「${seat.name}」`,
                sub: en ? `Nobody has posted ${seat.name} yet` : "写真はまだありません。1枚目を募集中",
            };
    const swipeStarted = React.useSyncExternalStore(subscribeNone, readSwipeStarted, () => false);
    // 地図から県の頁へ行って戻った（`/#pref=…`）ときは開いておく。描いたあとだけ読む
    const fromMap = React.useSyncExternalStore(subscribeHash, () => window.location.hash.includes(`${PREF_HASH_KEY}=`), () => false);
    const [open, setOpen] = React.useState(false);
    // 一度開いたら開いたまま（県の札を閉じると地図は `#pref=` を外すが、地図は畳まない）
    if (fromMap && !open) setOpen(true);
    const isOpen = open;

    return (
        <nav aria-label={en ? "More ways to explore" : "ほかの探し方"} data-testid="home-more-rows">
            <p aria-hidden="true" className={`m-0 mb-3 ${page ? "lg:mb-4" : ""} eyebrow eyebrow-line text-accent`}>{en ? "More ways to explore" : "ほかの探し方"}</p>
            {/* PC は3つの札を横に並べる。地図の行は開くと下へ幅いっぱいに広がるので、3列ぶんの行に置いて頭だけを1列目の幅にし、
                残りの2つを同じ段の2列目と3列目に重ねる（`<details>` のまま、閉じていても地図が HTML に在る） */}
            <div className={`border-y border-line ${page ? "lg:border-0 lg:grid lg:grid-cols-3 lg:gap-x-4" : ""}`}>
                <details className={page ? "lg:col-span-3 lg:col-start-1 lg:row-start-1" : ""} open={isOpen} data-testid="home-map-details"
                         onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
                    <summary className={`${row} cursor-pointer list-none [&::-webkit-details-marker]:hidden ${page ? "lg:w-[calc((100%-32px)/3)]" : ""}`} data-testid="home-map-row">
                        <span className={ICON_BOX}><MapIcon aria-hidden="true" className={ICON} /></span>
                        <span className="flex-1 min-w-0">
                            <span className={TITLE}>{en ? "Find on the map of Japan" : "日本地図から探す"}</span>
                            <span className={SUB}>{en ? "Pick a region and prefecture on the map" : "地方と県を地図で選ぶ"}</span>
                        </span>
                        <ChevronDownIcon aria-hidden="true" className={`${CHEVRON} transition-transform motion-reduce:transition-none ${isOpen ? "rotate-180" : ""}`} />
                    </summary>
                    <div className={page ? "pt-2 pb-3 lg:pt-8 lg:pb-0" : "pt-2 pb-3"}>{map}</div>
                </details>
                <ul className={`m-0 p-0 border-t border-line divide-y divide-line ${page ? "lg:border-0 lg:divide-y-0 lg:col-start-2 lg:col-span-2 lg:row-start-1 lg:self-start lg:grid lg:grid-cols-2 lg:gap-x-4" : ""}`} style={{ listStyle: "none" }}>
                    <li className="min-w-0">
                        <Link href={ROUTES.SWIPE} prefetch={false} className={row} data-testid="home-swipe-row">
                            <span className={ICON_BOX}><BriefcaseIcon aria-hidden="true" className={ICON} /></span>
                            <span className="flex-1 min-w-0">
                                <span className={TITLE}>{en ? "Swipe to explore" : "スワイプで探す"}</span>
                                <span className={SUB}>{swipeStarted ? (en ? "Continue" : "続きから選ぶ") : signedIn ? (en ? "Swipe right to save" : "右へスワイプで行きたい場所に") : (en ? "No sign-in needed" : "ログインなしで始められます")}</span>
                            </span>
                            <ChevronRightIcon aria-hidden="true" className={CHEVRON} />
                        </Link>
                    </li>
                    {weekly && (
                        <li className="min-w-0">
                            <Link href={weekly.href} prefetch={false} className={row} data-testid="home-theme-row">
                                <span className={ICON_BOX}><CameraIcon aria-hidden="true" className={ICON} /></span>
                                <span className="flex-1 min-w-0">
                                    <span className={TITLE}>{weekly.title}</span>
                                    <span className={SUB}>{weekly.sub}</span>
                                </span>
                                <ChevronRightIcon aria-hidden="true" className={CHEVRON} />
                            </Link>
                        </li>
                    )}
                </ul>
            </div>
        </nav>
    );
}

/** 行（スマホと 640 の列）。PC の幅いっぱいの段では札にする */
const ROW = "flex items-center gap-3 min-h-[64px] py-2.5 text-white no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded";
const ROW_CARD_LG = "lg:px-4 lg:py-3 lg:rounded-2xl lg:bg-surface lg:ring-1 lg:ring-inset lg:ring-line lg:hover:bg-surface-2 lg:focus-visible:ring-2 lg:focus-visible:ring-accent transition-colors";
const ICON_BOX = "flex-shrink-0 inline-flex items-center justify-center w-[40px] h-[40px] rounded-field bg-surface-2 text-white";
const ICON = "w-[20px] h-[20px]";
const TITLE = "block text-[15px] leading-[22px] font-semibold wrap-anywhere";
const SUB = "block text-text-2 text-[13px] leading-[18px]";
const CHEVRON = "flex-shrink-0 w-[16px] h-[16px] text-text-3";
