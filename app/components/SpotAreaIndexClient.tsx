"use client";

import React from "react";
import Link from "next/link";
import { GlobeAltIcon, MapPinIcon } from "@heroicons/react/24/outline";
import type { SpotArea } from "@/lib/data/spotLink";
import { groupByArea, isSoloArea, type AreaPart } from "@/lib/data/prefectures";
import { useLocale } from "@/app/i18n/context";
import { CHIP_OFF, CHIP_SIZE, CHIP_HIT } from "./chipStyles";
import SpotListSearch from "./SpotListSearch";
import SectionHead from "./SectionHead";
import type { SpotIndexPhotos } from "@/lib/data/spotIndexPhotos";
import { ROUTES } from "@/lib/routes";
import { PhotoTileLink, PHOTO_TILE_GRID, SeasonShelf, SoloAreaTile } from "./SpotPhotoTiles";
import AreaSubhead from "./AreaSubhead";
import { focusTarget } from "./focusTarget";
import { BLEED, HeadCount } from "./SpotList";
import { PhotoCredits } from "./SpotPhotoParts";
import { EmptyState } from "./StateViews";
import { SPOT_FRAME, SPOT_H1 } from "./spotListShape";

/**
 * **観光スポットの入口**（`/spots`）。**都道府県の一覧**を出す（形は 2026-12-26 の板 Spots_entry）。
 *
 * 🔴 ここにスポットそのものを並べない。台帳が伸びるとページが重くなり、
 * HTML は `no-cache`（毎回たしかめる） で配るので**訪問のたびに**落ちる
 * （実測は `lib/data/spotLink.ts` の `SpotArea` の注記）。
 *
 * 受け取るのは**県の名前と件数だけ**——47県でも3KBに満たない。
 */
type Props = {
    areas: SpotArea[];
    /** ページを建てているスポットの数（下書きを建てる設定なら下書きを含む） */
    total: number;
    /** うち運営未確認の下書き。`total` と同じなら全部が下書き */
    draftCount: number;
    /**
     * 県の一覧の下に足す節（季節・テーマの切り口・2026-10-11）。サーバー側で描いたものを受け取る
     * （切り口の一覧を props のデータで渡さない——`app/spots/page.tsx`）
     */
    children?: React.ReactNode;
    /**
     * 地方の下の節（季節・市区町村・テーマ）へ飛ぶ近道の行き先（2026-11-09）。`id` は見出しの `id`（`app/spots/page.tsx` が、
     * 実際に描く節だけを渡す）。無い節への死んだリンクを出さないため、ここでは決めない
     */
    jumps?: Array<{ id: string; label: string; labelEn: string }>;
    /**
     * 写真の札に要るもの（2026-11-10・案A）: 県の代表写真・件数の多い国・今の季節の棚・頁の下の写真の出典。
     * サーバー（`spotIndexPhotos`）が解いた**写真の場所と出典だけ**。無ければ県は名前だけの札になる
     */
    photos?: SpotIndexPhotos;
};

/** 節の飛び先（id）。地方は名前（`spots-region-北海道`）、海外は `spots-region-overseas` */
const anchorOf = (key: string): string => `spots-region-${key}`;

/**
 * PC は9列の格子に地方を並べ、県の少ない地方を1段にまとめる（「北海道と東北」「中国と四国」「九州と沖縄」。中部はちょうど9県）。
 * 地方が使う列は、その地方の県の数。クラスは Tailwind が見つけられるよう、書き下す
 */
const COLS: Record<number, { span: string; grid: string }> = {
    1: { span: "lg:col-span-1", grid: "lg:grid-cols-1" }, 2: { span: "lg:col-span-2", grid: "lg:grid-cols-2" },
    3: { span: "lg:col-span-3", grid: "lg:grid-cols-3" }, 4: { span: "lg:col-span-4", grid: "lg:grid-cols-4" },
    5: { span: "lg:col-span-5", grid: "lg:grid-cols-5" }, 6: { span: "lg:col-span-6", grid: "lg:grid-cols-6" },
    7: { span: "lg:col-span-7", grid: "lg:grid-cols-7" }, 8: { span: "lg:col-span-8", grid: "lg:grid-cols-8" },
    9: { span: "lg:col-span-9", grid: "lg:grid-cols-9" },
};
const cols = (n: number) => COLS[Math.min(Math.max(n, 1), 9)];

/** 「1都6県」「2府5県」「6県」。県の数え方を、名前の終わりの字から作る */
function prefectureCount(areas: readonly SpotArea[]): string {
    return ["都", "道", "府", "県"].flatMap((u) => {
        const n = areas.filter((a) => a.name.endsWith(u)).length;
        return n > 0 ? [`${n}${u}`] : [];
    }).join("");
}

export default function SpotAreaIndexClient({ areas, total, draftCount, children, jumps = [], photos }: Props) {
    const { locale } = useLocale();
    const isJa = locale !== "en";
    const num = (n: number) => n.toLocaleString("en-US");

    /**
     * 地方ごとにまとめる。**0件の地方は作らない**。地方は9つで、中部は北陸、甲信越、東海の小見出しに分ける
     * （2026-12-02 判断・札 journey.photo-ios#797・アプリの `PrefectureAreas` と同じ）。
     * 北海道と沖縄は1県だけなので形が違う（`solo`＝`SoloAreaTile`）。飛び先（id）は `anchorOf`
     */
    const groups = React.useMemo(() => groupByArea(areas, (a) => (a.region === null ? null : a.slug)).map((g) => ({
        key: g.area.name as string, label: g.area.name as string, labelEn: g.area.nameEn, parts: g.parts as AreaPart<SpotArea>[], solo: isSoloArea(g.area),
    })), [areas]);
    const overseas = areas.find((a) => a.region === null);
    const countries = photos?.countries ?? [];
    const countryTotal = photos?.countryTotal ?? 0;
    const prefectures = areas.filter((a) => a.region !== null).length;

    /**
     * ページ内の近道（2026-11-09 判断）。長い頁の地方・節の見出しへ飛ぶ帯。
     * 描いている地方と節だけを並べる（死んだリンクを出さない）
     */
    const jumpItems = [
        ...groups.map((g) => ({ id: anchorOf(g.key), label: isJa ? g.label : g.labelEn })),
        ...(overseas ? [{ id: anchorOf("overseas"), label: isJa ? "海外" : "Outside Japan" }] : []),
        ...jumps.map((j) => ({ id: j.id, label: isJa ? j.label : j.labelEn })),
    ];
    const jump = jumpItems.length > 1 && (
        <nav aria-label={isJa ? "このページ内の移動" : "Jump to a section"} data-testid="spots-jump-band">
            {/* 電話は横1行（端で切れていて、続きがあると分かる）。PC は折り返す */}
            <ul className={`flex gap-x-3 overflow-x-auto no-scrollbar m-0 py-1 -my-1 ${BLEED} lg:flex-wrap lg:gap-x-1.5 lg:gap-y-2.5`} style={{ listStyle: "none" }}>
                {jumpItems.map((j) => (
                    <li key={j.id} className="shrink-0">
                        <Link href={`#${j.id}`} prefetch={false} onClick={focusTarget}
                              className={`${CHIP_HIT} inline-flex items-center rounded-full whitespace-nowrap ${CHIP_OFF} transition-colors`}
                              style={CHIP_SIZE}>
                            {j.label}
                        </Link>
                    </li>
                ))}
            </ul>
        </nav>
    );

    const areaTile = (a: SpotArea) => (
        <li key={a.slug}>
            <PhotoTileLink href={ROUTES.SPOT_AREA(a.slug)} label={isJa ? a.name : a.nameEn} count={a.count}
                           cover={photos?.areaCovers[a.slug]} testId="spots-area-tile" pc="110px" />
        </li>
    );

    /** 県の一覧、海外、季節やテーマの節（静的HTML。検索の結果があるあいだだけ隠れる） */
    const list = (
        <>
            {groups.length > 0 && (
                <div className="mt-10" data-testid="spots-domestic">
                    <p className="m-0 mb-4 eyebrow eyebrow-line text-accent">{isJa ? `国内 ${prefectures}都道府県` : `Japan, ${prefectures} prefectures`}</p>
                    <div className="lg:grid lg:grid-cols-9 lg:gap-x-4 lg:gap-y-10">
                        {groups.map(({ key, label, labelEn, parts, solo }, gi) => {
                            const items = parts.flatMap((p) => p.items);
                            const gap = gi > 0 ? "mt-8 lg:mt-0" : "";
                            if (solo) {
                                const a = items[0];
                                return (
                                    <section key={key} className={`${gap} ${cols(1).span}`} aria-labelledby={anchorOf(key)} data-testid="spots-solo-area">
                                        <SoloAreaTile href={ROUTES.SPOT_AREA(a.slug)} label={isJa ? a.name : a.nameEn} count={a.count} id={anchorOf(key)}
                                                      heading={isJa ? label : labelEn} cover={photos?.areaCovers[a.slug]} testId="spots-area-tile" />
                                    </section>
                                );
                            }
                            const sum = num(items.reduce((n, a) => n + a.count, 0));
                            return (
                                <section key={key} className={`${gap} min-w-0 ${cols(items.length).span}`} aria-labelledby={anchorOf(key)}>
                                    <SectionHead id={anchorOf(key)} title={<>
                                        {isJa ? label : labelEn}
                                        <HeadCount>{isJa ? prefectureCount(items) : `${items.length} prefectures`}<span className="ml-2">{isJa ? `${sum}か所` : `${sum} spots`}</span></HeadCount>
                                    </>} />
                                    {parts.length > 1 ? (
                                        // 中部だけ小見出し（北陸、甲信越、東海）。PC は3つを1段に並べ、小見出しの下に線を引く
                                        <div className={`lg:grid ${cols(items.length).grid} lg:gap-x-4`}>
                                            {parts.map(({ subarea, items: partItems }, i) => (
                                                <div key={subarea?.name ?? "all"} className={cols(partItems.length).span}>
                                                    {subarea && (
                                                        <div className="lg:mb-3 lg:border-b lg:border-line lg:[&>h3]:mt-0">
                                                            <AreaSubhead as="h3" first={i === 0} testId="spots-subarea">{isJa ? subarea.name : subarea.nameEn}</AreaSubhead>
                                                        </div>
                                                    )}
                                                    <ul className={`${PHOTO_TILE_GRID} ${cols(partItems.length).grid}`} style={{ listStyle: "none" }}>{partItems.map(areaTile)}</ul>
                                                </div>
                                            ))}
                                        </div>
                                    ) : <ul className={`${PHOTO_TILE_GRID} ${cols(items.length).grid}`} style={{ listStyle: "none" }}>{items.map(areaTile)}</ul>}
                                </section>
                            );
                        })}
                    </div>
                </div>
            )}
            {overseas && (
                // 海外は件数の多い国を札にし、最後の札で国の一覧へ
                <section className="mt-10 lg:mt-16" aria-labelledby={anchorOf("overseas")}>
                    <SectionHead id={anchorOf("overseas")} className="mb-4"
                        eyebrow={countryTotal > 0 && (isJa ? `${countryTotal}の国と地域` : `${countryTotal} countries and regions`)}
                        title={<>{isJa ? "海外" : "Outside Japan"}<HeadCount>{isJa ? `${num(overseas.count)}か所` : `${num(overseas.count)} spots`}</HeadCount></>} />
                    <ul className={`${PHOTO_TILE_GRID} lg:grid-cols-6`} style={{ listStyle: "none" }}>
                        {countries.map((c) => (
                            <li key={c.code}>
                                <PhotoTileLink href={c.href} label={isJa ? c.name : c.nameEn} count={c.count} cover={c.cover} testId="spots-country-tile" pc="175px" />
                            </li>
                        ))}
                        <li>
                            <Link href={ROUTES.SPOT_AREA(overseas.slug)} prefetch={false} data-testid="spots-all-countries"
                                  className="flex flex-col items-center justify-center gap-2 w-full aspect-square rounded-xl ring-1 ring-inset ring-line-strong hover:bg-white/10 transition-colors p-2 text-center text-sm font-semibold text-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                                <GlobeAltIcon aria-hidden="true" className="w-5 h-5" />
                                <span>{isJa ? <>すべての<br />国と地域を見る</> : "See all countries and regions"}</span>
                                {countryTotal > 0 && <span className="text-xs font-normal tabular-nums text-text-3">{isJa ? `${countryTotal}の国と地域` : `${countryTotal} in total`}</span>}
                            </Link>
                        </li>
                    </ul>
                </section>
            )}
            {children}
        </>
    );

    const drafts = draftCount >= total;
    return (
        <main className={`${SPOT_FRAME} pt-6 lg:pt-8`}>
            {total === 0 ? (
                <>
                    <h1 className={SPOT_H1} data-testid="spots-title">{isJa ? "観光スポットを探す" : "Find a place to shoot"}</h1>
                    {/* **架空の県で埋めない。** 0件なら0件と言い、次の一手を1つ置く */}
                    <EmptyState icon={MapPinIcon} headingLevel={2} testId="spots-none"
                        title={isJa ? "公開中の観光スポットは\nまだありません" : "No published spots yet"}
                        message={isJa ? "準備ができると、ここに県ごとの一覧が出ます。\nそれまでは、みんなの旅の写真を見られます。" : "Once they are ready, a list by prefecture appears here.\nUntil then, enjoy everyone's travel photos."}
                        action={{ label: isJa ? "みんなの写真を見る" : "See everyone's photos", href: "/" }} />
                    {children}
                </>
            ) : (
                <SpotListSearch areas={areas} isJa={isJa} jump={jump}
                    head={<>
                        <h1 className={SPOT_H1} data-testid="spots-title">{isJa ? "観光スポットを探す" : "Find a place to shoot"}</h1>
                        <p className="m-0 mt-2 text-base text-text-2">
                            {/* **「運営が調べた」と言えるのは、人が確かめた行だけ**（2026-10-11 に言い過ぎなので外した）。全部が下書きなら
                                そう言う（2026-09-24 の台帳は 1,417件が未確認のまま「調べた」と名乗っていた） */}
                            {drafts
                                ? (isJa
                                    ? <>観光スポットの下書きです（{num(total)}か所、運営未確認）。<br />地域を選ぶと、その中の一覧が見られます。</>
                                    : <>Draft guides, not checked by us yet ({num(total)}). Pick an area to see its spots.</>)
                                : (isJa
                                    ? <>{prefectures}都道府県{overseas && countryTotal > 0 && `と海外${countryTotal}の国と地域`}、<br />{num(total)}か所{draftCount > 0 && `（うち下書き${num(draftCount)}か所）`}の観光スポットの案内です。<br />地域を選ぶと、その中の一覧が見られます。</>
                                    : <>{num(total)} photo spot guides{draftCount > 0 && ` (${num(draftCount)} drafts)`} across {prefectures} prefectures{overseas && countryTotal > 0 && ` and ${countryTotal} countries and regions outside Japan`}. Pick an area to see its spots.</>)}
                        </p>
                    </>}
                    shelf={photos && photos.seasonal && <SeasonShelf seasonal={photos.seasonal} />}
                    /* 写真の出典（CC BY・CC BY-SA）は畳まず、頁の下に常に出す（2026-11-10 秘書室の判断） */
                    credits={photos && <PhotoCredits items={photos.credits} />}>
                    {list}
                </SpotListSearch>
            )}
        </main>
    );
}
