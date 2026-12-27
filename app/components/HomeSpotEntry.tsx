"use client";

// app/components/HomeSpotEntry.tsx
//
// **ホームの「撮影スポットを県から探す」の節**（2026-11-09・owner「任せる」・SEO の入口・案A）。
// 提案書（デザイナー・モック）: ホームの写真の並びの下・フッターの上に、国内の県と海外の国への
// 文字リンクを**最初から HTML に出す**（折りたたまない）。ホーム → 県（国）→ スポットの2クリックで全スポットに届く。
// ホームの上部（輪・札・タブ・写真）は変えない。
//
// 🔴 **クライアント部品にしているのは軽くするため**（`SpotTopicLists.tsx` と同じ判断）。サーバー部品で並べると
// RSC ペイロードに要素の木（クラス名ごと）が1本ずつ入り、HTML が二重に太る。ここで受け取るのは
// **県のスラッグ・件数と国の2文字・名前・件数だけ**（`lib/data/homeSpotEntry.ts` がビルド時に作る）。
// 県の名前・地方は `PREFECTURES`（台帳を読まない表）から引く。書き出しの HTML にリンクはそのまま出る。
//
// 文言は日本語だけ: 表示は日本語のみで（`LocaleProvider`）、英語版（`/en`）は無い。頁名そのものが日本語の検索語。
//
// 見た目（2026-12-26 の板 Home）: 電話は3列で「青森県の」「観光スポット」「70か所」の3段（行 60）、PC（1024 から）は左に地方の名前・
// 右に4列で1行（行 44・右端に数）。行の字と余白は `globals.css` の `home-spot-*`。行全体が当たりで、触ると白くなる。

import React from "react";
import type { HomeSpotEntryData } from "@/lib/data/homeSpotEntry";
import { PREFECTURES, groupByArea } from "@/lib/data/prefectures";
import { ROUTES } from "@/lib/routes";
import SectionHead from "./SectionHead";
import AreaSubhead from "./AreaSubhead";
import TrackedLink from "./TrackedLink";
import { PAGE_BOX } from "./spotListShape";

const HEADING_ID = "home-spot-entry-h";

/** 電話の3列（1列 約114px）に「<名前>の」が1行で収まる長さ。超える名前だけ2列ぶん使う */
const ONE_COL_NAME = 9;

/** 1本のリンク: 「<名前>の観光スポット」と数。名前と「の観光スポット」は続けて読める形（検索語の形）のまま出す */
function Row({ href, name, count }: { href: string; name: string; count: number }) {
    return (
        <li className={name.length > ONE_COL_NAME ? "col-span-2 lg:col-span-1" : undefined}>
            <TrackedLink href={href} navArea="home_entry" navDest="area" className="home-spot-link">
                <span className="home-spot-text">
                    <span className="home-spot-name">{name}の</span>
                    <span className="home-spot-noun">観光スポット</span>
                </span>
                {" "}
                <span className="home-spot-count">{count}か所</span>
            </TrackedLink>
        </li>
    );
}

const LIST = "list-none m-0 p-0 grid grid-cols-3 gap-x-2 lg:grid-cols-4 lg:gap-x-4";

/**
 * 地方・大陸ごとのひとまとまり。lg は左に見出し・右にリンク。
 * `parts` は中部の小見出し（北陸、甲信越、東海）ごとの並び。小見出しの無い地方・大陸は `children` の1つの並び
 */
function Group({ name, sub, parts, children }: {
    name: string; sub: string; parts?: Array<{ name: string; rows: React.ReactNode }>; children?: React.ReactNode;
}) {
    return (
        <div className="mt-5 lg:mt-3 lg:grid lg:grid-cols-[112px_minmax(0,1fr)] lg:gap-x-6 lg:items-start" data-testid="home-spot-group">
            <h4 className="m-0 lg:pt-[13px] font-semibold text-white" style={{ fontSize: "13px", lineHeight: "18px" }}>
                {name}
                <span className="ml-2 lg:ml-0 lg:block font-normal text-text-3 tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>{sub}</span>
            </h4>
            {parts ? (
                <div>
                    {parts.map((part, i) => (
                        <div key={part.name} data-testid="home-spot-subarea">
                            {/* 小見出しは3つの画面で同じ形（`AreaSubhead`） */}
                            <AreaSubhead as="h5" first={i === 0}>{part.name}</AreaSubhead>
                            <ul className={LIST}>{part.rows}</ul>
                        </div>
                    ))}
                </div>
            ) : (
                <ul className={LIST}>{children}</ul>
            )}
        </div>
    );
}

/** 地方の見出しの横の数（「1道」「6県」「1都6県」「2府5県」）。県の名前の終わりの字で数える */
export function areaSub(names: readonly string[]): string {
    return ["都", "道", "府", "県"]
        .map((unit) => [names.filter((n) => n.endsWith(unit)).length, unit] as const)
        .filter(([n]) => n > 0).map(([n, unit]) => `${n}${unit}`).join("");
}

const SUBHEAD_STYLE: React.CSSProperties = { fontSize: "15px", lineHeight: "22px" };

export default function HomeSpotEntry({ data }: { data: HomeSpotEntryData }) {
    const areaCount = new Map(data.areas);
    const countries = data.continents.reduce((n, c) => n + c.countries.length, 0);
    // 地方ごと（北から南）。0件の県は `data.areas` に無いので出ない・空の地方も作らない。
    // 2026-12-02 判断（札 journey.photo-ios#797）: 地方はアプリと同じ9つ（`PREFECTURE_AREAS`）。中部は北陸、甲信越、東海の小見出しに分ける
    const regions = groupByArea(PREFECTURES.filter((p) => areaCount.has(p.slug)), (p) => p.slug);
    const row = (p: (typeof PREFECTURES)[number]) => <Row key={p.slug} href={ROUTES.SPOT_AREA(p.slug)} name={p.name} count={areaCount.get(p.slug) ?? 0} />;
    return (
        <section aria-labelledby={HEADING_ID} className={`${PAGE_BOX} pt-10 lg:pt-16 pb-10 text-white`} data-testid="home-spot-entry">
            <SectionHead id={HEADING_ID} eyebrow="観光スポット" title="観光スポットを県から探す" className="mb-2" testId="home-spot-entry-head" />
            <p className="m-0 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>
                県や国を選ぶと、その観光スポットが一覧で見られます。<br className="lg:hidden" />
                <span className="hidden lg:inline">右の</span>数字は、掲載している観光スポットの数です。
            </p>
            {/* id はホームの日本地図（`HomeJapanMap`）の「地図を飛ばして文字の一覧へ」「すべての県を文字で見る」の行き先 */}
            <nav aria-labelledby={HEADING_ID} id="home-spot-entry-list" className="scroll-mt-20">
                <h3 className="m-0 mt-5 lg:mt-6 pt-4 border-t border-line font-semibold text-white" style={SUBHEAD_STYLE}>国内（{data.areas.length}都道府県）</h3>
                {regions.map(({ area, parts }) => {
                    const sub = areaSub(parts.flatMap((part) => part.items.map((p) => p.name)));
                    return area.subareas.length > 0 ? (
                        <Group key={area.name} name={area.name} sub={sub}
                               parts={parts.map((part) => ({ name: part.subarea?.name ?? area.name, rows: part.items.map(row) }))} />
                    ) : (
                        <Group key={area.name} name={area.name} sub={sub}>{parts[0].items.map(row)}</Group>
                    );
                })}

                <h3 className="m-0 mt-8 pt-4 border-t border-line font-semibold text-white" style={SUBHEAD_STYLE}>海外（{countries}の国と地域）</h3>
                {data.continents.map((c) => (
                    <Group key={c.name} name={c.name} sub={`${c.countries.length}の国と地域`}>
                        {c.countries.map(([code, name, n]) => <Row key={code} href={ROUTES.SPOT_COUNTRY(code)} name={name} count={n} />)}
                    </Group>
                ))}
            </nav>
        </section>
    );
}
