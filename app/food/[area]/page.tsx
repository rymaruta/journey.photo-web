import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { withPlaceholderParam } from "@/lib/server/staticParams";
import { appItunes, siteConfig, pageRobots, shareOgImage, generateBreadcrumbStructuredData } from "@/lib/utils/seo";
import { ROUTES } from "@/lib/routes";
import SectionHead from "@/app/components/SectionHead";
import { CHIP_HIT, CHIP_OFF, CHIP_ROW, CHIP_SIZE } from "@/app/components/chipStyles";
import { Crumbs, HeadCount, Lang, TextLink } from "@/app/components/SpotList";
import { SPOT_H1, SPOT_MAIN } from "@/app/components/spotListShape";
import { ChevronRightIcon, MapPinIcon } from "@heroicons/react/24/outline";
import { visibleSpotsInArea } from "@/lib/data/spotLink";
import {
    foodAreas, foodArea, foodPrefecture, foodSpotLinks, foodTitle, foodDescription, foodHeading, isFoodIndexable,
    type FoodArea, type FoodItem,
} from "@/lib/data/localFood";

// 静的エクスポート: 公開済みの県だけを書き出し、それ以外は 404
export const dynamicParams = false;

/**
 * **県ごとの郷土料理とお土産**（2026-11-23・案 B の試作。まず 5 県）。
 * データと決まり（お店を載せない・文は自前の要約・写真を使わない・伝承地域の撮影スポットだけ結ぶ）は
 * `lib/data/localFood.ts` の冒頭。
 */
export function generateStaticParams() {
    // 0件だと `output: export` がビルドを落とすので、1件は返す
    return withPlaceholderParam(foodAreas().map((a) => ({ area: a.area })), "area");
}

/** JSON-LD を `<script>` に埋める形（`SpotTopicPage.tsx` と同じ。`</script>` で閉じられないように） */
const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");

function view(slug: string): { a: FoodArea; name: string; nameEn: string } | null {
    const a = foodArea(slug);
    const p = a ? foodPrefecture(a) : null;
    return a && p ? { a, name: p.name, nameEn: p.nameEn } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ area: string }> }): Promise<Metadata> {
    const { area } = await params;
    const v = view(area);
    if (!v) return { robots: { index: false, follow: true } };
    const title = foodTitle(v.name, v.a);
    const description = foodDescription(v.name, v.a);
    const url = `${siteConfig.url}${ROUTES.FOOD(v.a.area)}`;
    return {
        // サイト名の template を外した完全な形（撮影スポット・テーマの頁と同じ）
        title: { absolute: title },
        description,
        alternates: { canonical: url },
        itunes: appItunes(url),
        robots: pageRobots(isFoodIndexable(v.a)),
        openGraph: {
            type: "website", url, siteName: siteConfig.name,
            locale: siteConfig.locale.ja, title, description,
            // 料理の写真は使わない（権利）。サイトの固定の代表画像
            images: [shareOgImage()],
        },
    };
}

/** 画面の字に中黒を使わない（台帳の文はそのまま・表示のときだけ読点にする） */
const plain = (t: string) => t.replace(/・/g, "、");
/** 「2026-11-23」→「2026年11月23日」 */
const japaneseDate = (d: string) => d.replace(/^(\d+)-0?(\d+)-0?(\d+).*$/, "$1年$2月$3日");
const BODY = { fontSize: "15px", lineHeight: "26px" } as const;
const SMALL = { fontSize: "13px", lineHeight: "18px" } as const;
const NOTE = { fontSize: "12px", lineHeight: "20px" } as const;

function ItemCard({ item, kind }: { item: FoodItem; kind: "dish" | "souvenir" }) {
    const spots = foodSpotLinks(item);
    return (
        <li id={item.id} className="rounded-2xl border border-line bg-surface p-4 lg:p-5 flex flex-col min-w-0 scroll-mt-24" data-testid={`food-${kind}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 className="m-0 font-serif font-bold text-white" style={{ fontSize: "20px", lineHeight: "26px" }}>{item.name}</h3>
                <p className="m-0 text-text-2" style={SMALL}>{plain(item.where)}</p>
            </div>
            <p className="m-0 mt-2 text-white/85" style={BODY}>{plain(item.summary)}</p>
            {item.season && (
                <p className="m-0 mt-2" style={SMALL}>
                    <span className="mr-2 text-text-3"><Lang ja="よく食べる時期" en="Season" /></span>{plain(item.season).replace(/^通年/, "一年中")}
                </p>
            )}
            {spots.length > 0 && (
                <div className="mt-3" data-testid="food-spots">
                    <p className="m-0 mb-2 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}><Lang ja="この料理が伝わる地域の観光スポット" en="Photo spots where this dish is eaten" /></p>
                    <ul className={CHIP_ROW} style={{ listStyle: "none" }}>
                        {spots.map((s) => (
                            <li key={s.slug}>
                                <Link href={`/spots/${s.slug}`} prefetch={false} className={`${CHIP_HIT} inline-flex items-center gap-1.5 rounded-full ${CHIP_OFF} transition-colors`} style={CHIP_SIZE}>
                                    <MapPinIcon aria-hidden="true" className="shrink-0" style={{ width: 16, height: 16 }} />{s.name}
                                </Link>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {/* 当たりは 44。札の下の余白ごと使うので、見た目の余白は増えない */}
            <p className="m-0 mt-auto pt-1 -mb-3.5 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>
                <Lang ja="出典" en="Source" />: <a href={item.source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[44px] text-accent hover:text-accent-strong underline underline-offset-[3px]">{item.source.title}</a>
            </p>
        </li>
    );
}

function Items({ id, eyebrow, title, items, kind }: { id: string; eyebrow: { ja: string; en: string }; title: { ja: string; en: string }; items: FoodItem[]; kind: "dish" | "souvenir" }) {
    return (
        <section className="mt-10 lg:mt-16" aria-labelledby={id}>
            <SectionHead className="mb-3 lg:mb-4" id={id} eyebrow={<Lang {...eyebrow} />} title={<><Lang {...title} /><HeadCount><Lang ja={`${items.length}品`} en={items.length} /></HeadCount></>} />
            <ul className="grid gap-3 lg:grid-cols-2 lg:gap-x-6 lg:gap-y-4 m-0 p-0" style={{ listStyle: "none" }}>
                {items.map((d) => <ItemCard key={d.id} item={d} kind={kind} />)}
            </ul>
        </section>
    );
}

/** 県の観光スポットの一覧へのボタン（この頁の主の操作） */
function SpotsButton({ href, name, nameEn }: { href: string; name: string; nameEn: string }) {
    return (
        <Link href={href} prefetch={false} data-testid="food-area-link"
              className="mt-4 flex items-center justify-center gap-2 min-h-[50px] px-4 rounded-full bg-accent text-ink font-semibold hover:bg-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-black focus-visible:ring-accent"
              style={{ fontSize: "15px", lineHeight: "20px" }}>
            <MapPinIcon aria-hidden="true" className="shrink-0" style={{ width: 18, height: 18 }} /><Lang ja={`${name}の観光スポットを見る`} en={`Photo spots in ${nameEn}`} />
        </Link>
    );
}

export default async function FoodAreaPage({ params }: { params: Promise<{ area: string }> }) {
    const { area } = await params;
    const v = view(area);
    if (!v) notFound();
    const { a, name, nameEn } = v;
    const areaHref = ROUTES.SPOT_AREA(a.area);
    const spots = visibleSpotsInArea(a.area).length;
    const souvenirs = a.souvenirs.length;
    const abs = (p: string) => `${siteConfig.url}${p}`;
    const breadcrumb = generateBreadcrumbStructuredData([
        { name: "ホーム", url: siteConfig.url },
        { name: "観光スポット", url: abs(ROUTES.SPOTS) },
        { name, url: abs(ROUTES.SPOT_AREA(a.area)) },
        { name: foodHeading(name, a), url: abs(ROUTES.FOOD(a.area)) },
    ]);
    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumb) }} />
            <main className={SPOT_MAIN} data-testid="food-page">
                <Crumbs items={[{ href: "/", name: "ホーム", nameEn: "Home" }, { href: ROUTES.SPOTS, name: "観光スポット", nameEn: "Photo spots" }, { href: areaHref, name, nameEn }]} />
                <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-10 lg:items-start lg:mt-3">
                    <div className="min-w-0">
                        <p aria-hidden className="m-0 mt-1 lg:mt-0 eyebrow text-accent">{souvenirs > 0 ? <Lang ja="郷土料理とお土産" en="Local food & souvenirs" /> : <Lang ja="郷土料理" en="Local food" />}</p>
                        <h1 className={`${SPOT_H1} mt-2 lg:mt-3`} data-testid="food-title">{foodHeading(name, a)}</h1>
                        <p className="m-0 mt-2 lg:mt-3 max-w-[640px] text-text-2 [word-break:auto-phrase]" style={{ fontSize: "15px", lineHeight: "22px" }}>{plain(a.intro)}</p>
                        <p className="m-0 mt-2 lg:mt-3 text-text-3 tabular-nums" style={SMALL}>
                            <Lang ja={`郷土料理 ${a.dishes.length}品${souvenirs > 0 ? `、お土産 ${souvenirs}品` : ""}`} en={`${a.dishes.length} dishes${souvenirs > 0 ? `, ${souvenirs} souvenirs` : ""}`} />
                        </p>
                    </div>
                    <aside className="lg:rounded-2xl lg:border lg:border-line lg:bg-surface lg:p-5">
                        <div className="max-lg:hidden">
                            <p className="m-0 font-serif font-bold text-white" style={{ fontSize: "20px", lineHeight: "26px" }}><Lang ja={`${name}の観光スポット`} en={`Photo spots in ${nameEn}`} /><HeadCount><Lang ja={`${spots}か所`} en={spots} /></HeadCount></p>
                            <p className="m-0 mt-2 text-text-2 [word-break:auto-phrase]" style={{ fontSize: "13px", lineHeight: "20px" }}><Lang ja="料理が伝わる地域の観光スポットは、下の料理ごとにも見られます。" en="Each dish below also links to photo spots where it is eaten." /></p>
                        </div>
                        <SpotsButton href={areaHref} name={name} nameEn={nameEn} />
                    </aside>
                </div>

                <Items id="food-dishes" kind="dish" items={a.dishes} eyebrow={{ ja: "受け継がれてきた味", en: "Handed down" }} title={{ ja: "郷土料理", en: "Local dishes" }} />
                {souvenirs > 0 && (
                    <Items id="food-souvenirs" kind="souvenir" items={a.souvenirs} eyebrow={{ ja: "持ち帰れる味", en: "To take home" }} title={{ ja: "お土産", en: "Souvenirs" }} />
                )}

                {/* 読み終えた所からも県の一覧へ。スマホは行、PC は字のボタン */}
                <Link href={areaHref} prefetch={false}
                      className="lg:hidden mt-8 flex items-center gap-3 min-h-[56px] py-2 border-y border-line text-white hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                    <span className="flex-1 min-w-0">
                        <span className="block font-semibold" style={{ fontSize: "15px", lineHeight: "22px" }}><Lang ja={`${name}の観光スポットを見る`} en={`Photo spots in ${nameEn}`} /></span>
                        <span className="block mt-0.5 text-text-3 tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}><Lang ja={`${spots}か所`} en={`${spots} spots`} /></span>
                    </span>
                    <ChevronRightIcon aria-hidden="true" className="shrink-0 text-text-3" style={{ width: 16, height: 16 }} />
                </Link>
                <p className="max-lg:hidden m-0 mt-6"><TextLink href={areaHref} count={spots}><Lang ja={`${name}の観光スポットを見る`} en={`Photo spots in ${nameEn}`} /></TextLink></p>

                <footer className="mt-8 lg:mt-6 border-t border-line pt-4 text-text-3 max-w-[760px]" style={NOTE} data-testid="food-credit">
                    <p className="m-0">
                        出典: 農林水産省「うちの郷土料理」（各品目の出典のリンク先）。journey.photo が内容を要約し、編集して作成しました。
                        農林水産省が作成したものではありません。
                    </p>
                    {a.aiCheck && (
                        <p className="m-0 mt-2">
                            各品目の文を、出典のページの本文と1文ずつ照らして確かめました（AI による照合、{japaneseDate(a.aiCheck.checkedAt)}）。お店の情報は載せていません。
                        </p>
                    )}
                </footer>
            </main>
        </>
    );
}
