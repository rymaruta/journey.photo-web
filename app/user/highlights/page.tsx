"use client";

import React, { Suspense, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckIcon, ClockIcon, LockClosedIcon, TrashIcon } from "@heroicons/react/24/outline";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { useToast } from "../../../lib/hooks/useToast";
import { log } from "../../../lib/utils/log";
import { ROUTES } from "../../../lib/routes";
import { useStoryArchive } from "../../../lib/hooks/useStoryArchive";
import { useIsWide } from "../../../lib/hooks/useIsWide";
import { openPostEntry } from "../../../lib/utils/postEntry";
import { toastFailed } from "../../../lib/utils/failedToast";
import { useUnsavedWork } from "../../../lib/utils/unsavedWork";
import { groupStories, storyDayLabel, type Story } from "@/lib/stories";
import { HIGHLIGHT_TITLE_MAX, STORIES_PER_HIGHLIGHT, highlightRejection, type HighlightDetail } from "@/lib/highlights";
import StoryTile from "../../components/stories/StoryTile";
import StoryThumb from "../../components/stories/StoryThumb";
import ConfirmSheet from "../../components/ConfirmSheet";
import EditBar, { SaveButton, SaveProblem, saveProblemOf, signedOutProblem, type SaveProblemText } from "../../components/EditBar";
import SectionHead, { MoreLink } from "../../components/SectionHead";
import SignInToSee from "../../components/SignInToSee";
import { PAGE_BOX } from "../../components/spotListShape";
import LeaveUnsavedSheet from "../../components/LeaveUnsavedSheet";

/**
 * ハイライトを作る・直す（⑦・板 Mypage_highlights）。題、表紙、ストーリーを選ぶ升目。
 *
 * - 「保存する」は、スマホでは上の行、PC では貼り付く左の列。どちらも下まで選んだ後にそのまま押せる
 * - グリッドはアーカイブ（`GET /stories/archive`）そのもの。タイルは
 *   `/user/archive` と同じ `StoryTile`
 * - 🔴 **ハイライトは本人とフォロワーだけが見る**（ストーリーと同じ相手。
 *   2026-09-22・owner の判断）。**公開範囲では断らない**——以前は
 *   「フォロワーのみ」の1枚を押せなくしていたが、見せる相手が同じに
 *   なったので理由が無い。残る理由は「アーカイブの印が無い」だけで、
 *   そういう行は `GET /stories/archive` が返さない＝**画面では普通出ない**。
 *   それでも判定を置くのは、行が別の種類に差し替わった回に押してから
 *   断られるボタンを置かないため（`highlightRejection`）
 * - 表紙は選んだ中から。選んだ順に関わらず、保存は投稿順（古い→新しい）
 *   ——ビューアが送る順で、その日の束と同じ向き
 * - `?id=` があれば既存のものを直す（`GET /highlights/{uid}/{id}` で今の
 *   選択を読む）。消すのもここ（マイページの輪から鉛筆で来る）
 */

/** ハイライトの中身（題、選んだ ID、表紙） */
type Draft = { title: string; ids: readonly string[]; cover: string | null };
const EMPTY_DRAFT: Draft = { title: "", ids: [], cover: null };

/**
 * 保存していない変更があるか。**選んだ順は見ない**（保存は投稿順に並べ直すので、外して選び直しただけなら同じ）。
 * 題の前後の空白も見ない（保存のときに落とす）
 */
function hasEdits(now: Draft, saved: Draft): boolean {
    return now.title.trim() !== saved.title.trim()
        || now.ids.length !== saved.ids.length
        || now.ids.some((id) => !saved.ids.includes(id))
        || now.cover !== saved.cover;
}

const inputCls = "w-full min-h-[48px] rounded-field bg-surface-2 px-[14px] text-[16px] text-white ring-1 ring-inset ring-line-strong placeholder:text-text-3 focus:outline-hidden focus:ring-2 focus:ring-accent";
/** 選んだ印（真鍮の丸に✓）と、まだの印（白い輪） */
const PICKED = "inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-accent text-ink";
const NOT_PICKED = "h-5 w-5 flex-shrink-0 rounded-full ring-[1.5px] ring-inset ring-text-3";

function HighlightEditor({ editingId }: { editingId: string | null }) {
    const { isAuthenticated, loading, userId: signedInId } = useAuth();
    // **ログインが切れても、誰の画面かは覚えておく。** 書きかけがある間は画面を残すので、
    // 空にすると選んだ物の一覧ごと消えて見える
    const [userId, setUserId] = useState(signedInId);
    if (signedInId && signedInId !== userId) setUserId(signedInId);
    const { locale } = useLocale();
    const { showToast } = useToast();
    const router = useRouter();
    const isJa = locale === "ja";

    // 一覧の読み方は `/user/archive` と同じ（`useStoryArchive`）
    const { items: archive, loadError, load: loadArchive } = useStoryArchive(isAuthenticated);
    const [title, setTitle] = useState("");
    const wide = useIsWide();
    /** 保存できなかった理由。「保存する」のすぐ下に、次に押すまで出しておく */
    const [saveProblem, setSaveProblem] = useState<SaveProblemText | null>(null);
    /** 選んだ ID（押した順。保存時に投稿順へ並べ直す） */
    const [selected, setSelected] = useState<string[]>([]);
    const [cover, setCover] = useState<string | null>(null);
    /** 直すとき: 今の中身を読み終えたか（読む前に保存させない） */
    const [existingLoaded, setExistingLoaded] = useState(!editingId);
    /** 直すとき: 今の中身を読めなかった（404 以外）。再試行の口を出す */
    const [existingError, setExistingError] = useState(false);
    const [existingRetry, setExistingRetry] = useState(0);
    const [saving, setSaving] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const deleteRef = useRef<HTMLButtonElement>(null);

    /** 保存してある中身（新しく作るときは空）。いまの選択と比べて、書きかけがあるかを見る */
    const [saved, setSaved] = useState<Draft>(EMPTY_DRAFT);
    // 直すときは、今の中身を読み終えるまで数えない（比べる相手がまだ無い）
    const dirty = existingLoaded && hasEdits({ title, ids: selected, cover }, saved);
    // 下のタブの「投稿」からストーリーを選ぶと画面が移るので、書きかけがあることを知らせる
    useUnsavedWork(dirty ? "edits" : null);
    // 離れようとした行き先（聞いている間だけ入る）
    const [leavingTo, setLeavingTo] = useState<string | null>(null);
    /** 保存していないものがあれば、進む前に一度だけ聞く（プロフィールの編集と同じ形） */
    const guardLeave = (href: string) => (e: React.MouseEvent) => {
        if (!dirty || e.metaKey || e.ctrlKey || e.shiftKey) return;   // 別のタブで開くなら、この画面は残る
        e.preventDefault();
        setLeavingTo(href);
    };

    /**
     * 直すとき: 今の題・中身・表紙。**同じ id で読むのは1回。**
     * 依存（`router`・`showToast`）が作り直されて効果が走り直しても、
     * 選び直した途中の選択を読み直しで上書きしない（テストの `useRouter` は
     * 毎回新しいオブジェクトを返し、実際に上書きが起きた）
     */
    const loadedForRef = useRef<string | null>(null);
    useEffect(() => {
        if (!isAuthenticated || !userId || !editingId) return;
        if (loadedForRef.current === editingId) return;
        let alive = true;
        setExistingError(false);
        void (async () => {
            try {
                const { userFetch } = await import("../../../lib/utils/api");
                const res = await userFetch(`/highlights/${encodeURIComponent(userId)}/${encodeURIComponent(editingId)}`);
                if (!alive) return;
                // **戻すのは「無い」ときだけ。** 500 や通信断まで「見つかりません」に
                // 潰すと、在るものを消えたと思わせる（再試行の口も無くなる）
                if (res.status === 404) {
                    showToast(isJa ? "ハイライトが見つかりません" : "Highlight not found", "error");
                    router.replace(ROUTES.USER_PROFILE(userId));
                    return;
                }
                if (!res.ok) throw new Error(`status ${res.status}`);
                const data = (await res.json()) as HighlightDetail;
                if (!alive) return;
                const ids = (Array.isArray(data.items) ? data.items : []).map((s) => s.id).filter((v): v is string => typeof v === "string");
                loadedForRef.current = editingId;
                const now: Draft = {
                    title: typeof data.title === "string" ? data.title : "",
                    ids,
                    cover: typeof data.coverStoryId === "string" && ids.includes(data.coverStoryId) ? data.coverStoryId : ids[0] ?? null,
                };
                setSaved(now);
                setTitle(now.title);
                setSelected(ids);
                setCover(now.cover);
                setExistingLoaded(true);
            } catch (e) {
                if (!alive) return;
                log.error("highlight load error:", e);
                setExistingError(true);
            }
        })();
        return () => { alive = false; };
    }, [isAuthenticated, userId, editingId, router, showToast, isJa, existingRetry]);

    /** 読める行だけ・新しい順（`groupStories` の規則をそのまま使う） */
    const stories = useMemo(() => {
        const group = archive && userId ? groupStories(archive, userId)[0] : null;
        return [...(group?.items ?? [])].reverse();
    }, [archive, userId]);
    /** 選んだ中で、いまアーカイブに在るもの（投稿順）。数える・表紙・保存はすべてこれが母集団 */
    const chosen = useMemo(() => stories.filter((s) => selected.includes(s.id)).reverse(), [stories, selected]);
    /** 直すとき: 既存の中身のうち、アーカイブから消えていた数（本人に1行で知らせる） */
    const missing = archive && existingLoaded ? selected.length - chosen.length : 0;

    const toggle = useCallback((s: Story) => {
        if (selected.includes(s.id)) {
            const next = selected.filter((v) => v !== s.id);
            setSelected(next);
            if (cover === s.id) setCover(chosen.find((x) => x.id !== s.id)?.id ?? null);
            return;
        }
        if (chosen.length >= STORIES_PER_HIGHLIGHT) {
            showToast(isJa ? `1つのハイライトに入れられるのは${STORIES_PER_HIGHLIGHT}本までです` : `A highlight holds up to ${STORIES_PER_HIGHLIGHT} stories`, "error");
            return;
        }
        setSelected([...selected, s.id]);
        if (!cover || !chosen.some((x) => x.id === cover)) setCover(s.id);
    }, [selected, chosen, cover, showToast, isJa]);

    const save = useCallback(async () => {
        if (!userId || saving) return;
        const name = title.trim();
        const ids = chosen.map((s) => s.id);
        if (!name) { showToast(isJa ? "ハイライトの名前を入れてください" : "Give the highlight a name", "error"); return; }
        if (ids.length === 0) { showToast(isJa ? "ストーリーを1つ以上選んでください" : "Pick at least one story", "error"); return; }
        setSaveProblem(null);
        setSaving(true);
        try {
            const { userFetch, readApiError } = await import("../../../lib/utils/api");
            const body = JSON.stringify({ title: name, storyIds: ids, coverStoryId: cover && ids.includes(cover) ? cover : ids[0] });
            const res = editingId
                ? await userFetch(`/highlights/${encodeURIComponent(editingId)}`, { method: "PUT", body })
                : await userFetch("/highlights", { method: "POST", body });
            if (!res.ok) {
                setSaveProblem(saveProblemOf(await readApiError(res, ""), locale, true));
                setSaving(false);
                return;
            }
            showToast(isJa ? (editingId ? "ハイライトを更新しました" : "ハイライトを作りました") : (editingId ? "Highlight updated" : "Highlight created"), "success");
            router.push(ROUTES.USER_PROFILE(userId));
        } catch (e) {
            log.error("highlight save error:", e);
            const { sessionErrorMessage } = await import("../../../lib/utils/api");
            setSaveProblem(saveProblemOf(sessionErrorMessage(e) ?? "", locale, true));
            setSaving(false);
        }
    }, [userId, saving, title, chosen, cover, editingId, isJa, locale, showToast, router]);

    const remove = useCallback(async () => {
        if (!userId || !editingId || deleting) return;
        setDeleting(true);
        try {
            const { userFetch, isGoneResponse, readApiError } = await import("../../../lib/utils/api");
            const res = await userFetch(`/highlights/${encodeURIComponent(editingId)}`, { method: "DELETE" });
            // 404 は「もう無い」＝目的は達している
            if (!res.ok && !await isGoneResponse(res)) throw new Error(await readApiError(res, ""));
            showToast(isJa ? "ハイライトを削除しました（ストーリーはアーカイブに残ります）" : "Highlight deleted (stories stay in your archive)", "success");
            router.push(ROUTES.USER_PROFILE(userId));
        } catch (e) {
            log.error("highlight delete error:", e);
            const { userFacingError } = await import("../../../lib/utils/errorText");
            const reason = userFacingError(e, "");
            if (reason) showToast(reason, "error");
            else toastFailed(showToast, { ja: "削除できませんでした", en: "Couldn't delete it" }, locale);
            setDeleting(false);
            setConfirmDelete(false);
        }
    }, [userId, editingId, deleting, isJa, locale, showToast, router]);

    // ログインしていないと分かったら案内で止める（書きかけがある間は画面を残す）。
    // **`useMemberGate` は使わない**（`/user/archive` と同じ）。あれは投稿の権限（グループ）の門で、
    // ハイライトはログインだけで作れる
    if (!loading && !isAuthenticated && !dirty) {
        return <SignInToSee page={{ ja: "ハイライト", en: "Highlights" }} locale={locale} />;
    }

    const lc = isJa ? "ja" as const : "en" as const;
    const heading = editingId ? (isJa ? "ハイライトを編集" : "Edit highlight") : (isJa ? "ハイライトを作る" : "New highlight");
    if (!userId || (loading && !dirty)) return <Waiting title={heading} isJa={isJa} />;

    const dayLabel = (s: Story) => storyDayLabel(s.createdAt, lc);
    const backHref = ROUTES.USER_PROFILE(userId);
    const canSave = existingLoaded && title.trim() !== "" && chosen.length > 0;
    const problem = !loading && !isAuthenticated ? signedOutProblem(locale) : saveProblem;
    const problemBox = problem && <SaveProblem {...problem} />;
    const saveButton = (size: "bar" | "page") => (
        <SaveButton locale={locale} onSave={() => void save()} busy={saving} disabled={!canSave} size={size} className={size === "page" ? "w-full" : ""} />
    );
    const deleteRow = editingId && (
        <div className="mt-8 border-t border-line pt-2">
            <button
                ref={deleteRef}
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-md text-base font-semibold text-danger hover:brightness-110 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                style={{ touchAction: "manipulation" }}
            >
                <TrashIcon aria-hidden="true" className="h-5 w-5" />
                {isJa ? "このハイライトを削除する" : "Delete this highlight"}
            </button>
        </div>
    );

    return (
        <main className={`min-h-screen bg-bg text-white ${PAGE_BOX} pb-16`}>
            <EditBar href={backHref} label={isJa ? "マイページに戻る" : "Back to your page"} onClick={guardLeave(backHref)}
                     action={wide ? null : saveButton("bar")} below={wide ? null : problemBox} />

            <div className="lg:grid lg:grid-cols-[352px_minmax(0,1fr)] lg:items-start lg:gap-16">
                <div className="pt-5 lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:pt-0">
                    <Heading title={heading} isJa={isJa} />

                    {existingError && (
                        <ErrorState
                            compact
                            className="mt-4"
                            locale={lc}
                            title={isJa ? "ハイライトの中身を読み込めませんでした" : "Couldn't load this highlight"}
                            onRetry={() => setExistingRetry((n) => n + 1)}
                        />
                    )}

                    <div className="mt-6 lg:mt-8">
                        <label className="mb-1.5 block text-sm font-semibold text-text-2" htmlFor="highlight-title">{isJa ? "名前" : "Name"}</label>
                        <input
                            id="highlight-title"
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value.slice(0, HIGHLIGHT_TITLE_MAX))}
                            maxLength={HIGHLIGHT_TITLE_MAX}
                            placeholder={isJa ? "例: 北海道 2026" : "e.g. Hokkaido 2026"}
                            className={inputCls}
                        />
                        <p className="m-0 mt-1.5 text-right text-xs text-text-3 tabular-nums">{title.length}/{HIGHLIGHT_TITLE_MAX}</p>
                    </div>

                    {chosen.length > 0 && (
                        <div className="mt-4">
                            <p className="m-0 text-sm font-semibold text-text-2">{isJa ? "表紙（選んだ中から）" : "Cover (from your selection)"}</p>
                            <ul className="no-scrollbar -mx-4 m-0 flex list-none items-start gap-3 overflow-x-auto px-4 pb-1 pt-1 lg:mx-0 lg:flex-wrap lg:px-0" aria-label={isJa ? "表紙を選ぶ" : "Choose a cover"}>
                                {chosen.map((s) => {
                                    const isCover = cover === s.id;
                                    return (
                                        <li key={s.id} className="flex-shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => setCover(s.id)}
                                                aria-pressed={isCover}
                                                aria-label={isJa ? `${dayLabel(s)}のストーリーを表紙にする` : `Use story from ${dayLabel(s)} as cover`}
                                                className="flex w-16 flex-col items-center gap-2 pt-1 rounded-md focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white"
                                                style={{ touchAction: "manipulation" }}
                                            >
                                                <span className={`relative block h-14 w-14 overflow-hidden rounded-full bg-surface-4 ring-2 ring-offset-2 ring-offset-bg ${isCover ? "ring-accent" : "ring-white/20"}`}>
                                                    <StoryThumb src={s.src} mediaType={s.mediaType} />
                                                </span>
                                                {isCover && <span className="text-xs font-semibold text-accent">{isJa ? "表紙" : "Cover"}</span>}
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    )}

                    {wide && (
                        <div className="mt-8">
                            {saveButton("page")}
                            {problemBox ? <div className="mt-3">{problemBox}</div> : !editingId && (
                                <p className="m-0 mt-3 text-center text-xs text-text-3">{isJa ? "保存すると、マイページに輪が出ます。" : "Once saved, it appears on your page."}</p>
                            )}
                            {deleteRow}
                        </div>
                    )}
                </div>

                <section aria-labelledby="highlight-pick" className="mt-8 min-w-0 lg:mt-0">
                    <SectionHead
                        id="highlight-pick"
                        eyebrow={isJa ? "アーカイブから" : "From your archive"}
                        title={isJa ? "ストーリーを選ぶ" : "Pick stories"}
                        className="mb-3"
                        action={<MoreLink href={ROUTES.STORY_ARCHIVE} label={isJa ? "アーカイブを見る" : "View archive"} onClick={guardLeave(ROUTES.STORY_ARCHIVE)} />}
                    />
                    {missing > 0 && (
                        <p className="m-0 mb-3 text-sm text-text-2" role="status">
                            {isJa ? `${missing}本はアーカイブから削除されています。保存すると、このハイライトから外れます。` : `${missing} ${missing === 1 ? "story is" : "stories are"} no longer in your archive and will be dropped on save.`}
                        </p>
                    )}
                    {stories.length > 0 && (
                        <p className="m-0 mb-3 text-sm text-text-2 tabular-nums">
                            {isJa ? `${chosen.length}本を選んでいます（${STORIES_PER_HIGHLIGHT}本まで）` : `${chosen.length} selected (up to ${STORIES_PER_HIGHLIGHT})`}
                        </p>
                    )}

                    {archive === null && !loadError ? (
                        <LoadingState kind="stories" locale={lc} />
                    ) : loadError ? (
                        <ErrorState
                            locale={lc}
                            title={isJa ? "アーカイブを読み込めませんでした" : "Couldn't load your archive"}
                            safe={isJa ? "ストーリーが消えたわけではありません。" : "Your stories haven't been removed."}
                            onRetry={loadArchive}
                        />
                    ) : stories.length === 0 ? (
                        <EmptyState
                            icon={ClockIcon}
                            title={isJa ? "まだアーカイブがありません" : "Nothing archived yet"}
                            message={isJa ? "ストーリーを投稿するときに「24時間後も自分用に残す」をオンにすると、24時間を過ぎた後にここから選べます。"
                                : "Turn on “Keep for me after 24 hours” when posting a story; after 24 hours it appears here."}
                            action={{ label: isJa ? "ストーリーを投稿する" : "Post a story", onClick: () => openPostEntry("page", null) }}
                        />
                    ) : (
                        <ul className="m-0 grid list-none grid-cols-3 gap-3 p-0 lg:grid-cols-5 lg:gap-4" data-testid="highlight-stories">
                            {stories.map((s) => {
                                const label = dayLabel(s);
                                const reason = highlightRejection(s, isJa);
                                const isSelected = selected.includes(s.id);
                                return (
                                    <StoryTile
                                        key={s.id}
                                        story={s}
                                        label={label}
                                        locale={lc}
                                        ariaLabel={reason
                                            ? `${label}: ${reason}`
                                            : (isJa ? `${label}のストーリーを${isSelected ? "外す" : "選ぶ"}` : `${isSelected ? "Remove" : "Add"} story from ${label}`)}
                                        onClick={() => toggle(s)}
                                        disabled={reason !== null}
                                        pressed={reason ? undefined : isSelected}
                                        mark={reason
                                            ? <LockClosedIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0" />
                                            : isSelected
                                                ? <span aria-hidden="true" className={PICKED}><CheckIcon className="h-3.5 w-3.5" strokeWidth={2.4} /></span>
                                                : <span aria-hidden="true" className={NOT_PICKED} />}
                                        note={reason
                                            ? <span className="basis-full">{isJa ? "選べません" : "Can't be added"}</span>
                                            : isSelected && cover === s.id && <span className="font-semibold text-accent">{isJa ? "表紙" : "Cover"}</span>}
                                    />
                                );
                            })}
                        </ul>
                    )}

                    {stories.some((s) => highlightRejection(s, isJa)) && (
                        <p className="m-0 mt-4 flex items-start gap-2 text-xs text-text-3">
                            <LockClosedIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0" />
                            <span>{isJa ? "鍵の印のストーリーは「24時間後も自分用に残す」がオフだったので、ハイライトには入れられません。"
                                : "Stories with a lock weren’t saved to your archive, so they can’t go into a highlight."}</span>
                        </p>
                    )}
                    {!wide && deleteRow}
                </section>
            </div>

            <LeaveUnsavedSheet
                open={leavingTo !== null}
                locale={lc}
                kind={leavingTo === backHref ? "back" : "continue"}
                onLeave={() => { if (leavingTo) { setLeavingTo(null); router.push(leavingTo); } }}
                onStay={() => setLeavingTo(null)}
            />
            <ConfirmSheet
                open={confirmDelete}
                title={isJa ? "このハイライトを削除しますか？" : "Delete this highlight?"}
                message={isJa ? "ハイライトだけが消えます。中のストーリーは、アーカイブに残ります。" : "Only the highlight is removed. Its stories stay in your archive."}
                confirmLabel={isJa ? "削除する" : "Delete"}
                cancelLabel={isJa ? "やめる" : "Cancel"}
                onConfirm={() => void remove()}
                onCancel={() => setConfirmDelete(false)}
                busy={deleting}
                openerRef={deleteRef}
            />
        </main>
    );
}

function Heading({ title, isJa }: { title: string; isJa: boolean }) {
    return (
        <>
            <h1 className="m-0 font-serif text-3xl font-bold lg:text-[32px] lg:leading-[38px]">{title}</h1>
            <p className="m-0 mt-2 text-sm text-text-2 lg:text-base">
                {isJa
                    ? "アーカイブのストーリーをまとめて、マイページに輪として置きます。ハイライトはフォロワーだけに表示されます。"
                    : "Bundle archived stories into a ring on your page. Only your followers can see highlights."}
            </p>
        </>
    );
}

/** 認証を確かめる前と、事前描画の形。題と骨組みを先に出す */
function Waiting({ title, isJa }: { title: string; isJa: boolean }) {
    return (
        <main className={`min-h-screen bg-bg text-white ${PAGE_BOX} pb-16`}>
            <div className="pt-[76px] lg:grid lg:grid-cols-[352px_minmax(0,1fr)] lg:items-start lg:gap-16 lg:pt-16">
                <div><Heading title={title} isJa={isJa} /></div>
                <LoadingState kind="stories" locale={isJa ? "ja" : "en"} className="mt-8 lg:mt-0" />
            </div>
        </main>
    );
}

/** `?id=` ごとに作り直す——id が消えた／変わったときに前の題と選択を持ち越さない（A の複製を POST しない） */
function KeyedEditor() {
    const searchParams = useSearchParams();
    const id = searchParams.get("id");
    return <HighlightEditor key={id ?? ""} editingId={id} />;
}

export default function HighlightEditorPage() {
    return (
        // 事前描画で焼かれるのはこの fallback（`?id=` を読む前なので、作る・編集を言い分けない）
        <Suspense fallback={<Waiting title="ハイライト" isJa />}>
            <KeyedEditor />
        </Suspense>
    );
}
