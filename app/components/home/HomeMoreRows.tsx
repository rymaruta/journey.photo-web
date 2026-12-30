"use client";

import React from "react";
import Link from "next/link";
import { MapIcon, ArrowsRightLeftIcon, HashtagIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { ROUTES } from "@/lib/routes";
import type { HomeFirstSeats } from "@/lib/data/homeHero";
import { tagKey } from "@/lib/utils/collections";
import { pickOfWeek, themeHasEnoughPhotos, weeklyThemeFor } from "@/lib/utils/weeklyTheme";
import { readSwipeStarted } from "@/lib/utils/spotSwipe";
import { PREF_HASH_KEY } from "@/lib/utils/japanMap";
import { CARD, ROW_TALL, ROW_ICON_BOX, ROW_ICON, ROW_TITLE, ROW_SUB, ROW_CHEVRON } from "../rowStyles";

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
export default function HomeMoreRows({ map, signedIn, photos, firstSeats = null, locale = "ja" }: {
    map: React.ReactNode;
    signedIn: boolean;
    /** 公開の写真の全部（お題のタグの枚数を数える） */
    photos: readonly { tags?: unknown }[];
    /** まだ写真の無い観光スポット（ビルドの時に選ぶ・`homeFirstSeats`） */
    firstSeats?: HomeFirstSeats | null;
    locale?: "ja" | "en";
}) {
    const en = locale === "en";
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
                sub: en ? `Nobody has posted ${seat.name} yet` : "まだ写真がありません。最初の1枚を募集中",
            };
    const swipeStarted = React.useSyncExternalStore(subscribeNone, readSwipeStarted, () => false);
    // 地図から県の頁へ行って戻った（`/#pref=…`）ときは開いておく。描いたあとだけ読む
    const fromMap = React.useSyncExternalStore(subscribeHash, () => window.location.hash.includes(`${PREF_HASH_KEY}=`), () => false);
    const [open, setOpen] = React.useState(false);
    // 一度開いたら開いたまま（県の札を閉じると地図は `#pref=` を外すが、地図は畳まない）
    if (fromMap && !open) setOpen(true);
    const isOpen = open;

    return (
        <nav aria-label={en ? "More ways to explore" : "ほかの探し方"} className="flex flex-col gap-3" data-testid="home-more-rows">
            <details className={CARD} open={isOpen} data-testid="home-map-details"
                     onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
                <summary className={`${ROW_TALL} cursor-pointer list-none [&::-webkit-details-marker]:hidden`} data-testid="home-map-row">
                    <span className={ROW_ICON_BOX}><MapIcon aria-hidden="true" className={ROW_ICON} /></span>
                    <span className="flex-1 min-w-0">
                        <span className={ROW_TITLE}>{en ? "Find on the map of Japan" : "日本地図から探す"}</span>
                        <span className={ROW_SUB}>{en ? "Pick a region and prefecture on the map" : "地方と県を地図で選ぶ"}</span>
                    </span>
                    <ChevronRightIcon aria-hidden="true" className={`${ROW_CHEVRON} transition-transform ${isOpen ? "rotate-90" : ""}`} />
                </summary>
                <div className="px-3 pb-3">{map}</div>
            </details>
            <ul className={`m-0 p-0 ${CARD} divide-y divide-line`} style={{ listStyle: "none" }}>
                <li>
                    <Link href={ROUTES.SWIPE} prefetch={false} className={ROW_TALL} data-testid="home-swipe-row">
                        <span className={ROW_ICON_BOX}><ArrowsRightLeftIcon aria-hidden="true" className={ROW_ICON} /></span>
                        <span className="flex-1 min-w-0">
                            <span className={ROW_TITLE}>{en ? "Swipe to explore" : "スワイプで探す"}</span>
                            <span className={ROW_SUB}>{swipeStarted ? (en ? "Continue" : "続きから選ぶ") : signedIn ? (en ? "Swipe right to save" : "右へスワイプで行きたい場所に") : (en ? "No sign-in needed" : "ログインなしで始められます")}</span>
                        </span>
                        <ChevronRightIcon aria-hidden="true" className={ROW_CHEVRON} />
                    </Link>
                </li>
                {weekly && (
                    <li>
                        <Link href={weekly.href} prefetch={false} className={ROW_TALL} data-testid="home-theme-row">
                            <span className={ROW_ICON_BOX}><HashtagIcon aria-hidden="true" className={ROW_ICON} /></span>
                            <span className="flex-1 min-w-0">
                                <span className={ROW_TITLE}>{weekly.title}</span>
                                <span className={ROW_SUB}>{weekly.sub}</span>
                            </span>
                            <ChevronRightIcon aria-hidden="true" className={ROW_CHEVRON} />
                        </Link>
                    </li>
                )}
            </ul>
        </nav>
    );
}
