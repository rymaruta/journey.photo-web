"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, MapPinIcon } from "@heroicons/react/24/outline";
import { ROUTES } from "@/lib/routes";
import { searchSpotRows } from "@/lib/utils/spots";
import type { useSpotSearchIndex } from "@/lib/hooks/useSpotSearchIndex";
import SpacedParts from "../components/SpacedParts";
import SectionHead from "../components/SectionHead";
import SpotPhoto from "../components/SpotPhoto";
import { SectionCredits } from "../components/SpotPhotoParts";
import { RetryButton } from "../components/StateViews";
import { BTN_LINE } from "../components/buttonStyles";

/**
 * **「探す」の観光スポットの結果**（2026-12-26 の板 Search_results）。写真の結果とは別の節で、件数も混ぜない。
 *
 * 2026-09-30 のレビュー:「探す」で「銀山温泉」を検索すると写真0件になり、
 * 撮影地ガイドは存在するのに検索結果から案内されない。写真が0枚でも、
 * 撮影地のガイドから目的地を選べるようにする（投稿が少ない今こそ要る）。
 *
 * - 名前だけの索引（約 130KB）は、**語を打ったときに1回だけ**取る。取るのは親（`GalleryPageClient`）で、
 *   ここは受け取るだけ——写真の側の「0件」の言い方と同じ答えを見る（別々に取ると、読み直したあとに食い違う）
 * - 探している間は1行だけ。骨組みで場所を取らない（当たらない語の方が多く、届いたあとに上へ縮む）
 * - 読めなかったら区画の中の小さな形。写真の結果はそのまま使える。当たりが0件なら節ごと出さない
 * - 出典は一覧の下に、畳まずまとめる（見えている行の写真のぶんだけ）
 * - 写真の枚数、人気、評価は出さない（台帳は数を持たない）
 */
export const SPOT_RESULTS_ID = "search-spot-heading";

/** 最初に見せる件数。「県の名前」で当てると数十件になるので、残りはボタンで開く（PC は3列の6つ目のマスにボタン） */
const INITIAL = 5;

/** 56 の写真。無い所と読めなかった所はピン（行の高さと導線は変えない） */
function Thumb56({ src, onFail }: { src?: string; onFail: () => void }) {
    return (
        <span className="relative flex flex-none w-[56px] h-[56px] items-center justify-center rounded-lg overflow-hidden bg-surface-2 text-text-3">
            {src
                ? <SpotPhoto src={src} sizes="56px" cell={1} onFail={onFail} />
                : <MapPinIcon aria-hidden="true" style={{ width: 20, height: 20 }} />}
        </span>
    );
}

export default function SpotSearchResults({ query, locale, index, hasPhotos }: {
    query: string; locale: string;
    index: ReturnType<typeof useSpotSearchIndex>;
    /** 下に写真の結果が出ているか（読めなかったときに「写真の結果は、そのまま見られます」と言えるか） */
    hasPhotos: boolean;
}) {
    const en = locale === "en";
    const q = query.trim();
    const { rows, failed, pending, retry } = index;
    /** 開いた語。**語が変わったら自然に畳まれる**（effect で戻さない） */
    const [expandedFor, setExpandedFor] = useState<string | null>(null);
    const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());
    const expanded = expandedFor === q;
    const hits = useMemo(() => (q && rows ? searchSpotRows(rows, q) : []), [rows, q]);
    if (!q) return null;

    const head = (count?: string) => (
        <SectionHead id={SPOT_RESULTS_ID} eyebrow={en ? "Places" : "場所"} title={en ? "Photo spots" : "観光スポット"} count={count} className="mb-3" />
    );
    if (failed) {
        return (
            <section aria-labelledby={SPOT_RESULTS_ID} className="mt-5 lg:mt-12" data-testid="search-spot-error">
                {head()}
                <div className="pt-2 pb-5 border-b border-line">
                    <p className="m-0" style={{ fontSize: "15px", lineHeight: "22px" }}>{en ? "Couldn't load photo spots." : "観光スポットを読み込めませんでした。"}</p>
                    {hasPhotos && <p className="m-0 mt-1 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>{en ? "Your photo results are still below." : "写真の結果は、そのまま見られます。"}</p>}
                    <RetryButton onRetry={retry} locale={en ? "en" : "ja"} inline className="mt-3" />
                </div>
            </section>
        );
    }
    if (pending) {
        return (
            <p role="status" data-testid="search-spot-pending" className="m-0 mt-3 flex items-center min-h-[44px] text-text-3" style={{ fontSize: "13px", lineHeight: "18px" }}>
                {en ? "Looking for photo spots" : "観光スポットを探しています"}
            </p>
        );
    }
    if (hits.length === 0) return null;
    const shown = expanded ? hits : hits.slice(0, INITIAL);
    const imageOf = (s: (typeof hits)[number]) => (s.image && !failedImages.has(s.image.src) ? s.image : undefined);

    return (
        <section aria-labelledby={SPOT_RESULTS_ID} className="mt-5 lg:mt-12" data-testid="search-spot-results">
            {head(en ? `${hits.length} spot${hits.length === 1 ? "" : "s"}` : `${hits.length}か所`)}
            <ul className="list-none m-0 p-0 grid grid-cols-1 lg:grid-cols-3 lg:gap-x-8">
                {shown.map((s) => (
                    <li key={s.s} className="min-w-0 border-b border-line">
                        <Link href={`${ROUTES.SPOTS}/${s.s}`} prefetch={false}
                              className="flex items-center gap-3 py-2 min-h-[72px] rounded text-white no-underline hover:text-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
                            <Thumb56 src={imageOf(s)?.src} onFail={() => { if (s.image) setFailedImages((prev) => new Set(prev).add(s.image!.src)); }} />
                            <span className="min-w-0 flex-1">
                                <span className="block font-serif font-bold wrap-anywhere" style={{ fontSize: "17px", lineHeight: "24px" }}>{s.n}</span>
                                <span className="block text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>
                                    <SpacedParts parts={[en ? "Photo spot" : "観光スポット", s.g]} />
                                </span>
                            </span>
                            <ChevronRightIcon aria-hidden="true" className="flex-none text-text-3" style={{ width: 16, height: 16 }} />
                        </Link>
                    </li>
                ))}
                {hits.length > INITIAL && (
                    <li className="pt-3 lg:pt-0 lg:flex lg:items-center lg:min-h-[72px]">
                        <button type="button" onClick={() => setExpandedFor(expanded ? null : q)} aria-expanded={expanded}
                                className={`w-full inline-flex items-center justify-center gap-2 ${BTN_LINE} hover:bg-white/10 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}
                                style={{ lineHeight: "22px", touchAction: "manipulation" }}>
                            {expanded
                                ? (en ? "Show fewer" : "閉じる")
                                : (en ? `Show all ${hits.length} spots` : `${hits.length}か所をすべて表示する`)}
                            {expanded ? <ChevronUpIcon aria-hidden="true" style={{ width: 20, height: 20 }} /> : <ChevronDownIcon aria-hidden="true" style={{ width: 20, height: 20 }} />}
                        </button>
                    </li>
                )}
            </ul>
            <SectionCredits testId="search-spot-credits"
                            items={shown.flatMap((s) => { const c = imageOf(s)?.credit; return c ? [{ key: `search-${s.s}`, name: s.n, credit: c }] : []; })} />
        </section>
    );
}
