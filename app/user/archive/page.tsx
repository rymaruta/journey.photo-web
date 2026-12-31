"use client";

import React, { useState, useCallback, useMemo, useRef } from "react";
import { useStoryArchive } from "../../../lib/hooks/useStoryArchive";
import Link from "next/link";
import { ChevronRightIcon, ClockIcon, PlusIcon } from "@heroicons/react/24/outline";
import BackRow from "../../components/BackRow";
import OwnPageHead, { OWN_HEAD_ACTION } from "../../components/OwnPageHead";
import SignInToSee from "../../components/SignInToSee";
import { BTN_FILL } from "../../components/buttonStyles";
import { PAGE_BOX } from "../../components/spotListShape";
import { openPostEntry } from "../../../lib/utils/postEntry";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { useToast } from "../../../lib/hooks/useToast";
import { toastFailed } from "../../../lib/utils/failedToast";
import { log } from "../../../lib/utils/log";
import { ROUTES } from "../../../lib/routes";
import { groupStories, storyDayLabel, storyDeletePaths, type Story } from "@/lib/stories";
import StoryViewer from "../../components/stories/StoryViewer";
import StoryTile from "../../components/stories/StoryTile";

/**
 * ストーリーのアーカイブ（24時間で消えたあと、本人だけが見る）。
 *
 * 中身は `GET /stories/archive` が返す**ストーリーの行そのもの**——
 * 「24時間後も自分用に残す」を入にして投稿し、期限が切れたもの。新しい
 * 置き場は無く、見せ方も `StoryViewer` をそのまま使う（自分のストーリー
 * として開くので、削除はできる・「残す」は出ない・閲覧者と返信は出ない）。
 *
 * **開くのは「その日のぶん」。** 束をアーカイブ全体にすると、進捗の線が
 * 1枚1本なので数百枚で線が消える（`StoriesBar` の束は1日20本が上限で、
 * 線はそれを前提にしている）。日ごとに束ねれば同じ上限に収まり、
 * 押した1枚から始めてその日の残りを送れる。
 *
 * **入口はマイページの「アーカイブ →」（本人だけ・下書きの隣）**と、
 * ハイライトの作成画面（`/user/highlights` の「アーカイブを見る」）。
 * マイページの輪はハイライト（⑦）で、アーカイブそのものは輪にしない
 * （本人だけのものを、誰でも見る場所に並べない）。
 *
 * 一覧はスマホ3列、PC 8列の縦長（9:16）のタイル（`StoryTile`。ハイライトの作成画面と
 * 同じ絵・板 Mypage_archive）。日付と「写真にしました」は写真の下に置く。
 */

/** その日の鍵（見ている人の時計で。UTC の日付で切ると深夜の投稿が翌日に寄る） */
const dayKey = (iso: string) => {
    const d = new Date(iso);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

export default function StoryArchivePage() {
    // **`useMemberGate` は使わない。** あれは投稿の権限（グループ）の門で、
    // ストーリーはログインだけで投稿できる（`StoriesBar` も `isAuthenticated`
    // だけで出す）。グループの無い人のアーカイブを「権限が無い」で
    // 送り返してはいけない
    const { isAuthenticated, loading, userId } = useAuth();
    const { locale } = useLocale();
    const { showToast } = useToast();
    const isJa = locale === "ja";

    // 一覧の読み方はハイライトの作成画面と同じ（`useStoryArchive`）
    const { items, setItems, loadError, load } = useStoryArchive(isAuthenticated);
    /** 開いている束（その日のぶん）と、その中の1枚 */
    const [open, setOpen] = useState<{ items: Story[]; index: number } | null>(null);
    /**
     * ビューアの中で消した1枚。**閉じてから一覧から外す**——開いている間に
     * 束を差し替えると添字がずれて隣の1枚が映る（`StoriesBar` の `onClose`
     * が同じ理由で「閉じてから取り直す」）
     */
    const removedRef = useRef<Set<string>>(new Set());

    /**
     * 自分の束（古い→新しい）。形の壊れた行を落とすのも、並べるのも、
     * 表示名を選ぶのも `groupStories` に任せる（バーと同じ規則。写さない）
     */
    const group = useMemo(() => (items && userId ? groupStories(items, userId)[0] ?? null : null), [items, userId]);
    /** 日ごとの束（古い日→新しい日・中は古い→新しい） */
    const days = useMemo(() => {
        const map = new Map<string, Story[]>();
        for (const s of group?.items ?? []) {
            const k = dayKey(s.createdAt);
            const list = map.get(k) ?? [];
            list.push(s);
            map.set(k, list);
        }
        return [...map.values()];
    }, [group]);
    /** グリッドは新しい順 */
    const descending = useMemo(() => [...(group?.items ?? [])].reverse(), [group]);

    const openStory = useCallback((s: Story) => {
        const bucket = days.find((b) => b.some((x) => x.id === s.id));
        if (!bucket) return;
        setOpen({ items: bucket, index: bucket.findIndex((x) => x.id === s.id) });
    }, [days]);

    const closeViewer = useCallback(() => {
        setOpen(null);
        if (removedRef.current.size === 0) return;
        const gone = removedRef.current;
        removedRef.current = new Set();
        setItems((prev) => (prev ? prev.filter((s) => !gone.has(s.id)) : prev));
    }, [setItems]);

    // 削除は `StoriesBar` の `handleDeleteStory` と同じ形（404 は成功・
    // サーバーの理由をそのまま出す・技術文字列は出さない）
    const handleDelete = useCallback(async (storyId: string, withPhotoId?: string) => {
        try {
            const { userFetch, isGoneResponse, readApiError } = await import("../../../lib/utils/api");
            // 「写真も一緒に消す」は写真の口 → ストーリーの口の順（2026-11-11・`storyDeletePaths`）
            for (const path of storyDeletePaths(storyId, withPhotoId)) {
                const res = await userFetch(path, { method: "DELETE" });
                if (!res.ok && !await isGoneResponse(res)) {
                    // **棚へ移った行は掃除が来ない**（`deleteStory` の注記）ので、
                    // 実体を消したあと行の削除が転ぶと、押し直しだけが道。理由を
                    // そのまま出して押し直しを促す
                    throw new Error(await readApiError(res, ""));
                }
            }
            removedRef.current.add(storyId);
            showToast(isJa ? "アーカイブから削除しました" : "Removed from archive", "success");
            return true;   // ビューアが閉じる → `closeViewer` が一覧から外す
        } catch (e) {
            log.error("story archive delete error:", e);
            const { userFacingError } = await import("../../../lib/utils/errorText");
            const reason = userFacingError(e, "");
            if (reason) showToast(reason, "error");
            else toastFailed(showToast, { ja: "削除できませんでした", en: "Couldn't delete it" }, locale);
            return false;
        }
    }, [isJa, locale, showToast]);

    // ここは URL で来る画面なので、ログイン前は何の画面かとログインの道を出す
    if (!loading && !isAuthenticated) return <SignInToSee page={{ ja: "アーカイブ", en: "Your archive" }} locale={locale} />;

    const lc = isJa ? "ja" as const : "en" as const;
    // **事前描画で焼かれるのは、認証を確かめる前のこの形**（題と骨組み）
    const waiting = loading || (items === null && !loadError);
    const none = !waiting && !loadError && descending.length === 0;

    return (
        <main className="min-h-screen bg-bg text-white">
            <div className={`${PAGE_BOX} pb-16`}>
                <BackRow href={userId ? ROUTES.USER_PROFILE(userId) : ROUTES.HOME} label={isJa ? "マイページに戻る" : "Back to your page"} />
                <OwnPageHead
                    title={isJa ? "アーカイブ" : "Archive"}
                    count={descending.length > 0 ? (isJa ? `${descending.length}本` : String(descending.length)) : undefined}
                    lead={isJa
                        ? <>「24時間後も自分用に残す」をオンにして投稿したストーリーが、<br className="hidden lg:inline" />24時間を過ぎた後もここに残ります。<br className="lg:hidden" />見られるのはあなただけです。</>
                        : "Stories you posted with “Keep for me after 24 hours” stay here after 24 hours. Only you can see them."}
                    action={!none && (
                        <Link href={ROUTES.HIGHLIGHT_EDITOR()} prefetch={false} className={`${OWN_HEAD_ACTION} ${BTN_FILL}`} style={{ touchAction: "manipulation" }}>
                            <PlusIcon aria-hidden="true" className="h-5 w-5" />
                            {isJa ? "ハイライトを作る" : "New highlight"}
                        </Link>
                    )}
                />

                {waiting ? (
                    <LoadingState kind="stories" locale={lc} className="mt-6 lg:mt-8" />
                ) : loadError ? (
                    <ErrorState
                        locale={lc}
                        title={isJa ? "アーカイブを読み込めませんでした" : "Couldn't load your archive"}
                        safe={isJa ? "ストーリーが消えたわけではありません。" : "Your stories haven't been removed."}
                        onRetry={load}
                    />
                ) : none ? (
                    <EmptyState
                        icon={ClockIcon}
                        title={isJa ? "まだアーカイブがありません" : "Nothing archived yet"}
                        message={isJa ? "ストーリーを投稿するときに「24時間後も自分用に残す」をオンにすると、24時間を過ぎた後もここに残ります。"
                            : "Turn on “Keep for me after 24 hours” when posting a story to keep it here after 24 hours."}
                        action={{ label: isJa ? "ストーリーを投稿する" : "Post a story", onClick: () => openPostEntry("page", null) }}
                    />
                ) : (
                    <section aria-label={isJa ? "残っているストーリー" : "Archived stories"} className="mt-6 lg:mt-8">
                        <p className="m-0 text-xs text-text-3">{isJa ? "押すと大きく開きます。削除するときも、開いた画面から。" : "Press one to open it. You can delete it from there."}</p>
                        <ul className="m-0 mt-3 grid list-none grid-cols-3 gap-x-2 gap-y-4 p-0 lg:grid-cols-8 lg:gap-x-4 lg:gap-y-6">
                            {descending.map((s) => {
                                const label = storyDayLabel(s.createdAt, lc);
                                return (
                                    <StoryTile
                                        key={s.id}
                                        story={s}
                                        label={label}
                                        locale={lc}
                                        ariaLabel={isJa ? `${label}のストーリーを開く` : `Open story from ${label}`}
                                        onClick={() => openStory(s)}
                                        after={typeof s.keptAs === "string" && s.keptAs ? (
                                            // 「写真にしました ›」（2026-11-11 判断）。押すとその写真（下書きは編集の画面）へ。写真の下の行に置く
                                            <Link
                                                href={ROUTES.EDIT(s.keptAs)}
                                                prefetch={false}
                                                className="relative inline-flex min-h-[24px] items-center gap-0.5 whitespace-nowrap rounded-sm text-sm font-semibold text-accent no-underline before:absolute before:inset-x-0 before:-bottom-2.5 before:-top-2.5 before:content-[''] hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                                style={{ touchAction: "manipulation" }}
                                            >
                                                {isJa ? "写真にしました" : "Now a photo"}
                                                <ChevronRightIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0" />
                                            </Link>
                                        ) : undefined}
                                    />
                                );
                            })}
                        </ul>
                    </section>
                )}
            </div>

            {open && group && userId && (
                <StoryViewer
                    groups={[{ userId, displayName: group.displayName, items: open.items }]}
                    initialGroupIndex={0}
                    initialItemIndex={open.index}
                    locale={lc}
                    ownUserId={userId}
                    isAuthenticated
                    onSeen={() => { /* 自分のアーカイブ。既読は要らない */ }}
                    onDelete={handleDelete}
                    onClose={closeViewer}
                />
            )}
        </main>
    );
}
