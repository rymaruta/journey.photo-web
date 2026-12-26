// app/components/SpotVisitFacts.tsx
//
// **観光スポットの頁の「行く前に知りたい事実」の段**（札 rymaruta/journey.photo-ios#527 の案 2・2026-11-11）。
// 見頃・アクセス・開いている時間と料金・撮影の決まり。データは `lib/data/spotVisitFacts.ts`。
//
// - どの段も、**出典の揃った行が1つも無ければ出さない**（`cleanVisitFacts` が落とした後の値を受ける）
// - 段ごとに出典の行を付ける。「（公式サイトより、〇月〇日確認）」と書く（journey.photo-ios#535・2026-11-11）。
//   人が確かめたとは書かない（「運営」「確認済み」を名乗らない）
// - 見た目は頁のほかの段と同じ部品（`SpotParts`・2026-12-26）
import React from "react";
import type { SpotVisitFactsView as SpotVisitFacts, VisitFactSource, PhotoRule } from "@/lib/data/spotVisitFactsCore";
import { sourcesOf } from "@/lib/data/spotVisitFactsCore";
import { CARD_BOX, DashList, FactList, Head, PairList, SourceLines } from "./SpotParts";

/** 段の出典（同じ頁は1回・1行に1つ） */
function VisitSources({ rows, isJa, testId, className }: { rows: ReadonlyArray<VisitFactSource | undefined>; isJa: boolean; testId?: string; className?: string }) {
    return <SourceLines list={sourcesOf(rows).map((s) => ({ url: s.url, title: s.title, day: s.readAt }))} isJa={isJa} official testId={testId} className={className} />;
}

const MODE_JA = { train: "電車", bus: "バス", car: "車", walk: "徒歩", other: "そのほか" } as const;
const MODE_EN = { train: "Train", bus: "Bus", car: "By car", walk: "On foot", other: "Other" } as const;

/** アクセスの段の中身（行き方・駐車場）。段の枠と見出しは `SpotGuideClient` の「アクセス」 */
export function VisitAccessRows({ facts, isJa }: { facts: SpotVisitFacts; isJa: boolean }) {
    const access = facts.access ?? [];
    const parking = facts.parking;
    if (!access.length && !parking) return null;
    return (
        <div data-testid="spot-visit-access">
            <FactList rows={[
                ...access.map((a) => ({ label: (isJa ? MODE_JA : MODE_EN)[a.mode] ?? a.mode, texts: [a.text] })),
                ...(parking ? [{ label: isJa ? "駐車場" : "Parking", texts: [parking.text] }] : []),
            ]} />
            <VisitSources rows={[...access, parking]} isJa={isJa} testId="spot-visit-access-sources" />
        </div>
    );
}

/** 時間か料金の事実があるか（頁内のリンクの字も、これで変える） */
export function hasHoursOrFees(facts: SpotVisitFacts | null | undefined): boolean {
    return (facts?.hours ?? []).length > 0 || (facts?.fees ?? []).length > 0;
}

/** 開いている時間と料金（アクセスと地図の間） */
export function VisitHoursFees({ facts, isJa }: { facts: SpotVisitFacts; isJa: boolean }) {
    const hours = facts.hours ?? [];
    const fees = facts.fees ?? [];
    if (!hasHoursOrFees(facts)) return null;
    return (
        <section aria-labelledby="spot-hours" data-testid="spot-hours">
            <Head id="spot-hours" eyebrow={isJa ? "行く前に" : "BEFORE YOU GO"}>{isJa ? "開いている時間と料金" : "Hours and admission"}</Head>
            <FactList rows={[
                ...(hours.length > 0 ? [{ label: isJa ? "時間" : "Hours", texts: hours.map((h) => h.text) }] : []),
                ...(fees.length > 0 ? [{ label: isJa ? "料金" : "Admission", texts: fees.map((f) => f.text) }] : []),
            ]} />
            <VisitSources rows={[...hours, ...fees]} isJa={isJa} testId="spot-hours-sources" />
        </section>
    );
}

/** 見頃（季節の見どころの事実）。撮影ガイドの前 */
export function VisitSeasons({ facts, isJa, className = "" }: { facts: SpotVisitFacts; isJa: boolean; className?: string }) {
    const rows = facts.bestSeasons ?? [];
    if (!rows.length) return null;
    return (
        <section className={className} aria-labelledby="spot-best-season" data-testid="spot-best-season">
            <Head id="spot-best-season" eyebrow={isJa ? "撮る前に" : "BEFORE YOU SHOOT"}>{isJa ? "見頃" : "Best time to visit"}</Head>
            <PairList rows={rows.map((r) => ({ label: r.subject, text: r.text }))} />
            <VisitSources rows={rows} isJa={isJa} testId="spot-best-season-sources" />
        </section>
    );
}

const STATUS_JA = { allowed: "可", prohibited: "不可", conditional: "条件つき" } as const;
const STATUS_EN = { allowed: "Allowed", prohibited: "Not allowed", conditional: "With conditions" } as const;

/**
 * 撮影の決まり（三脚・自撮り棒・ドローン・撮影禁止の範囲）。
 *
 * 三つの道具は、公式の頁に書いてあるものだけ行を出す。書いていないものは行ごと出さない——**可否を推して書かない**し、
 * 「記載なし」とも言わない（読んだ頁に無いことは、サイト全体に無いことではない・2026-11-11 確かめ役の指摘）。
 * ドローンには、法律の決まりがあるという一般の注意を必ず添える（公式に書いてあってもなくても）
 */
export function VisitPhotoRules({ facts, isJa, inJapan = true, className = "" }: { facts: SpotVisitFacts; isJa: boolean; inJapan?: boolean; className?: string }) {
    const r = facts.photoRules;
    if (!r) return null;
    const items = ([
        ["tripod", isJa ? "三脚" : "Tripods", r.tripod],
        ["selfieStick", isJa ? "自撮り棒" : "Selfie sticks", r.selfieStick],
        ["drone", isJa ? "ドローン" : "Drones", r.drone],
    ] as Array<[string, string, PhotoRule | undefined]>).filter((x): x is [string, string, PhotoRule] => Boolean(x[2]));
    const notes = r.notes ?? [];
    return (
        <section className={`${CARD_BOX} p-4 lg:p-6 ${className}`} aria-labelledby="spot-photo-rules" data-testid="spot-photo-rules">
            {/* すぐ上の「撮影時の注意」と同じ形の札なので、題も同じ大きさ（15・600） */}
            <h2 id="spot-photo-rules" className="m-0 mb-3 text-white text-base font-semibold">{isJa ? "撮影の決まり" : "Photography rules"}</h2>
                {items.length > 0 && <dl className="m-0 flex flex-col gap-2 text-sm">
                    {items.map(([key, label, rule]) => (
                        <div key={key} className="flex gap-3" data-testid={`photo-rule-${key}`}>
                            <dt className="flex-shrink-0 w-[4.5rem] font-semibold text-white">{label}</dt>
                            <dd className="m-0 min-w-0 text-text-2 wrap-anywhere">
                                <span className="text-white font-semibold">{(isJa ? STATUS_JA : STATUS_EN)[rule.status]}</span>{"　"}{rule.text}
                            </dd>
                        </div>
                    ))}
                </dl>}
                {notes.length > 0 && <DashList small className={items.length > 0 ? "mt-3" : ""} items={notes.map((n) => n.text)} />}
                <p className="m-0 mt-3 text-xs text-text-3" data-testid="photo-rule-drone-law">
                    {/* 法律名は日本のスポットだけ。海外に日本の法律を出さない（#559 の確かめ） */}
                    {inJapan
                        ? isJa
                            ? "ドローンは、施設の決まりとは別に、航空法と小型無人機等飛行禁止法の決まりがあります。"
                            : "Apart from the site's own rules, drones are regulated in Japan by the Civil Aeronautics Act and the Small Unmanned Aircraft Flight Prohibition Act."
                        : isJa
                          ? "ドローンは、施設の決まりとは別に、その国や地域の法律の決まりがあります。"
                          : "Apart from the site's own rules, drones are also subject to the laws of the country or region."}
                </p>
                <VisitSources rows={[r.tripod, r.selfieStick, r.drone, ...notes]} isJa={isJa} testId="spot-photo-rules-sources" className="mt-3" />
        </section>
    );
}
