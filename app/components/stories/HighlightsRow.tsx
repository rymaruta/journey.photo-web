"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { PlusIcon, PhotoIcon } from "@heroicons/react/24/outline";
import { userFetch } from "../../../lib/utils/api";
import { useToast } from "../../../lib/hooks/useToast";
import { log } from "../../../lib/utils/log";
import { ROUTES } from "../../../lib/routes";
import { groupStories } from "@/lib/stories";
import type { HighlightSummary, HighlightDetail } from "@/lib/highlights";
import { RING_SEEN } from "./ring";
import StoryThumb from "./StoryThumb";
import { ErrorState } from "../StateViews";

/**
 * マイページのハイライトの輪（⑦）。
 *
 * - 中身は `GET /highlights/{userId}`。表紙の丸と題だけ。
 *   🔴 **本人とフォロワーにしか出ない**——中身はストーリーそのもので、
 *   ストーリーはフォロワーだけが見る（2026-09-22・owner の判断。経緯は
 *   `api-user/src/storyVisibility.ts`）。サーバーは追っていない人に0件を
 *   返すので、**この段はそのまま何も描かない**
 * - 押すと `GET /highlights/{userId}/{id}` で中身を引き、`StoryViewer` で
 *   開く（トップの輪と同じ見せ方。返信の帯・閲覧者・「残す」はサーバーが
 *   返す形（`allowReplies: false`・`archivedAt`・`archive: true`）で消える）
 * - 本人には先頭に「新規」の輪と、各輪の下に字の「編集する」。作る・直すのは
 *   `/user/highlights`
 * - 0件のときは、本人以外には**何も描かない**（訪問者に空の段を見せない）
 *
 * **`StoryViewer` は遅延読み込み。** マイページは誰でも開く静的ページで、
 * ビューアは曲・動画・返信まで引き連れる重い部品。押されるまで読まない
 * （`UserProfileClient` が `StoriesBar` にしているのと同じ）。
 */
const StoryViewer = dynamic(() => import("./StoryViewer"), { ssr: false });

/** 丸の輪（黒 2px の外に灰 2px・板 Mypage_own）。ハイライトは既読・未読を持たないので、色は1つ */
const RING = { boxShadow: `0 0 0 2px var(--color-bg), 0 0 0 4px ${RING_SEEN}` } as const;
const FACE = "relative block h-[60px] w-[60px] overflow-hidden rounded-full transition-transform group-active:scale-95";
const CELL = "group flex w-[76px] flex-col items-center gap-2 rounded-md pt-1 no-underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const NAME = "block max-w-full truncate text-xs text-text-2";

export default function HighlightsRow({ userId, displayName, isOwner, isAuthenticated, ownUserId, locale, heading, className = "" }: {
    userId: string;
    displayName: string;
    isOwner: boolean;
    isAuthenticated: boolean;
    ownUserId?: string | null;
    locale: "ja" | "en";
    /** 上に置く見出し。**中身があるときだけ**出したいので、呼ぶ側では置かずにここへ渡す */
    heading?: React.ReactNode;
    className?: string;
}) {
    const isJa = locale === "ja";
    const { showToast } = useToast();
    const [highlights, setHighlights] = useState<HighlightSummary[] | null>(null);
    // 取得の失敗を「0件」に混ぜない（`StoriesBar` と同じ判断）
    const [loadError, setLoadError] = useState(false);
    /** 中身を引いている輪 */
    const [opening, setOpening] = useState<string | null>(null);
    const [open, setOpen] = useState<HighlightDetail | null>(null);

    const load = useCallback(async () => {
        setLoadError(false);
        try {
            const res = await userFetch(`/highlights/${encodeURIComponent(userId)}`);
            if (!res.ok) {
                log.warn("highlights fetch failed", { status: res.status });
                setLoadError(true);
                return;
            }
            const data = (await res.json()) as { highlights?: unknown };
            const rows = Array.isArray(data.highlights) ? data.highlights : null;
            if (!rows) {
                setLoadError(true);
                return;
            }
            // 読めない行は落として、残りは出す
            setHighlights(rows.filter((h): h is HighlightSummary =>
                !!h && typeof h === "object" && typeof (h as HighlightSummary).id === "string" && (h as HighlightSummary).id !== ""));
        } catch (e) {
            log.warn("highlights load error:", e);
            setLoadError(true);
        }
    }, [userId]);

    // **未ログインでは取りにいかない。** 押しても 401 が返るだけの往復を
    // 増やさないのと、輪そのものを出さないため（下の早期 return）
    useEffect(() => { if (isAuthenticated) void load(); }, [isAuthenticated, load]);

    const openHighlight = useCallback(async (h: HighlightSummary) => {
        if (opening) return;
        setOpening(h.id);
        try {
            const res = await userFetch(`/highlights/${encodeURIComponent(userId)}/${encodeURIComponent(h.id)}`);
            if (!res.ok) {
                // 消えていたら輪も外す（本人が別の端末で消した直後など）
                if (res.status === 404) setHighlights((prev) => prev?.filter((x) => x.id !== h.id) ?? prev);
                throw new Error(`status ${res.status}`);
            }
            const data = (await res.json()) as HighlightDetail;
            // 形の壊れた行を落とすのは `groupStories`（バーと同じ規則）。
            // **並びは保存した順のまま**（`groupStories` は投稿順に並べ替えるので、
            // 落とすためだけに通して、順は元の配列から取り直す）
            const raw = Array.isArray(data.items) ? data.items : [];
            const ok = new Set((groupStories(raw, userId)[0]?.items ?? []).map((s) => s.id));
            const items = raw.filter((s) => !!s && typeof s === "object" && ok.has(s.id));
            if (items.length === 0) {
                showToast(isJa ? "このハイライトのストーリーはもうありません" : "This highlight has no stories left", "error");
                return;
            }
            setOpen({ id: data.id, title: typeof data.title === "string" ? data.title : h.title, items });
        } catch (e) {
            log.warn("highlight open error:", e);
            showToast(isJa ? "ハイライトを開けませんでした" : "Couldn't open the highlight", "error");
        } finally {
            setOpening(null);
        }
    }, [opening, userId, isJa, showToast]);

    const rows = highlights ?? [];
    // **未ログインには何も描かない。** 取りにいっていないので出せる中身が無い
    // （「ログインすると見られます」も置かない——この段は装飾で、
    //   ログインの導線はヘッダーに在る）
    if (!isAuthenticated) return null;
    // 0件は本人以外に何も出さない。失敗は本人以外にも出す（黙って0件に見せない）
    if (!isOwner && !loadError && rows.length === 0) return null;

    return (
        <div className={className} data-testid="highlights-row">
            {heading}
            {loadError && rows.length === 0 && (
                <ErrorState compact className="px-4 lg:px-0" locale={isJa ? "ja" : "en"}
                            title={isJa ? "ハイライトを読み込めませんでした" : "Couldn't load highlights"} onRetry={load} />
            )}
            {(isOwner || rows.length > 0) && (
            // スマホは端から端まで横に送る。PC は左の列の幅で折り返す（板 People_profile_pc）
            <ul className="m-0 flex list-none gap-1 overflow-x-auto no-scrollbar py-0 pl-2.5 pr-4 lg:-ml-0.5 lg:flex-wrap lg:gap-x-[5px] lg:gap-y-3 lg:overflow-visible lg:p-0" aria-label={isJa ? "ハイライト" : "Highlights"}>
                {isOwner && (
                    <li className="flex-shrink-0">
                        <Link href={ROUTES.HIGHLIGHT_EDITOR()} prefetch={false} aria-label={isJa ? "ハイライトを作る" : "New highlight"}
                              className={CELL} style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}>
                            <span className={`${FACE} bg-surface-2 ring-1 ring-inset ring-line-strong`}>
                                <PlusIcon aria-hidden="true" className="absolute inset-0 m-auto h-5 w-5 text-white" />
                            </span>
                            <span className={NAME}>{isJa ? "新規" : "New"}</span>
                        </Link>
                    </li>
                )}
                {rows.map((h) => (
                    <li key={h.id} className="flex w-[76px] flex-shrink-0 flex-col items-center">
                        <button
                            type="button"
                            onClick={() => void openHighlight(h)}
                            disabled={opening !== null}
                            aria-label={isJa ? `ハイライト「${h.title}」を見る` : `View highlight “${h.title}”`}
                            aria-busy={opening === h.id}
                            className={`${CELL} disabled:opacity-60`}
                            style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                        >
                            <span className={`${FACE} bg-surface-2`} style={RING}>
                                {h.cover ? (
                                    <StoryThumb src={h.cover.src} mediaType={h.cover.mediaType === "video" ? "video" : "image"} />
                                ) : (
                                    <PhotoIcon className="absolute inset-0 m-auto h-7 w-7 text-text-3" aria-hidden="true" />
                                )}
                                {opening === h.id && (
                                    <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                                        <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                                    </span>
                                )}
                            </span>
                            <span className={NAME}>{h.title}</span>
                        </button>
                        {isOwner && (
                            <Link href={ROUTES.HIGHLIGHT_EDITOR(h.id)} prefetch={false}
                                  aria-label={isJa ? `ハイライト「${h.title}」を編集する` : `Edit highlight “${h.title}”`}
                                  className="-my-2.5 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm text-xs font-semibold text-accent hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                  style={{ touchAction: "manipulation" }}>
                                {isJa ? "編集する" : "Edit"}
                            </Link>
                        )}
                    </li>
                ))}
            </ul>
            )}

            {open && (
                <StoryViewer
                    groups={[{ userId, displayName, items: open.items }]}
                    initialGroupIndex={0}
                    locale={locale}
                    ownUserId={ownUserId}
                    isAuthenticated={isAuthenticated}
                    onSeen={() => { /* ハイライトに既読は無い */ }}
                    onClose={() => setOpen(null)}
                />
            )}
        </div>
    );
}
