// app/today/PrefChips.tsx（サーバーコンポーネント）
//
// **47県のリンク**（地方ごと）。/today の下と、各県の頁の下の「ほかの県」で使う。
// JavaScript が無くても辿れる（位置情報が断られたときの行き先でもある）。
//
// 形は 2026-12-26 の板 Today_hub: 地方は細い線で区切り、名前は明朝 17。電話はチップを5列の格子に、PC は地方を2列に分け、
// 左に地方の名前、右にチップ。

import Link from "next/link";
import { PREFECTURES, groupByArea, type Prefecture } from "@/lib/data/prefectures";
import { ROUTES } from "@/lib/routes";
import { shortPrefName } from "@/lib/data/todayPlaces";
import { CHIP_OFF, CHIP_ON, CHIP_SIZE, CHIP_HIT } from "@/app/components/chipStyles";
import AreaSubhead from "@/app/components/AreaSubhead";

/** 電話の5列（1つ約65px）に「神奈川」「北海道」が収まるよう、左右だけ詰める */
const CHIP = `${CHIP_HIT} flex w-full items-center justify-center rounded-full whitespace-nowrap px-1 sm:inline-flex sm:w-auto sm:px-[14px]`;
const SIZE = { fontSize: CHIP_SIZE.fontSize, lineHeight: CHIP_SIZE.lineHeight, minHeight: CHIP_SIZE.minHeight, minWidth: CHIP_SIZE.minWidth } as const;

/** 県のチップの並び。今の県は押せない真鍮のチップ（リンクの数は変えない） */
function Chips({ prefs, currentSlug }: { prefs: Prefecture[]; currentSlug?: string }) {
    return (
        <ul className="m-0 grid grid-cols-5 gap-2 p-0 sm:flex sm:flex-wrap sm:gap-x-1.5" style={{ listStyle: "none" }}>
            {prefs.map((p, i) => (
                // 6県（東北）は5列だと1つだけ次の行に落ちるので、3つずつの2行にする
                <li key={p.slug} className={prefs.length === 6 && i === 3 ? "col-start-1" : undefined}>
                    {p.slug === currentSlug
                        ? <span aria-current="page" className={`${CHIP} ${CHIP_ON}`} style={SIZE}>{shortPrefName(p)}</span>
                        : <Link href={ROUTES.TODAY_PREF(p.slug)} prefetch={false} className={`${CHIP} ${CHIP_OFF} transition-colors`} style={SIZE}>{shortPrefName(p)}</Link>}
                </li>
            ))}
        </ul>
    );
}

/**
 * 地方はアプリと同じ9つ（`PREFECTURE_AREAS`・2026-12-02 判断・札 journey.photo-ios#797）。中部は北陸、甲信越、東海の小見出しに分ける。
 * 小見出しは3つの画面で同じ形（`AreaSubhead`）。PC だけ、チップの左に置く
 */
export default function PrefChips({ currentSlug }: { currentSlug?: string }) {
    const groups = groupByArea(PREFECTURES, (p) => p.slug);
    // PC の左の列は北海道から中部まで
    const half = groups.findIndex((g) => g.parts.length > 1) + 1;
    return (
        <div data-testid="today-pref-links" className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-16">
            {[groups.slice(0, half), groups.slice(half)].map((side, s) => (
                <div key={s}>
                    {side.map(({ area, parts }) => (
                        <div key={area.name} className="border-t border-line pt-3 pb-4 lg:grid lg:grid-cols-[72px_minmax(0,1fr)] lg:gap-x-4 lg:py-[14px]">
                            <h3 className="m-0 font-serif text-lg font-bold text-white lg:leading-[36px]">{area.name}</h3>
                            <div className="mt-2 lg:mt-0 lg:flex lg:flex-col lg:gap-[10px]">
                                {parts.map((part, i) => part.subarea ? (
                                    <div key={part.subarea.name} data-testid="today-pref-subarea"
                                         className={`lg:grid lg:grid-cols-[48px_minmax(0,1fr)] lg:gap-x-2 lg:[&>h4]:my-0 lg:[&>h4]:pt-[10px] lg:[&>h4]:font-normal ${i === 0 ? "-mt-1 lg:mt-0" : ""}`}>
                                        <AreaSubhead as="h4" first={i === 0}>{part.subarea.name}</AreaSubhead>
                                        <Chips prefs={part.items} currentSlug={currentSlug} />
                                    </div>
                                ) : <Chips key="all" prefs={part.items} currentSlug={currentSlug} />)}
                            </div>
                        </div>
                    ))}
                </div>
            ))}
        </div>
    );
}
