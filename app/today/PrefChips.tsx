// app/today/PrefChips.tsx（サーバーコンポーネント）
//
// **47県のリンク**（地方ごと）。/today の下と、各県の頁の下の「ほかの県」で使う。
// JavaScript が無くても辿れる（位置情報が断られたときの行き先でもある）。

import Link from "next/link";
import { PREFECTURES, groupByArea, type Prefecture } from "@/lib/data/prefectures";
import { ROUTES } from "@/lib/routes";
import { shortPrefName } from "@/lib/data/todayPlaces";
import { CHIP_OFF, CHIP_SIZE, CHIP_HIT, CHIP_ROW } from "@/app/components/chipStyles";
import AreaSubhead from "@/app/components/AreaSubhead";

/** 県のチップの並び */
function Chips({ prefs }: { prefs: Prefecture[] }) {
    return (
        <ul className={CHIP_ROW} style={{ listStyle: "none" }}>
            {prefs.map((p) => (
                <li key={p.slug}>
                    <Link href={ROUTES.TODAY_PREF(p.slug)} prefetch={false}
                          className={`${CHIP_HIT} inline-flex items-center rounded-full ${CHIP_OFF} transition-colors`}
                          style={CHIP_SIZE}>
                        {shortPrefName(p)}
                    </Link>
                </li>
            ))}
        </ul>
    );
}

const HEAD_STYLE = { fontSize: "13px", lineHeight: "18px" } as const;

/**
 * 地方はアプリと同じ9つ（`PREFECTURE_AREAS`・2026-12-02 判断・札 journey.photo-ios#797）。中部は北陸、甲信越、東海の小見出しに分ける。
 * 小見出しは3つの画面で同じ形（`AreaSubhead`）
 */
export default function PrefChips({ currentSlug, headingLevel = 3 }: { currentSlug?: string; headingLevel?: 3 | 4 }) {
    const H = `h${headingLevel}` as "h3" | "h4";
    const Sub = `h${headingLevel + 1}` as "h4" | "h5";
    const groups = groupByArea(PREFECTURES.filter((p) => p.slug !== currentSlug), (p) => p.slug);
    return (
        <div data-testid="today-pref-links">
            {groups.map(({ area, parts }) => (
                <div key={area.name} className="mb-4">
                    <H className="m-0 mb-2 font-semibold text-text-2" style={HEAD_STYLE}>{area.name}</H>
                    {parts.map((part, i) => part.subarea ? (
                        <div key={part.subarea.name} data-testid="today-pref-subarea">
                            <AreaSubhead as={Sub} first={i === 0}>{part.subarea.name}</AreaSubhead>
                            <Chips prefs={part.items} />
                        </div>
                    ) : <Chips key="all" prefs={part.items} />)}
                </div>
            ))}
        </div>
    );
}
