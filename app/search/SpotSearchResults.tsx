"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRightIcon, MapPinIcon } from "@heroicons/react/24/outline";
import { ROUTES } from "@/lib/routes";
import { searchSpotRows } from "@/lib/utils/spots";
import { useSpotSearchIndex } from "@/lib/hooks/useSpotSearchIndex";
import { TopicCreditLine } from "../components/SpotTopicLists";
import SpacedParts from "@/app/components/SpacedParts";
import { ErrorState, LoadingState } from "../components/StateViews";

/**
 * **「さがす」の撮影スポットの結果。** 写真の結果とは別の節で、件数も混ぜない。
 *
 * 2026-09-30 のレビュー:「探す」で「銀山温泉」を検索すると写真0件になり、
 * 撮影地ガイドは存在するのに検索結果から案内されない。写真が0枚でも、
 * 撮影地のガイドから目的地を選べるようにする（投稿が少ない今こそ要る）。
 *
 * ## 取りに行くのは、語を打ったときだけ
 *
 * 名前だけの索引（`/app/data/spot-search.json`・約 130KB／gzip 約 70KB）は、
 * **最初に語が入ったとき1回だけ**取る。ページに埋め込むと、探さない人まで毎回受け取る。
 *
 * 2026-12-21 判断: 届くまでは節の見出しと薄い骨組みを先に出す（届いてから写真の上に割り込むと、写真が押し下がる）。
 * 読めなかったら黙って消さず、「観光スポットを読み込めませんでした」と「もう一度」を出す（写真の結果はそのまま使える）。
 * 当たりが0件と分かったら節ごと畳む。
 *
 * ## 出さないもの
 *
 * 写真の枚数・人気・評価は出さない（台帳は数を持たない。`MapSpotList` と同じ方針）。
 */

/** 画像が消えた・読み込めない場合も撮影スポットへの導線を残す。 */
function SpotSearchThumbnail({ src, onFailure }: { src?: string; onFailure?: () => void }) {
    const [failedSrc, setFailedSrc] = useState<string | null>(null);
    if (!src || failedSrc === src) {
        return (
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-surface-2">
                <MapPinIcon className="h-5 w-5 text-accent" aria-hidden="true" />
            </span>
        );
    }
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" decoding="async" width={48} height={48}
             onError={() => { setFailedSrc(src); onFailure?.(); }}
             className="h-12 w-12 shrink-0 rounded-lg bg-surface-2 object-cover" />
    );
}

/** 最初に見せる件数。「県の名前」で当てると数十件になるので、畳んでおく */
const INITIAL = 5;

export default function SpotSearchResults({ query, locale }: { query: string; locale: string }) {
    const en = locale === "en";
    const q = query.trim();
    const { rows, pending, failed, retry } = useSpotSearchIndex(q);
    /** 開いた語。**語が変わったら自然に畳まれる**（effect で戻さない） */
    const [expandedFor, setExpandedFor] = useState<string | null>(null);
    const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());
    const expanded = expandedFor === q;

    const hits = useMemo(() => (q && rows ? searchSpotRows(rows, q) : []), [rows, q]);
    if (q && (pending || failed)) {
        return (
            <section aria-labelledby="search-spot-heading" className="mb-6"
                     data-testid={pending ? "search-spot-loading" : "search-spot-error"}>
                <h2 id="search-spot-heading" className="m-0 mb-2.5 eyebrow eyebrow-line text-accent">
                    {en ? "Shooting spots" : "観光スポット"}
                </h2>
                <div className="rounded-2xl bg-surface overflow-hidden">
                    {pending
                        ? <LoadingState kind="rows" locale={en ? "en" : "ja"} className="px-3.5" />
                        : <ErrorState message={en ? "Couldn't load photo spots." : "観光スポットを読み込めませんでした。"}
                                      onRetry={retry} locale={en ? "en" : "ja"} />}
                </div>
            </section>
        );
    }
    if (!q || hits.length === 0) return null;
    const shown = expanded ? hits : hits.slice(0, INITIAL);

    return (
        <section aria-labelledby="search-spot-heading" className="mb-6" data-testid="search-spot-results">
            {/* アプリの探すの「撮影スポット（N か所）」と同じ眉＋消える線（iOS の `JPEyebrowLine`） */}
            <h2 id="search-spot-heading" className="m-0 mb-2.5 eyebrow eyebrow-line text-accent">
                {en ? `Shooting spots (${hits.length})` : `観光スポット（${hits.length}か所）`}
            </h2>
            <ul className="list-none m-0 p-0 rounded-2xl bg-surface overflow-hidden">
                {shown.map((s, i) => (
                    <li key={s.s} className={i > 0 ? "border-t border-white/5" : undefined}>
                        <Link href={`${ROUTES.SPOTS}/${s.s}`} prefetch={false}
                              className="flex items-center gap-3 px-3.5 py-2 hover:bg-surface-2 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                              style={{ minHeight: "56px" }}>
                            <SpotSearchThumbnail key={s.image?.src ?? "no-image"} src={s.image?.src} onFailure={() => { if (s.image?.src) setFailedImages((prev) => new Set(prev).add(s.image!.src)); }} />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate font-semibold text-white" style={{ fontSize: "15px", lineHeight: "22px" }}>{s.n}</span>
                                <span className="block truncate text-white/70" style={{ fontSize: "12px", lineHeight: "18px" }}>
                                    <SpacedParts parts={[en ? "Photo spot" : "観光スポット", s.g]} />
                                </span>
                            </span>
                            <ChevronRightIcon aria-hidden="true" className="shrink-0 text-white/50" style={{ width: "18px", height: "18px" }} />
                        </Link>
                        {s.image?.credit && !failedImages.has(s.image.src) && <div className="px-3.5 pb-1"><TopicCreditLine credit={s.image.credit} compact /></div>}
                    </li>
                ))}
            </ul>
            {hits.length > INITIAL && (
                <button type="button" onClick={() => setExpandedFor(expanded ? null : q)}
                        className="mt-2 rounded-full px-4 text-white/80 ring-1 ring-line hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        style={{ minHeight: "44px", fontSize: "13px" }}
                        aria-expanded={expanded}>
                    {expanded
                        ? (en ? "Show fewer" : "閉じる")
                        : (en ? `Show all ${hits.length}` : `すべて表示（${hits.length}か所）`)}
                </button>
            )}
        </section>
    );
}
