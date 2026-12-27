// app/today/page.tsx（サーバーコンポーネント）
//
// **今日の日の出と日の入り時刻（ハブ）**（2026-11-07）。「現在地で調べる」ボタンと、県ごとの頁（/today/<県>）への入口。
// 費用を増やさない: 外部 API もサーバーも使わず、座標と日付から端末の中で計算する（`lib/utils/sunTimes.ts`）。
//
// 位置情報はボタンを押したときだけ、ブラウザの中で使う（`TodayHub.tsx`）。頁の中に書いてある約束と、
// 実際の動きが食い違わないよう `app/today/__tests__/` が見張る。

import React from "react";
import { ROUTES } from "@/lib/routes";
import { siteConfig, generateItemListStructuredData } from "@/lib/utils/seo";
import { learnMetadata } from "@/lib/learn/seo";
import { PREFECTURES } from "@/lib/data/prefectures";
import { shortPrefName, TODAY_HUB_TITLE } from "@/lib/data/todayPlaces";
import { JsonLd, breadcrumbData } from "@/app/learn/_parts/LearnParts";
import { Crumbs } from "@/app/components/SpotList";
import SectionHead from "@/app/components/SectionHead";
import { SPOT_H1, SPOT_MAIN } from "@/app/components/spotListShape";
import TodayHub from "./TodayHub";
import PrefChips from "./PrefChips";
import { JUMP_TARGETS, PREF_LIST_ID } from "./todayShape";

const DESCRIPTION = "現在地または都道府県を選ぶと、今日の日の出、日の入り時刻、朝夕のゴールデンアワーとブルーアワー、近くの観光スポットがわかります。座標と日付から計算した目安で、開いた日の値を表示します。";

// 題はサイト名を足さない（ルートの `title.template` が足す。`pageTitles.test.ts` の決まり）
export const metadata = learnMetadata(ROUTES.TODAY, TODAY_HUB_TITLE, DESCRIPTION, "website");

export default function TodayHubPage() {
    const crumbs = [{ name: "ホーム", href: ROUTES.HOME }, { name: "今日の日の出と日の入り", href: ROUTES.TODAY }];
    const prefList = generateItemListStructuredData(
        "都道府県ごとの今日の日の出と日の入り時刻",
        PREFECTURES.map((p) => ({ name: `${shortPrefName(p)}の今日の日の出と日の入り時刻`, url: `${siteConfig.url}${ROUTES.TODAY_PREF(p.slug)}` })),
    );
    return (
        <>
            <JsonLd data={breadcrumbData(crumbs)} />
            <JsonLd data={prefList} />
            <main className={`${SPOT_MAIN} ${JUMP_TARGETS}`} data-testid="today-index">
                <Crumbs items={[{ href: ROUTES.HOME, name: "ホーム", nameEn: "Home" }]} current="今日の日の出と日の入り" />
                <div className="mt-1 lg:mt-3">
                    <TodayHub>
                        <h1 className={SPOT_H1}>今日の日の出と<span className="inline-block">日の入り時刻</span></h1>
                        <p className="m-0 mt-2 text-base text-text-2 lg:mt-4 lg:leading-[26px] lg:[word-break:auto-phrase]">
                            日の出、日の入りの時刻と方位、朝夕のゴールデンアワーとブルーアワー、近くの観光スポットを、今日の日付で調べられます。現在地で調べるか、県を選んでください。
                        </p>
                    </TodayHub>
                </div>

                <section aria-labelledby={PREF_LIST_ID} className="mt-10 lg:mt-16">
                    <SectionHead id={PREF_LIST_ID} eyebrow="47都道府県" title="県を選んで調べる" className="mb-3" />
                    <p className="m-0 mb-4 text-sm text-text-2">県庁所在地の市付近の座標で計算した、今日の値と月ごとの時刻表です。</p>
                    <PrefChips />
                </section>

                <section aria-labelledby="today-about-heading" className="mt-10 lg:mt-16 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-16">
                    <SectionHead id="today-about-heading" eyebrow="計算について" title="このページの値について" className="mb-4 lg:mb-0" />
                    <p className="m-0 text-base leading-[26px] text-text-2">
                        値は座標と日付から、この端末の中で計算した目安で、国立天文台などの公式の暦ではありません。天気や、山と建物の影は含みません。時刻は日本時間です。計算の方法と誤差は、各県のページに書いてあります。
                    </p>
                </section>
            </main>
        </>
    );
}
