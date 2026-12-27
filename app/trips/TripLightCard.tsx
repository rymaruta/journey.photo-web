"use client";

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import type { TripPlan } from "../../lib/hooks/useTripPlans";
import type { SpotRef } from "../../lib/data/spotLink";
import { spotBodyUrl } from "../../lib/utils/spotUpload";
import { spotTimeZone, todayIn } from "../../lib/utils/sunTimes";
import { dayLightCells, lightCellText, type DayLight } from "../../lib/utils/lightCalendar";
import { parseTripSpotBody, seasonOfMonth, tripLightCandidates } from "../../lib/utils/tripLight";
import { ROUTES } from "../../lib/routes";
import { spotRowThumbPath } from "../../lib/utils/spotThumbPath";
import { tripDayText } from "../../lib/utils/tripDates";
import SpacedParts from "@/app/components/SpacedParts";

/**
 * 旅行プランの**当日モード**（前日から最終日まで・`lib/utils/tripLight.ts`）。
 * 今日か明日に予定した撮影スポットの、旅先の時計での光の時刻と、その季節の案内を出す。
 *
 *  - 本文（`/app/data/spots/<slug>.json`）は**当たった候補だけ**読む（索引の 865KB は読まない）
 *  - 読めない・当たらない間は**何も出さない**（おまけの札なので、断りで画面を埋めない）
 *  - 言い分け（白夜・終日・翌…）は観光スポットの頁の月別の光の表と同じ（`dayLightCells`）。天気は含まないと書く
 */
type Shown = {
    planId: string;
    slug: string;
    name: string;
    /** 小さい写真が在る */
    thumb: boolean;
    ymd: string;
    isTomorrow: boolean;
    dayNumber: number;
    cells: DayLight;
    guide: { season: string; text: string } | null;
};

const SEASON: Record<string, [string, string]> = {
    spring: ["春", "Spring"], summer: ["夏", "Summer"], autumn: ["秋", "Autumn"], winter: ["冬", "Winter"],
};

/** 端末の暦の今日（旅先で開けばその土地の今日） */
function localToday(): string | null {
    try {
        return todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);
    } catch {
        return null;
    }
}

export default function TripLightCard({ plans, spots, en }: { plans: readonly TripPlan[]; spots: Record<string, SpotRef>; en: boolean }) {
    const [shown, setShown] = React.useState<Shown | null>(null);
    // 今日（端末の暦）。**画面に戻ったときに確かめ直す**——ホーム画面から開く形は裏に回しても
    // ページが生きたまま残るので、前日の夜に開いたまま朝に戻ると「明日」のままだった
    const [today, setToday] = React.useState<string | null>(null);
    React.useEffect(() => {
        const check = () => {
            if (document.visibilityState !== "visible") return;
            setToday((prev) => {
                const now = localToday();
                return now === prev ? prev : now;
            });
        };
        check();
        document.addEventListener("visibilitychange", check);
        return () => document.removeEventListener("visibilitychange", check);
    }, []);
    // 変わったときだけ読み直す（プランの中身を文字にして比べる）
    const key = JSON.stringify(plans.map((p) => [p.planId, p.startDate, p.endDate, p.days]));

    React.useEffect(() => {
        let alive = true;
        (async () => {
            if (!today) return;
            // **今日の予定を先に**——プランの並びで外側を回すと、一覧の上にある「明日出発」のプランが
            // 別のプランの「今日」より先に出ていた。今日の候補を全部のプランから先に、明日はその後
            const all = plans.flatMap((plan) => tripLightCandidates(plan, today).map((cand) => ({ plan, cand })));
            all.sort((a, b) => Number(a.cand.isTomorrow) - Number(b.cand.isTomorrow));
            for (const { plan, cand } of all) {
                for (const spotId of cand.spotIds) {
                    const slug = spots[spotId]?.slug;
                    if (!slug) continue;
                    try {
                        const res = await fetch(spotBodyUrl(slug));
                        if (!alive) return;
                        if (!res.ok) continue;
                        const body = parseTripSpotBody(await res.json(), slug);
                        if (!alive) return;
                        const zone = body ? spotTimeZone(body.timeZone, body.country) : null;
                        const cells = body && zone ? dayLightCells(cand.ymd, body.coords, zone) : null;
                        if (!body || !cells) continue;
                        const season = seasonOfMonth(Number(cand.ymd.slice(5, 7)));
                        setShown({
                            planId: plan.planId, slug, name: body.name, thumb: !spots[spotId]?.noThumb, ymd: cand.ymd,
                            isTomorrow: cand.isTomorrow, dayNumber: cand.dayNumber, cells,
                            guide: body.seasonalGuide.find((g) => g.season === season) ?? null,
                        });
                        return;
                    } catch {
                        if (!alive) return;
                    }
                }
            }
            if (alive) setShown(null);
        })();
        return () => {
            alive = false;
        };
        // `key` がプランの中身を表す（plans の参照が毎回変わっても読み直さない）
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, spots, today]);

    if (!shown) return null;
    const when = shown.isTomorrow ? (en ? "Tomorrow" : "明日") : (en ? "Today" : "今日");
    const dayName = en ? `Day ${shown.dayNumber}` : `${shown.dayNumber}日目`;
    const date = tripDayText(shown.ymd, en);
    // 「16:41–17:33」の線は、画面の言葉にそろえて「〜」にする（英語はそのまま）
    const time = (cell: Parameters<typeof lightCellText>[0]) => lightCellText(cell, !en).replace(/–/g, en ? "–" : "〜");
    const rows: [string, string][] = [
        [en ? "Sunrise" : "日の出", time(shown.cells.sunrise)],
        [en ? "Evening golden hour" : "夕方のゴールデンアワー", time(shown.cells.eveningGolden)],
        [en ? "Sunset" : "日の入り", time(shown.cells.sunset)],
    ];
    const note = "m-0 text-xs text-text-3 [word-break:auto-phrase]";
    return (
        <section className="mt-5 lg:mt-8 rounded-2xl bg-surface ring-1 ring-inset ring-line p-4 lg:p-5 lg:pr-8 lg:flex lg:items-center lg:gap-8" aria-labelledby="trip-light-title" data-testid="trip-light">
            <Link href={`${ROUTES.SPOTS}/${shown.slug}`} prefetch={false} aria-labelledby="trip-light-title"
                  className="group flex items-center gap-4 lg:gap-8 min-h-[44px] lg:flex-1 lg:min-w-0 no-underline rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                  style={{ touchAction: "manipulation" }}>
                {shown.thumb && (
                    // `next/image` は静的書き出しで最適化が効かない。隣の字が名前を言うので alt は空
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={spotRowThumbPath(shown.slug)} alt="" width={240} height={180} decoding="async"
                         className="flex-none w-[96px] lg:w-[240px] aspect-[4/3] object-cover rounded-xl bg-surface-4" />
                )}
                <div className="flex-1 min-w-0">
                    <p className="m-0 eyebrow text-accent">
                        <SpacedParts parts={[when, dayName]} />
                        {date && <span className="hidden lg:inline ml-1.5">{date}</span>}
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                        <h2 id="trip-light-title" className="m-0 min-w-0 font-serif font-bold text-white text-[22px] leading-[28px] wrap-anywhere [word-break:auto-phrase] group-hover:text-accent">
                            {shown.name}
                        </h2>
                        <ChevronRightIcon aria-hidden="true" className="hidden lg:block flex-none text-accent" style={{ width: 16, height: 16 }} />
                    </div>
                    {date && <p className="m-0 mt-0.5 text-xs text-text-3 lg:hidden">{date}</p>}
                </div>
                <ChevronRightIcon aria-hidden="true" className="flex-none text-text-3 lg:hidden" style={{ width: 16, height: 16 }} />
            </Link>
            <div className="mt-3 pt-3 border-t border-line lg:mt-0 lg:pt-0 lg:border-t-0 lg:flex-none lg:max-w-[420px]">
                <dl className="m-0 flex flex-wrap justify-between gap-y-2 lg:justify-start lg:gap-x-6">
                    {rows.map(([label, value], i) => (
                        <div key={label} className={i > 0 ? "pl-4 max-[359px]:pl-2 lg:pl-6 border-l border-line" : ""}>
                            <dt className="text-xs text-text-3 whitespace-nowrap">{label}</dt>
                            <dd className="m-0 mt-0.5 font-semibold tabular-nums text-white whitespace-nowrap text-[15px] leading-[22px] lg:text-[20px] lg:leading-[26px]">{value}</dd>
                        </div>
                    ))}
                </dl>
                {shown.guide && (
                    <p className="m-0 mt-2 text-[13px] leading-[18px] text-text-2 [word-break:auto-phrase]">
                        {(SEASON[shown.guide.season] ?? SEASON.winter)[en ? 1 : 0]}: {shown.guide.text}
                    </p>
                )}
                <p className={`${note} mt-2`}>
                    {en ? "Calculated in local time. Weather and shadows from terrain are not included."
                        : "現地時刻の計算値。天気や、山と建物の影は含みません。"}
                </p>
            </div>
        </section>
    );
}
