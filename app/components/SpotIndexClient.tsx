"use client";

// app/components/SpotIndexClient.tsx
//
// **都道府県の観光スポットの一覧**（`/spots/area/<県>`・2026-12-26 の板 Area_changes 1〜10）。
//
// 並び: 題と導入文 → 種類のチップ → 写真のある所の札 → 写真の無い所の行 → 写真の出典。
// 札が多い県は、24 か所のあとに市区町村、48 か所のあとに郷土料理をはさむ（PC は 24 か所のあとに横に並べる）。
//
// owner の指示書 第8章「該当スポットがないテーマは、空の特集として表示しないでください」: テーマの一覧は持たず、
// 台帳の `category` を数えて**実際に在るものだけ**をチップにする。
// **受け取るのは解いたあとの軽い形だけ**（`SpotIndexItem`。台帳の `Spot` を受けると全文が HTML に乗る）

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import type { SpotIndexItem } from "@/lib/data/spotLink";
import type { TopicLink } from "@/lib/data/spotTopics";
import { ROUTES } from "@/lib/routes";
import { useLocale } from "@/app/i18n/context";
import { AreaWantsTop, useAreaWants } from "./SpotWants";
import SectionHead from "./SectionHead";
import { CHIP_ON, CHIP_OFF, CHIP_SIZE, CHIP_HIT } from "./chipStyles";
import { PhotoCredits } from "./SpotPhotoParts";
import { BLEED, ContinuedLine, Crumbs, NoPhotoSection, SpotTiles, TopicChips, layoutFor } from "./SpotList";
import { SPOT_H1, SPOT_MAIN, creditItems, type SpotTileItem } from "./spotListShape";

/** 途中にはさむ節の位置。3 列でも 4 列でも行が欠けない数 */
const WANTS_AT = 6;
const CITIES_AT = 24;
const FOOD_AT = 48;

type Food = { href: string; heading: string; headingEn: string; names: string[]; dishes: number; souvenirs: number };
type Props = {
    spots: SpotIndexItem[];
    /** どの区画の一覧か（`/spots/area/<slug>`）。見出しに使う */
    area?: { name: string; nameEn: string };
    /** 導入文（県の頁・台帳から数えた事実だけ・`areaIntro`）。日本語の表示のときだけ出す */
    intro?: string;
    /** 市区町村の頁へのチップ */
    cities?: TopicLink[];
    /** 郷土料理の頁（建っている県だけ） */
    food?: Food;
};

/** 札と行の形にする。県名は題にあるので、場所からは外す（「北海道 釧路市」→「釧路市」） */
function toTile(s: SpotIndexItem, areaName: string | undefined, isJa: boolean): SpotTileItem {
    const where = areaName && s.region.startsWith(`${areaName} `) ? s.region.slice(areaName.length + 1) : s.region === areaName ? "" : s.region;
    return {
        slug: s.slug, name: s.name, summary: s.summary, cover: s.cover && { src: s.cover.src, credit: s.cover.credit },
        sub: [s.stage === "review" ? (isJa ? "下書き" : "Draft") : "", where].filter(Boolean).join(" "),
    };
}

function Cities({ area, links, className }: { area: NonNullable<Props["area"]>; links: TopicLink[]; className: string }) {
    const isJa = useLocale().locale !== "en";
    return (
        <section className={className} aria-labelledby="area-by-city" data-testid="area-city-links">
            <SectionHead className="mb-3 lg:mb-4" id="area-by-city" eyebrow={isJa ? "市区町村" : "City"} title={isJa ? `${area.name}の市区町村で探す` : `Cities in ${area.nameEn}`} />
            <TopicChips links={links} />
        </section>
    );
}

function FoodLink({ food, className }: { food: Food; className: string }) {
    const isJa = useLocale().locale !== "en";
    return (
        <section className={className} aria-labelledby="area-food" data-testid="area-food-link">
            <SectionHead className="mb-3 lg:mb-4" id="area-food" eyebrow={isJa ? "郷土料理" : "Local food"} title={isJa ? food.heading : food.headingEn} />
            <Link href={food.href} prefetch={false}
                  className="flex items-center gap-3 min-h-[56px] py-2 border-y border-line text-white hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                <span className="flex-1 min-w-0">
                    <span className="block [word-break:auto-phrase]" style={{ fontSize: "15px", lineHeight: "22px" }}>{food.names.join("、")}{isJa ? "など" : ""}</span>
                    <span className="block text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>
                        {isJa
                            ? `郷土料理 ${food.dishes}品${food.souvenirs > 0 ? `、お土産 ${food.souvenirs}品` : ""}`
                            : `${food.dishes} dishes${food.souvenirs > 0 ? `, ${food.souvenirs} souvenirs` : ""}`}
                    </span>
                </span>
                <ChevronRightIcon aria-hidden="true" className="shrink-0 text-text-2" style={{ width: 16, height: 16 }} />
            </Link>
        </section>
    );
}

export default function SpotIndexClient({ spots, area, intro, cities = [], food }: Props) {
    const { locale } = useLocale();
    const isJa = locale !== "en";
    const [theme, setTheme] = React.useState<string | null>(null);
    const firstGrid = React.useRef<HTMLDivElement | null>(null);
    /** 「絞り込みを外す」は押すと消えるので、フォーカスを「すべて」へ渡す（頁の頭まで戻さない） */
    const allChip = React.useRef<HTMLButtonElement | null>(null);
    const n = spots.length;
    // 運営未確認の下書きの数（下書きを建てる設定のときだけ在る）
    const draftCount = spots.filter((s) => s.stage === "review").length;

    /** 台帳に実際に在るカテゴリと件数（**架空のテーマを出さない**） */
    const themes = React.useMemo(() => {
        const m = new Map<string, number>();
        for (const s of spots) {
            const c = (s.category ?? "").trim();
            if (c) m.set(c, (m.get(c) ?? 0) + 1);
        }
        // 🔴 言葉（"ja"）を必ず書く。省くと、書き出し（英語の設定）と日本語のブラウザで同数の札の並びが変わり、
        // 水和が失敗して頁を丸ごと描き直していた（2026-12-23・本番の県の頁 47 県すべて。React #418）
        return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"));
    }, [spots]);

    // 写真のある所を先に、無い所は後ろの行へ（構造化データの `ItemList` も同じ順・`areaStructuredData`）
    const tiles = React.useMemo(() => spots.map((s) => ({ ...toTile(s, area?.name, isJa), category: s.category })), [spots, area?.name, isJa]);
    const shown = theme ? tiles.filter((s) => s.category === theme) : tiles;
    const photo = shown.filter((s) => s.cover);
    const noPhoto = shown.filter((s) => !s.cover);
    const layout = layoutFor(n);
    const hasNoPhoto = spots.some((s) => !s.cover);

    const wants = useAreaWants(React.useMemo(() => (area ? spots.map((s) => ({ slug: s.slug, name: s.name, city: s.region.split(" ").slice(-1)[0] || undefined })) : []), [spots, area]));
    /**
     * スマホで「今月いちばん行きたい」をはさむ所。数はあとから届くので、**いま見えている所より下**に入れる
     * （目の前の並びを動かさない）。3 段目を過ぎていたら、次の区切り（札の並びの終わり）へ
     */
    const [wantsAt, setWantsAt] = React.useState<"rows" | "after" | null>(null);
    React.useLayoutEffect(() => {
        if (wants.length === 0) return;
        const li = firstGrid.current?.querySelectorAll('[data-testid="spot-card"]')[WANTS_AT];
        setWantsAt(li && li.getBoundingClientRect().top >= window.innerHeight ? "rows" : "after");
    }, [wants]);
    const filtered = theme !== null;
    const wantsHere = (at: "rows" | "after" | "end", className: string) => {
        const now = filtered ? "end" : wantsAt;
        return now === at ? <AreaWantsTop wants={wants} className={`lg:hidden ${className}`} /> : null;
    };

    /** 札が多い県だけ、途中に節をはさむ。絞り込みの結果の途中には入れない */
    const split = !filtered && photo.length > CITIES_AT;
    const hasFood = !!(area && food);
    const hasCities = !!(area && cities.length > 0);
    const pair = hasFood && hasCities;
    const section = "min-w-0 mt-10 lg:mt-16";
    const citiesNode = area && hasCities && <Cities area={area} links={cities} className={`${section} lg:row-start-2 ${pair ? "" : "lg:col-span-2"}`} />;
    const foodNode = area && food && <FoodLink food={food} className={`${section} lg:row-start-2 ${pair ? "lg:col-start-2" : "lg:col-span-2"}`} />;
    const rows = (
        <NoPhotoSection items={noPhoto} layout={layout}
            eyebrow={filtered
                ? (isJa ? `${theme}${shown.length}か所の続き` : `More of ${shown.length}`)
                : photo.length > 0 ? (isJa ? `${n}か所の続き` : `More of ${n} spots`) : undefined}
            title={filtered && isJa ? `写真がまだ無い${theme}` : undefined} />
    );

    return (
        <main className={SPOT_MAIN}>
            <Crumbs items={[{ href: "/", name: "ホーム", nameEn: "Home" }, { href: ROUTES.SPOTS, name: "観光スポット", nameEn: "Photo spots" }]} />
            {/* PC は題の右に「今月いちばん行きたい」。あとから届いても下が動かないよう、頭の高さを先に取る */}
            <div className={area ? "lg:flex lg:items-start lg:justify-between lg:gap-8 lg:min-h-[223px] lg:mt-1" : ""}>
                <div className="min-w-0">
                    {area && <p aria-hidden="true" className="m-0 mt-1 lg:mt-2 eyebrow text-accent">{isJa ? "都道府県" : "Prefecture"}</p>}
                    <h1 className={`${SPOT_H1} mt-2 lg:mt-3`} data-testid="spots-title">
                        {area
                            ? (isJa ? `${area.name}の観光スポット` : `Photo spots in ${area.nameEn}`)
                            : (isJa ? "観光スポットを探す" : "Find a place to shoot")}
                    </h1>
                    {isJa && intro && <p className="m-0 mt-2 lg:mt-3 max-w-[640px] text-text-2" style={{ fontSize: "15px", lineHeight: "22px" }}>{intro}</p>}
                    {n > 0 && (
                        <p className="m-0 mt-2 lg:mt-3 text-text-3" style={{ fontSize: "13px", lineHeight: "18px" }} data-testid="spots-count">
                            {/* 「運営が調べた」とは言わない（人が確かめた行は一部だけ・2026-10-11）。下書きを建てる設定ではそう名乗る */}
                            {isJa
                                ? `${draftCount >= n ? `下書き${n}か所（運営未確認）` : `全部で${n}か所${draftCount > 0 ? `（うち下書き${draftCount}か所）` : ""}`}${hasNoPhoto ? "。写真がまだ無い場所も載せています。" : ""}`
                                : `${draftCount >= n ? `${n} draft spots, not checked by us yet` : `${n} spot${n === 1 ? "" : "s"}${draftCount > 0 ? ` (${draftCount} drafts)` : ""}`}${hasNoPhoto ? ". Places with no photos yet are listed too." : ""}`}
                        </p>
                    )}
                </div>
                {wants.length > 0 && <AreaWantsTop wants={wants} card className="max-lg:hidden shrink-0 w-[400px]" />}
            </div>

            {/* 種類のチップ＝**台帳に在るカテゴリだけ**。スマホは横に流す1行（折り返すと最初の写真が画面の下端になる）、PC は折り返す */}
            {themes.length > 0 && (
                <div role="group" aria-label={isJa ? "テーマでしぼる" : "Filter by theme"} data-testid="spots-theme-row"
                     className={`flex flex-nowrap gap-x-1.5 mt-4 lg:mt-7 py-1 overflow-x-auto no-scrollbar lg:flex-wrap lg:gap-y-2.5 ${BLEED}`}>
                    <button ref={allChip} type="button" role="switch" aria-checked={theme === null} onClick={() => setTheme(null)}
                            className={`${CHIP_HIT} shrink-0 inline-flex items-center rounded-full transition-colors ${theme === null ? CHIP_ON : CHIP_OFF}`}
                            style={CHIP_SIZE}>
                        {isJa ? "すべて" : "All"}
                    </button>
                    {themes.map(([c, k]) => (
                        <button key={c} type="button" role="switch" aria-checked={theme === c} onClick={() => setTheme(theme === c ? null : c)}
                                className={`${CHIP_HIT} shrink-0 inline-flex items-center gap-1.5 rounded-full transition-colors ${theme === c ? CHIP_ON : CHIP_OFF}`}
                                style={CHIP_SIZE}>
                            {c}
                            {/* 真鍮の塗りの上では墨にする（白のままだと、選んだテーマの件数が消える） */}
                            <span className={`tabular-nums ${theme === c ? "text-ink/70" : "text-white/60"}`} style={{ fontSize: "12px" }}>{k}</span>
                        </button>
                    ))}
                </div>
            )}

            {/* いま何で絞っているか。チップが横に流れて見えなくても、ここで分かって外せる */}
            <div aria-live="polite">
                {filtered && (
                    <div className="flex items-center justify-between gap-3 mt-2 min-h-[44px]" data-testid="spots-filter-line">
                        <p className="m-0" style={{ fontSize: "15px", lineHeight: "22px" }}>
                            <span className="font-semibold">{theme}</span>
                            <span className="ml-2 text-text-2 tabular-nums">{isJa ? `${shown.length}か所` : `${shown.length} spots`}</span>
                        </p>
                        <button type="button" onClick={() => { setTheme(null); allChip.current?.focus(); }}
                                className="inline-flex items-center min-h-[44px] font-semibold text-accent hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded"
                                style={{ fontSize: "13px", lineHeight: "18px" }}>{isJa ? "絞り込みを外す" : "Clear filter"}</button>
                    </div>
                )}
            </div>

            {shown.length === 0 ? (
                /* **架空のスポットで埋めない。** 0件なら0件と言う */
                <p className="m-0 mt-5 text-text-2" style={{ fontSize: "15px", lineHeight: "22px" }}>
                    {isJa ? "公開中の観光スポットはまだありません。" : "No published spots yet."}
                </p>
            ) : (
                <div className={`${filtered ? "mt-2" : "mt-4 lg:mt-5"} lg:grid lg:grid-cols-2 lg:gap-x-10`}>
                    <div ref={firstGrid} className="min-w-0 lg:col-span-2">
                        <SpotTiles items={split ? photo.slice(0, CITIES_AT) : photo} layout={layout}
                            insert={!filtered && wantsAt === "rows" ? { at: WANTS_AT, node: <li key="wants" className="col-span-full lg:hidden">{wantsHere("rows", "mt-7 mb-5")}</li> } : null} />
                        {wantsHere("after", "mt-10")}
                        {!split && rows}
                    </div>
                    {citiesNode}
                    {split && (
                        <div className="min-w-0 lg:col-span-2 lg:row-start-3">
                            {(hasCities || hasFood) && <ContinuedLine total={n} from={CITIES_AT + 1} className={hasCities ? "" : "max-lg:hidden"} />}
                            <div className={hasCities ? "" : "max-lg:mt-3"}><SpotTiles items={photo.slice(CITIES_AT, FOOD_AT)} layout={layout} /></div>
                        </div>
                    )}
                    {foodNode}
                    {split && photo.length > FOOD_AT && (
                        <div className="min-w-0 lg:col-span-2 lg:row-start-4 lg:mt-5">
                            <ContinuedLine total={n} from={FOOD_AT + 1} className={hasFood ? "lg:hidden" : "hidden"} />
                            <div className={hasFood ? "" : "max-lg:mt-3"}><SpotTiles items={photo.slice(FOOD_AT)} layout={layout} /></div>
                        </div>
                    )}
                    {wantsHere("end", "mt-10")}
                </div>
            )}
            {split && rows}
            {/* 写真の出典（CC BY・CC BY-SA）は畳まず、頁の下に常に出す（2026-11-10）。テーマで絞っても全部 */}
            <PhotoCredits items={creditItems(tiles)} />
        </main>
    );
}
