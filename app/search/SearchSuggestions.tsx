"use client";

import React from "react";
import Link from "next/link";
import { ClockIcon, HashtagIcon, MagnifyingGlassIcon, MapIcon, MapPinIcon, SunIcon, UserIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { ROUTES } from "@/lib/routes";
import { PREFECTURES } from "@/lib/data/prefectures";
import type { HomePlaceCard } from "@/lib/data/homePlaceTiles";
import type { SearchSeasonCard } from "@/lib/data/searchSeasons";
import type { useSpotSearchIndex } from "@/lib/hooks/useSpotSearchIndex";
import { clearRecentSearches, readRecentSearches, removeRecentSearch } from "@/lib/utils/recentSearches";
import { normalizeSpotName, searchSpotRows } from "@/lib/utils/spots";
import { CHIP_HIT, CHIP_OFF, CHIP_ROW, CHIP_SIZE } from "../components/chipStyles";
import { SectionTitle } from "../components/SectionHead";
import { RetryButton } from "../components/StateViews";

/**
 * **検索欄を押してからの候補**（iOS の `SearchSuggestionsView`）。検索欄を押した人だけが読む部品（`GalleryPageClient` が後から取る）。
 *
 *     空のとき     最近の検索 → 場所のチップ → 季節のチップ
 *     打っている間 都道府県 → 観光スポット（4つ）→ 季節 → 写真、タグ、人
 *
 * 観光スポットの行は写真を取りに行かない（1文字ごとに画像の取得が増えるのと、出典の置き場が無いため）
 */
const SPOTS_SHOWN = 4;
const PREFS_SHOWN = 3;
const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";
const ROW = `w-full flex items-center gap-3 min-h-[56px] py-2 text-left rounded text-white no-underline hover:text-accent-strong transition-colors ${FOCUS}`;
const CHIP = `${CHIP_HIT} inline-flex items-center gap-1.5 rounded-full no-underline whitespace-nowrap transition-colors ${CHIP_OFF}`;
const CHIP_STYLE = { ...CHIP_SIZE, touchAction: "manipulation" } as const;
const TEXT_BUTTON = `flex-none inline-flex items-center justify-end min-h-[44px] min-w-[44px] rounded text-accent hover:text-accent-strong transition-colors ${FOCUS}`;

export type SearchSuggestData = {
    places: ReadonlyArray<Pick<HomePlaceCard, "pref" | "label" | "labelEn" | "count">>;
    seasons: ReadonlyArray<Pick<SearchSeasonCard, "key" | "label" | "labelEn" | "href" | "count">>;
    /** 県のスラッグ（海外は overseas）と件数 */
    areas: ReadonlyArray<readonly [slug: string, count: number]>;
};

export type SearchSuggestionsProps = {
    query: string;
    en: boolean;
    /** ログインを確かめている間は `undefined`（最近の検索を出さない） */
    userId: string | null | undefined;
    data: SearchSuggestData | null;
    index: ReturnType<typeof useSpotSearchIndex>;
    /** 打った語と同じタグ（写真にあるときだけ） */
    tag: string | null;
    onWord: (word: string) => void;
    /** 「写真を見る」「すべて見る」。語を確定して結果へ */
    onSubmit: () => void;
    onTag: (tag: string) => void;
    /** この部品を読めなかったときに、もとの画面へ戻す（`GalleryPageClient`） */
    onClose: () => void;
};

/** 当たった字を太くする */
function Marked({ text, query }: { text: string; query: string }) {
    const at = text.toLowerCase().indexOf(query.toLowerCase());
    if (at < 0) return <>{text}</>;
    return <>{text.slice(0, at)}<b className="font-bold">{text.slice(at, at + query.length)}</b>{text.slice(at + query.length)}</>;
}

function RowBody({ icon: Icon, title, sub, count }: { icon: typeof MapPinIcon; title: React.ReactNode; sub?: string; count?: string }) {
    return (
        <>
            <span aria-hidden="true" className="flex-none inline-flex items-center justify-center w-[40px] h-[40px] rounded-lg bg-surface-2 text-text-2"><Icon style={{ width: 18, height: 18 }} /></span>
            <span className="min-w-0 flex-1">
                <span className="block wrap-anywhere" style={{ fontSize: "15px", lineHeight: "22px" }}>{title}</span>
                {sub && <span className="block text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{sub}</span>}
            </span>
            {count && <span className="flex-none text-text-3 tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>{count}</span>}
        </>
    );
}

const LIST = "list-none m-0 p-0 divide-y divide-line";

export default function SearchSuggestions({ query, en, userId, data, index, tag, onWord, onSubmit, onTag }: SearchSuggestionsProps) {
    const q = query.trim();
    const read = () => ({ userId, words: userId === undefined ? [] : readRecentSearches(userId) });
    const [held, setHeld] = React.useState(read);
    // 人が決まった、替わったら、その人の控えを読み直す
    if (held.userId !== userId) setHeld(read());
    const recent = held.words;
    /** 消した行の番号。押したボタンごと消えるので、次の行の ✕、無ければ「場所から探す」へ焦点を渡す */
    const removedAt = React.useRef<number | null>(null);
    const root = React.useRef<HTMLDivElement>(null);
    const drop = (at: number, words: string[]) => { removedAt.current = at; setHeld({ userId, words }); };
    React.useEffect(() => {
        const at = removedAt.current;
        if (at === null) return;
        removedAt.current = null;
        const left = root.current?.querySelectorAll<HTMLElement>("[data-recent-remove]") ?? [];
        const to = left[Math.min(at, left.length - 1)] ?? root.current?.querySelector<HTMLElement>("#suggest-places");
        if (!to) return;
        if (left.length === 0) to.tabIndex = -1;
        to.focus({ preventScroll: true });
    }, [recent]);
    const places = data?.places ?? [];
    const seasons = data?.seasons ?? [];
    const spots = (n: number) => (en ? `${n} spot${n === 1 ? "" : "s"}` : `${n}か所`);

    if (!q) {
        return (
            <div ref={root} className="mt-5 flex flex-col gap-6" data-testid="search-suggestions">
                {recent.length > 0 && (
                    <section aria-labelledby="suggest-recent">
                        <div className="flex items-center justify-between gap-3">
                            <SectionTitle id="suggest-recent" className="">{en ? "Recent searches" : "最近の検索"}</SectionTitle>
                            <button type="button" className={TEXT_BUTTON} style={{ fontSize: "13px", lineHeight: "18px" }}
                                    aria-label={en ? "Clear all recent searches" : "最近の検索をすべて消す"} onClick={() => drop(0, clearRecentSearches(userId))}>
                                {en ? "Clear all" : "すべて消す"}
                            </button>
                        </div>
                        <ul className={LIST}>
                            {recent.map((w, i) => (
                                <li key={w} className="flex items-center">
                                    <button type="button" onClick={() => onWord(w)} aria-label={en ? `Search for ${w}` : `${w}で探す`}
                                            className={`flex-1 min-w-0 flex items-center gap-3 min-h-[44px] text-left rounded ${FOCUS}`} style={{ fontSize: "15px", lineHeight: "22px", touchAction: "manipulation" }}>
                                        <ClockIcon aria-hidden="true" className="flex-none text-text-3" style={{ width: 18, height: 18 }} />
                                        <span className="min-w-0 truncate">{w}</span>
                                    </button>
                                    <button type="button" data-recent-remove="" onClick={() => drop(i, removeRecentSearch(w, userId))} aria-label={en ? `Remove "${w}" from recent searches` : `「${w}」を最近の検索から消す`}
                                            className={`flex-none inline-flex items-center justify-center w-[44px] h-[44px] rounded text-text-3 hover:text-white ${FOCUS}`} style={{ touchAction: "manipulation" }}>
                                        <XMarkIcon aria-hidden="true" style={{ width: 16, height: 16 }} />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
                <section aria-labelledby="suggest-places">
                    <SectionTitle id="suggest-places">{en ? "Browse by place" : "場所から探す"}</SectionTitle>
                    <ul className={CHIP_ROW} style={{ listStyle: "none" }}>
                        {places.map((p) => (
                            <li key={p.pref}><Link href={ROUTES.SPOT_AREA(p.pref)} prefetch={false} className={CHIP} style={CHIP_STYLE}>
                                {en ? p.labelEn : p.label}<span className="text-text-3 tabular-nums" style={{ fontSize: "12px" }}>{p.count}</span>
                            </Link></li>
                        ))}
                        <li><Link href={ROUTES.SPOTS} prefetch={false} className={CHIP} style={CHIP_STYLE}>{en ? "All 47" : "47都道府県"}</Link></li>
                        <li><Link href={ROUTES.SPOT_AREA("overseas")} prefetch={false} className={CHIP} style={CHIP_STYLE}>{en ? "Overseas" : "海外"}</Link></li>
                    </ul>
                </section>
                {seasons.length > 0 && (
                    <section aria-labelledby="suggest-seasons">
                        <SectionTitle id="suggest-seasons">{en ? "Seasons" : "季節"}</SectionTitle>
                        <ul className={CHIP_ROW} style={{ listStyle: "none" }}>
                            {seasons.map((s) => (
                                <li key={s.key}><Link href={s.href} prefetch={false} className={CHIP} style={CHIP_STYLE}>
                                    {en ? s.labelEn : s.label}<span className="text-text-3 tabular-nums" style={{ fontSize: "12px" }}>{s.count}</span>
                                </Link></li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
        );
    }

    const n = normalizeSpotName(q);
    const countOf = new Map(data?.areas ?? []);
    // 頭から当てる（「京都」で東京都を出さない）
    const prefs = !n ? [] : PREFECTURES.filter((p) => (countOf.get(p.slug) ?? 0) > 0
        && (normalizeSpotName(p.name).startsWith(n) || normalizeSpotName(p.nameEn).startsWith(n))).slice(0, PREFS_SHOWN);
    const hits = index.rows ? searchSpotRows(index.rows, q) : [];
    const seasonHits = !n ? [] : seasons.filter((s) => normalizeSpotName(s.label).includes(n) || normalizeSpotName(s.labelEn).includes(n));

    return (
        <div className="mt-4 flex flex-col gap-4" data-testid="search-suggestions">
            {prefs.length > 0 && (
                <section aria-labelledby="suggest-prefs">
                    <SectionTitle id="suggest-prefs" className="">{en ? "Places" : "場所"}</SectionTitle>
                    <ul className={LIST}>
                        {prefs.map((p) => (
                            <li key={p.slug}><Link href={ROUTES.SPOT_AREA(p.slug)} prefetch={false} className={ROW}>
                                <RowBody icon={MapIcon} title={<Marked text={en ? p.nameEn : p.name} query={q} />} sub={en ? "Prefecture" : "都道府県"} count={spots(countOf.get(p.slug) ?? 0)} />
                            </Link></li>
                        ))}
                    </ul>
                </section>
            )}
            {index.failed ? (
                <div data-testid="suggest-spots-failed">
                    <p className="m-0" style={{ fontSize: "15px", lineHeight: "22px" }}>{en ? "Couldn't load photo spots." : "観光スポットを読み込めませんでした。"}</p>
                    <RetryButton onRetry={index.retry} locale={en ? "en" : "ja"} inline className="mt-2" />
                </div>
            ) : index.pending ? (
                <p role="status" className="m-0 flex items-center min-h-[44px] text-text-3" style={{ fontSize: "13px", lineHeight: "18px" }}>{en ? "Looking for photo spots" : "観光スポットを探しています"}</p>
            ) : hits.length > 0 && (
                <section aria-labelledby="suggest-spots">
                    <div className="flex items-center justify-between gap-3">
                        <SectionTitle id="suggest-spots" className="">{en ? "Photo spots" : "観光スポット"}</SectionTitle>
                        {hits.length > SPOTS_SHOWN && (
                            <button type="button" onClick={onSubmit} className={TEXT_BUTTON} style={{ fontSize: "13px", lineHeight: "18px" }}>
                                {en ? `See all ${hits.length}` : `すべて見る ${hits.length}か所`}
                            </button>
                        )}
                    </div>
                    <ul className={LIST}>
                        {hits.slice(0, SPOTS_SHOWN).map((s) => (
                            <li key={s.s}><Link href={`${ROUTES.SPOTS}/${s.s}`} prefetch={false} className={ROW}>
                                <RowBody icon={MapPinIcon} title={<Marked text={en && s.e ? s.e : s.n} query={q} />} sub={s.g} />
                            </Link></li>
                        ))}
                    </ul>
                </section>
            )}
            {seasonHits.length > 0 && (
                <section aria-labelledby="suggest-season-hits">
                    <SectionTitle id="suggest-season-hits" className="">{en ? "Seasons" : "季節"}</SectionTitle>
                    <ul className={LIST}>
                        {seasonHits.map((s) => (
                            <li key={s.key}><Link href={s.href} prefetch={false} className={ROW}>
                                <RowBody icon={SunIcon} title={<Marked text={en ? s.labelEn : s.label} query={q} />} count={spots(s.count)} />
                            </Link></li>
                        ))}
                    </ul>
                </section>
            )}
            <ul className={`${LIST} border-t border-line`}>
                <li><button type="button" onClick={onSubmit} className={ROW} style={{ touchAction: "manipulation" }}>
                    <RowBody icon={MagnifyingGlassIcon} title={en ? `Photos for "${q}"` : `「${q}」の写真を見る`} />
                </button></li>
                {tag && (
                    <li><button type="button" onClick={() => onTag(tag)} className={ROW} style={{ touchAction: "manipulation" }}>
                        <RowBody icon={HashtagIcon} title={`#${tag}`} sub={en ? "Tag" : "タグ"} />
                    </button></li>
                )}
                <li><Link href={`${ROUTES.USER_SEARCH}?q=${encodeURIComponent(q)}`} prefetch={false} className={ROW}>
                    <RowBody icon={UserIcon} title={en ? `Find people named "${q}"` : `「${q}」で人を探す`} />
                </Link></li>
            </ul>
        </div>
    );
}
