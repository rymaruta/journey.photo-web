// app/today/[pref]/page.tsx（サーバーコンポーネント）
//
// **県ごとの「今日の日の出と日の入り時刻」**（2026-11-07・47頁）。県庁所在地の市付近の座標で計算する。
//
// 書き出す（ビルド時）もの: 月ごとの表・近くの撮影スポット・説明。検索の入口で、JavaScript が無くても読める。
// 書き出さないもの: **今日の値**。ブラウザの今日の日付でクライアントが計算する（`TodayLightPanel.tsx`）。
// 静的 HTML に日の値を焼くと、週1回の再ビルドの間、昨日の値を今日として見せてしまう。
//
// 座標の出どころは `lib/data/todayPlaces.ts`（県庁所在地の市のスポットの座標の平均。無ければ県内の重心）。

import React from "react";
import Link from "next/link";
import { ChevronDownIcon, ChevronRightIcon, MapPinIcon } from "@heroicons/react/24/outline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ROUTES } from "@/lib/routes";
import { siteConfig, generateItemListStructuredData } from "@/lib/utils/seo";
import { learnMetadata } from "@/lib/learn/seo";
import { PREFECTURES } from "@/lib/data/prefectures";
import { todayPlace, todayPrefTitle, nearbyForPlace, NEARBY_RADIUS_KM, NEARBY_LIMIT, type TodayPlace } from "@/lib/data/todayPlaces";
import { lightCalendar, lightCellText } from "@/lib/utils/lightCalendar";
import { monthlyDayLengths } from "@/lib/utils/todayLight";
import { direction } from "@/lib/utils/spotLight";
import { withPlaceholderParam } from "@/lib/server/staticParams";
import { JsonLd, breadcrumbData } from "@/app/learn/_parts/LearnParts";
import { Crumbs } from "@/app/components/SpotList";
import SectionHead from "@/app/components/SectionHead";
import SpacedParts from "@/app/components/SpacedParts";
import { BTN_FILL } from "@/app/components/buttonStyles";
import { EmptyState } from "@/app/components/StateViews";
import { SPOT_H1, SPOT_MAIN } from "@/app/components/spotListShape";
import TodayLightPanel from "../TodayLightPanel";
import PrefChips from "../PrefChips";
import NearbyList from "../NearbyList";
import MonthHead from "../MonthHead";
import JumpLink from "../JumpLink";
import { LINE_BTN, MAIN_BTN, MONTHS_ID, OTHERS_ID, TEXT_BTN, hourDot, JUMP_TARGETS } from "../todayShape";

// 静的エクスポート: 列挙した県のみ生成し、それ以外は 404
export const dynamicParams = false;

export function generateStaticParams() {
    return withPlaceholderParam(PREFECTURES.map((p) => ({ pref: p.slug })), "pref");
}

function todayPrefDescription(place: TodayPlace): string {
    return `${place.shortName}（${place.capital}付近）の今日の日の出、日の入り時刻、朝夕のゴールデンアワーとブルーアワー、月ごとの時刻表、近くの観光スポット。座標と日付から計算した目安で、開いた日の値を表示します。`;
}

export async function generateMetadata({ params }: { params: Promise<{ pref: string }> }): Promise<Metadata> {
    const { pref } = await params;
    const place = todayPlace(pref);
    if (!place) return {};
    // 題の最終の形（サイト名を付けるか）は `learnMetadata` の `fitTitle` が決める（2026-11-25・33 字まで）。
    // 2026-11-11 に template を外して 61〜62 字を 43〜44 字にしたが、まだ 33 を超えていた
    return learnMetadata(ROUTES.TODAY_PREF(pref), todayPrefTitle(place), todayPrefDescription(place), "website");
}

const BODY = "m-0 text-base leading-[26px] text-white/90";
/**
 * 月ごとの表。HTML は1つの表のまま、電話だけ行を4列の格子に組み替える（5つ目の「夕方のゴールデンアワー」を、昼の長さの下に置く）。
 * 🔴 `display` を替えると表として読み上げなくなるブラウザがあるので、役割（role）を書いておく
 */
const ROW = "grid grid-cols-[52px_84px_84px_minmax(0,1fr)] max-[359px]:grid-cols-[38px_72px_72px_minmax(0,1fr)] lg:table-row border-b";
const CELL = "py-0 text-left align-top lg:table-cell lg:py-[10px]";
const TIME = "block text-base tabular-nums text-white";
const UNDER = "block text-xs tabular-nums text-text-3";
/** 電話で、昼の長さ（4列目の上）と夕方のゴールデンアワー（同じ列の下） */
const UPPER = "col-start-4 row-start-1", LOWER = "col-start-4 row-start-2";
const TALL = "row-span-2 row-start-1";

export default async function TodayPrefPage({ params }: { params: Promise<{ pref: string }> }) {
    const { pref } = await params;
    const place = todayPlace(pref);
    if (!place) notFound();

    const calendar = lightCalendar(place.coords, "日本");
    const lengths = monthlyDayLengths(place.coords);
    const near = nearbyForPlace(place);

    const crumbs = [
        { name: "ホーム", href: ROUTES.HOME },
        { name: "今日の日の出と日の入り", href: ROUTES.TODAY },
        { name: place.shortName, href: ROUTES.TODAY_PREF(pref) },
    ];
    const itemList = near.items.length > 0
        ? generateItemListStructuredData(`${place.shortName}の近くの観光スポット`, near.items.map((i) => ({ name: i.name, url: `${siteConfig.url}/spots/${i.slug}` })))
        : null;

    const basisNote = place.basis === "capital-spots"
        ? `計算に使う座標は、このサイトに載せている${place.capital}の観光スポット${place.sampleCount}か所の座標の平均です。`
        : `${place.capital}に載せている観光スポットが無いため、${place.pref.name}内の観光スポット${place.sampleCount}か所の座標の平均（県の中ほど）で計算しています。県庁所在地からは離れていることがあります。`;

    return (
        <>
            <JsonLd data={breadcrumbData(crumbs)} />
            {itemList && <JsonLd data={itemList} />}
            <main className={`${SPOT_MAIN} ${JUMP_TARGETS}`} data-testid="today-pref" data-pref={pref}>
                {/* 上の階層まで。自分の頁の名前はすぐ下の題にある（構造化データは3段のまま） */}
                <Crumbs items={crumbs.slice(0, 2).map((c) => ({ ...c, nameEn: c.name }))} />
                {/* 電話は題、札、ボタン、導入文の順。PC は左に題、導入文、ボタン、右に札 */}
                <div className="mt-1 lg:mt-3 lg:grid lg:grid-cols-2 lg:grid-rows-[auto_auto_1fr] lg:gap-x-16">
                    <div>
                        <p className="m-0 eyebrow text-accent">{place.pref.name} {place.capital}付近</p>
                        <h1 className={`${SPOT_H1} mt-2 lg:mt-3`}>{`${place.shortName}の今日の`}<br />日の出と<span className="inline-block">日の入り時刻</span></h1>
                    </div>
                    <section aria-labelledby="today-now-heading" className="mt-4 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:mt-0" data-testid="today-now">
                        <TodayLightPanel coords={place.coords} headingId="today-now-heading"
                                         fallback="月ごとの表と近くの観光スポットは、そのまま見られます。"
                                         noScript={<>
                                             <p className="m-0 mt-3 text-base text-white">今日の値の表示には JavaScript が要ります。</p>
                                             <p className="m-0 mt-1 mb-4 text-sm text-text-2">下の月ごとの表は、そのまま見られます。</p>
                                             <JumpLink to={MONTHS_ID} look="line">月ごとの表を見る</JumpLink>
                                         </>} />
                    </section>
                    <div className="mt-3 flex flex-col items-center sm:flex-row sm:gap-x-6 lg:row-start-3 lg:mt-6 lg:self-start">
                        <Link href={ROUTES.TODAY} prefetch={false} className={`${BTN_FILL} ${MAIN_BTN}`} data-testid="today-pref-locate">
                            <MapPinIcon aria-hidden="true" className="h-5 w-5" />現在地で調べる
                        </Link>
                        <JumpLink to={OTHERS_ID} look="text">ほかの県を選ぶ<ChevronDownIcon aria-hidden="true" className="h-4 w-4" /></JumpLink>
                    </div>
                    <p className="m-0 mt-3 text-base text-text-2 [word-break:auto-phrase] lg:row-start-2 lg:mt-4 lg:max-w-[480px] lg:leading-[26px]">
                        {`${place.pref.name}（${place.capital}付近）の今日の日の出、日の入りの時刻と方位、朝夕のゴールデンアワーとブルーアワー、月ごとの時刻表、近くの観光スポットをまとめました。`}
                    </p>
                </div>

                <div className="lg:mt-16 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-x-10 xl:grid-cols-[minmax(0,1fr)_416px] xl:gap-x-16">
                {calendar && (
                    <section aria-labelledby={MONTHS_ID} className="mt-10 lg:mt-0" data-testid="today-months">
                        <SectionHead id={MONTHS_ID} eyebrow="月ごと" title={<>{place.shortName}の月ごとの<span className="inline-block">日の出と日の入り</span></>} className="mb-4" />
                        <table role="table" className="block w-full table-fixed border-collapse lg:table">
                            <caption className="sr-only">{place.shortName}の各月15日の日の出と日の入り（時刻と方位）、昼の長さ、夕方のゴールデンアワー</caption>
                            <thead role="rowgroup" className="block lg:table-header-group">
                                <tr role="row" className={`${ROW} border-line-strong pb-2 text-xs text-text-3 [&>th]:p-0 [&>th]:text-left [&>th]:font-normal lg:[&>th]:pb-2`}>
                                    <th role="columnheader" scope="col" className={`${TALL} self-end lg:w-[72px] xl:w-[88px]`}>月</th>
                                    <th role="columnheader" scope="col" className={TALL}>日の出<span className="block lg:hidden">方位</span></th>
                                    <th role="columnheader" scope="col" className={TALL}>日の入り<span className="block lg:hidden">方位</span></th>
                                    <th role="columnheader" scope="col" className={UPPER}>昼の長さ</th>
                                    <th role="columnheader" scope="col" className={`${LOWER} lg:w-[140px] xl:w-[190px]`}>夕方のゴールデンアワー</th>
                                </tr>
                            </thead>
                            <tbody role="rowgroup" className="block lg:table-row-group">
                                {calendar.rows.map((r) => (
                                    <tr key={r.month} role="row" className={`${ROW} border-line py-[10px] lg:py-0`} data-testid="today-month-row">
                                        <th role="rowheader" scope="row" className={`${CELL} ${TALL} text-base font-semibold tabular-nums`}><MonthHead month={r.month} /></th>
                                        <td role="cell" className={`${CELL} ${TALL}`}>
                                            <span className={TIME}>{lightCellText(r.sunrise, true)}</span>
                                            <span className={UNDER}>{direction(r.sunriseAzimuth, true)}</span>
                                        </td>
                                        <td role="cell" className={`${CELL} ${TALL}`}>
                                            <span className={TIME}>{lightCellText(r.sunset, true)}</span>
                                            <span className={UNDER}>{direction(r.sunsetAzimuth, true)}</span>
                                        </td>
                                        <td role="cell" className={`${CELL} ${UPPER} text-base tabular-nums text-white`}>{lengths[r.month - 1].dayLength ?? "—"}</td>
                                        <td role="cell" className={`${CELL} ${LOWER} text-xs tabular-nums text-text-2 lg:text-base lg:text-white`}>{lightCellText(r.eveningGolden, true)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        <p className="m-0 mt-3 text-xs text-text-3">各月15日の計算値（日本時間）。方位は北から時計回り。天気や、山と建物の影は含みません。</p>
                    </section>
                )}

                <section aria-labelledby="today-nearby-heading" className="mt-10 lg:mt-0" data-testid="today-nearby-section">
                    <SectionHead id="today-nearby-heading" eyebrow={`${place.capital}付近から`} title={`${place.shortName}の近くの観光スポット`} className="mb-3" />
                    {near.items.length > 0 ? (
                        <>
                            <p className="m-0 mb-4 text-sm text-text-2">
                                {near.filledFromPrefecture
                                    ? `${place.capital}付近から${NEARBY_RADIUS_KM}km以内の観光スポットは${near.withinRadius}か所でした。足りないぶんは、${place.pref.name}内の観光スポットを近い順に加えています（最大${NEARBY_LIMIT}か所）。`
                                    : `${place.capital}付近から${NEARBY_RADIUS_KM}km以内の観光スポットを、近い順に最大${NEARBY_LIMIT}か所並べています（直線距離）。`}
                            </p>
                            <NearbyList items={near.items.map((s) => ({
                                slug: s.slug, name: s.name, km: s.km, sub: <SpacedParts parts={[s.kind, s.prefName !== place.pref.name ? s.prefName : ""]} />,
                            }))} />
                            <Link href={ROUTES.SPOT_AREA(pref)} prefetch={false} className={`${LINE_BTN} mt-4 w-full`}>
                                {place.pref.name}の観光スポットをすべて見る
                            </Link>
                        </>
                    ) : (
                        // 県全体に1か所も無いときだけ（足りなければ県内で足す）。そのとき県の一覧の頁も無いので、行き先は全国の一覧
                        <EmptyState icon={MapPinIcon} headingLevel={3} testId="today-nearby-none" className="!py-6"
                                    title={"近くの観光スポットは\nまだありません"}
                                    message={`${place.pref.name}の観光スポットは、まだ載せていません。\nほかの県の観光スポットは、一覧から見られます。`}
                                    action={{ label: "観光スポットの一覧を見る", href: ROUTES.SPOTS }} />
                    )}
                </section>
                </div>

                <div className="lg:mt-16 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-16">
                <section aria-labelledby="today-about-heading" className="mt-10 lg:mt-0" data-testid="today-about">
                    <SectionHead id="today-about-heading" eyebrow="時間帯の決め方" title={<>ゴールデンアワーと<span className="inline-block">ブルーアワー</span></>} className="mb-4" />
                    <p className={BODY}>
                        このサイトでは、太陽の高さ（高度）で時間帯を決めています。日の出と日の入りは、太陽の上端が地平線にかかる時刻（大気による浮き上がり 35′08″ を入れて、太陽の中心の高度が約 −0.85°）です。
                    </p>
                    <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
                        {([
                            [true, "ゴールデンアワー", "太陽の高度が +6° から −4° の間。朝は日の出をはさんで −4° から +6° へ、夕方は +6° から −4° へ。低い太陽の光が横から差し、影が長く、色が暖かくなります。"],
                            [false, "ブルーアワー", "高度が −4° から −6° の間。日の出前と日の入り後の短い時間で、空が青く沈みます。"],
                        ] as const).map(([golden, name, text]) => (
                            <li key={name} className={`${BODY} flex gap-3`}>
                                <span aria-hidden="true" className={`${hourDot(golden)} mt-[10px]`} />
                                <span><strong className="font-semibold text-white">{name}</strong>　{text}</span>
                            </li>
                        ))}
                    </ul>
                    <p className="m-0 mt-4 text-xs text-text-3">ゴールデンアワーの角度には決まった定義がなく、ほかのサイトやアプリと数分違うことがあります。</p>
                </section>

                <section aria-labelledby="today-method-heading" className="mt-10 lg:mt-0" data-testid="today-method">
                    <SectionHead id="today-method-heading" eyebrow="計算について" title="計算の方法と誤差" className="mb-4" />
                    <div className="flex flex-col gap-4">
                        <p className={BODY}>
                            日の出と日の入りは、座標と日付から天文計算（Meeus『Astronomical Algorithms』の太陽の位置の式）で求めています。国立天文台の暦（根室、東京、富山、宮崎、鹿児島の1年分）と比べると98%が分まで同じで、残りも1分以内です。方位は暦の値と 0.1° 以内で合います。これは目安で、国立天文台などの公式の暦ではありません。
                        </p>
                        <p className={BODY}>
                            {basisNote}観光スポットの座標は約1kmに丸めてあり、平均した点から使った観光スポットのいちばん遠い点までは約{place.spreadKm}kmあるため、県庁や市役所の位置とは数kmずれることがあります。経度が 0.1° ずれると日の出と日の入りは約0.4分動くので、時刻への影響は小さい範囲です。
                        </p>
                        <p className={BODY}>
                            海抜や、山や建物で隠れる地平線、天気（雲や霧）、大気の状態による見え方の違いは含みません。時刻は日本時間です。今日の値は、ページを開いたブラウザの今日の日付で計算しています。
                        </p>
                    </div>
                </section>
                </div>

                <section aria-labelledby={OTHERS_ID} className="relative mt-10 lg:mt-16">
                    <SectionHead id={OTHERS_ID} eyebrow="47都道府県" title={<>ほかの県の<span className="inline-block">日の出と日の入り</span></>} className="mb-4" />
                    <PrefChips currentSlug={pref} />
                    {/* 電話は一覧の下、PC は見出しの右 */}
                    <Link href={ROUTES.TODAY} prefetch={false} className={`${TEXT_BTN} mt-1 lg:absolute lg:right-0 lg:top-2 lg:mt-0`}>
                        現在地で調べる<ChevronRightIcon aria-hidden="true" className="h-4 w-4" />
                    </Link>
                </section>
            </main>
        </>
    );
}
