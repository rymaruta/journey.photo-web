"use client";

import { usablePhotoRows } from "../../../lib/utils/apiRows";
import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { CheckIcon, ListBulletIcon, PhotoIcon, PlusIcon, Squares2X2Icon } from "@heroicons/react/24/outline";
import BackRow from "../../components/BackRow";
import OwnPageHead, { OWN_HEAD_ACTION } from "../../components/OwnPageHead";
import ConfirmSheet from "../../components/ConfirmSheet";
import SheetFrame, { SheetTitle } from "../../components/SheetFrame";
import SignInToSee from "../../components/SignInToSee";
import { BTN_FILL, BTN_LINE } from "../../components/buttonStyles";
import { PAGE_BOX } from "../../components/spotListShape";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import type { Photo } from "@/lib/data/photos";
import { getLocalized } from "@/lib/data/photos";
import { log } from "../../../lib/utils/log";
import { isDaily } from "../../../lib/utils/photoKind";
import { ROUTES } from "../../../lib/routes";
import { formatStoredDateTime } from "@/lib/utils/photoDate";
import { useMemberGate } from "../../../lib/hooks/useMemberGate";
import MemberOnlyNotice from "../../components/MemberOnlyNotice";
import { publicImageUrl } from "@/lib/utils/seo";
import { useSignedImageRefetch } from "@/lib/hooks/useSignedImageRefetch";
import { useToast } from "@/lib/hooks/useToast";
import { sourceStoryIdOf } from "@/lib/stories";
import { STATIC_NOTICE_TOAST_MS, staticPageState, withStaticPageNotice, type StaticPageState } from "@/lib/utils/staticPage";
import { useToastClearance } from "@/lib/hooks/useToastClearance";

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const TEXT_BTN = `flex-none inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-2 rounded text-base text-white hover:text-white/80 disabled:opacity-40 ${FOCUS}`;
type Layout = "grid" | "rows";
/** 選んだ見せ方は人ごとに端末に覚える（iOS と同じ。既定は格子） */
const layoutKey = (userId: string) => `drafts.layout:${userId}`;

export default function DraftsPage() {
    const { isAuthenticated, isAdminUser, isGeneralUser, userId } = useAuth();
    const { locale } = useLocale();
    const isJa = locale === "ja";

    const [drafts, setDrafts] = useState<Photo[]>([]);
    const [loadingDrafts, setLoadingDrafts] = useState(true);
    // 取得に失敗したかどうか。失敗を「下書き0件」と同じ見た目にすると、
    // 保存した下書きが消えたように見える（実際はサーバーに残っている）。
    const [loadError, setLoadError] = useState(false);

    const { showToast } = useToast();
    const [layout, setLayout] = useState<Layout>("grid");
    useEffect(() => {
        if (!userId) return;
        try { setLayout(localStorage.getItem(layoutKey(userId)) === "rows" ? "rows" : "grid"); } catch { /* 覚えが読めなければ格子 */ }
    }, [userId]);
    const pickLayout = (next: Layout) => {
        setLayout(next);
        try { if (userId) localStorage.setItem(layoutKey(userId), next); } catch { /* 覚えられなくても切り替わる */ }
    };

    // まとめて選んで消す
    const [selecting, setSelecting] = useState(false);
    const [picked, setPicked] = useState<string[]>([]);
    const [confirming, setConfirming] = useState(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const selectRef = useRef<HTMLButtonElement>(null);
    const cancelRef = useRef<HTMLButtonElement>(null);
    const switchedRef = useRef(false);
    const mainRef = useRef<HTMLElement>(null);
    const deleteBarRef = useToastClearance();
    // 押したボタンは入れ替わって消えるので、同じ所のボタンへフォーカスを移す
    useEffect(() => {
        if (!switchedRef.current) return;
        switchedRef.current = false;
        const to = (selecting ? cancelRef : selectRef).current;
        if (to) { to.focus(); return; }
        // 全部消すと「選ぶ」の行ごと無くなる。頁の題へ移し、頁の先頭まで飛ばさない
        const h1 = mainRef.current?.querySelector<HTMLElement>("h1");
        h1?.setAttribute("tabindex", "-1");
        h1?.focus({ preventScroll: true });
    }, [selecting]);
    const switchSelecting = (on: boolean) => { switchedRef.current = true; setPicked([]); setDeleteError(null); setSelecting(on); };

    /** いま何件目まで終わったか。消している間だけ持つ（`total` が 0 の間は、一覧を確かめている） */
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const deleting = progress !== null;
    const deletingRef = useRef(false);
    const stopRef = useRef(false);
    const startedRef = useRef(0);
    const [stopping, setStopping] = useState(false);
    const stop = () => { stopRef.current = true; setStopping(true); };
    // 頁を離れたら、続きは送らない（進みも「やめる」も見えない所で消し続けない）
    useEffect(() => () => { stopRef.current = true; }, []);
    const stopBtnRef = useRef<HTMLButtonElement>(null);
    /** この画面で消し終えた物。先に頼んだ一覧が後から届いても、戻さない */
    const goneRef = useRef(new Set<string>());

    /**
     * 選んだ下書きを1件ずつ消す。**消す前に一覧を読み直し、いまも下書きの物だけを消す**——
     * 開いている間に別の画面で公開した写真を、いいねとコメントごと消さないため。確かめられなければ1件も消さない。
     */
    const deletePicked = async () => {
        if (deletingRef.current) return;
        deletingRef.current = true;
        stopRef.current = false;
        startedRef.current = performance.now();
        setStopping(false);
        setDeleteError(null);
        setProgress({ done: 0, total: 0 });
        const finish = () => { deletingRef.current = false; setProgress(null); };

        let fresh: Photo[] | null = null;
        let reason: string | null = null;
        let api: typeof import("../../../lib/utils/api") | null = null;
        try {
            api = await import("../../../lib/utils/api");
            const res = await api.userFetch("/user/photos?kind=all");
            if (res.ok) fresh = usablePhotoRows<Photo>(await res.json(), "GET /user/photos");
            else log.error("drafts recheck failed", { status: res.status });
        } catch (e) {
            log.error("drafts recheck error:", e);
            reason = api?.sessionErrorMessage(e) ?? null;
        }
        if (!api || !fresh) {
            finish();
            if (stopRef.current) { setConfirming(false); return; }
            setDeleteError((isJa ? "下書きの一覧を確かめられなかったので、1件も削除していません。\n" : "Couldn't check your drafts, so nothing was deleted.\n")
                + (reason ?? (isJa ? "もう一度お試しください。" : "Try again.")));
            return;
        }
        const now = fresh.filter((p) => p.published === false && !goneRef.current.has(p.id));
        const targets = now.filter((p) => picked.includes(p.id));
        const kept = fresh.filter((p) => p.published !== false && picked.includes(p.id)).length;

        const done: string[] = [];
        let page: StaticPageState = "fresh";
        reason = null;
        setProgress({ done: 0, total: targets.length });
        try {
            for (const [i, p] of targets.entries()) {
                if (stopRef.current) break;
                // ストーリーから作った下書きは、写真だけを消す（編集の画面の「写真だけ」と同じ印）
                const q = sourceStoryIdOf(p) ? "?withStory=0" : "";
                const res = await api.userFetch(`/photos/${encodeURIComponent(p.id)}${q}`, { method: "DELETE" });
                // 404 は、ほかの画面で先に消した物
                if (res.ok || res.status === 404) {
                    done.push(p.id);
                    goneRef.current.add(p.id);
                    const state = res.ok ? staticPageState(await res.json().catch(() => null)) : "fresh";
                    if (state !== "fresh") page = state;
                } else {
                    log.error("draft delete failed", { status: res.status });
                    reason ??= (await api.readApiError(res, "")) || null;
                }
                setProgress({ done: i + 1, total: targets.length });
            }
        } catch (e) {
            // 圏外やログイン切れ。続きを送っても通らないので、ここで止める
            log.error("draft delete error:", e);
            reason ??= api.sessionErrorMessage(e);
        }
        finish();
        setDrafts(now.filter((p) => !done.includes(p.id)));
        const left = targets.filter((p) => !done.includes(p.id)).map((p) => p.id);
        const n = done.length;
        const deleted = isJa ? `${n}件を削除しました` : n === 1 ? "Deleted 1 draft" : `Deleted ${n} drafts`;
        const keptLine = isJa ? `${kept}件は公開済みなので、削除しませんでした` : `Kept ${kept} you've already published`;
        const said = [n > 0 && deleted, kept > 0 && keptLine].filter(Boolean).join(isJa ? "。" : ". ");

        if (left.length === 0 || stopRef.current) {
            const rest = left.length > 0 && (isJa ? `残りの${left.length}件はそのままです` : `The other ${left.length} are still here`);
            const line = [said || (rest && (isJa ? "削除をやめました" : "Stopped")), rest].filter(Boolean).join(isJa ? "。" : ". ")
                || (isJa ? "選んだ下書きは、もうありませんでした" : "Those drafts were already gone");
            // 個別の頁が残る、公開済みを残した、は長いので読み切れるまで出す
            if (page === "fresh" && kept === 0 && !rest) showToast(line, n > 0 ? "success" : "info");
            else showToast(withStaticPageNotice(line, page, isJa), n > 0 ? "success" : "info", STATIC_NOTICE_TOAST_MS);
            setConfirming(false);
            if (left.length === 0) switchSelecting(false);
            else setPicked(left);
            return;
        }
        setPicked(left);
        const failed = isJa
            ? (n > 0 || kept > 0 ? `残りの${left.length}件は削除できませんでした。` : "削除できませんでした。")
            : (n > 0 || kept > 0 ? `Couldn't delete the other ${left.length}.` : "Couldn't delete.");
        const head = said && `${withStaticPageNotice(said, page, isJa).replace(/[。.]$/, "")}${isJa ? "。" : ". "}`;
        setDeleteError(`${head}${failed}${reason ? `\n${reason}` : isJa ? "もう一度お試しください。" : " Try again."}`);
    };

    // 未ログインは送らず、何の画面かを出す（`SignInToSee`）
    const gate = useMemberGate(false, false);

    /** `quiet` は、出ている一覧を残したまま取り直す（失敗しても今の一覧のまま） */
    const load = useCallback(async ({ quiet = false }: { quiet?: boolean } = {}) => {
        if (!quiet) setLoadingDrafts(true);
        // 取れなかったことを画面にも残す。
        // 以前は失敗してもログを出すだけで drafts が [] のままだったので、
        // 「下書きはありません」＋アップロードの誘導が出た。
        // 保存した下書きが消えたように見えるが、実際はサーバーに残っている。
        if (!quiet) setLoadError(false);
        try {
            const { userFetch } = await import("../../../lib/utils/api");
            const res = await userFetch("/user/photos?kind=all");
            if (res.ok) {
                // 読めない行は落とす（1件の巻き添えで下書きが全部消えないように）
                const all = usablePhotoRows<Photo>(await res.json(), "GET /user/photos");
                if (!all) {
                    // **配列でない応答を「0件」に混ぜない。** このファイルの
                    // 上のコメントが「失敗を『下書き0件』と同じ見た目にすると、
                    // 保存した下書きが消えたように見える」と書いているとおり。
                    // 同じ周に `user/edit` で同じ判断をしながら、ここを
                    // 見落としていた
                    log.error("drafts response is not an array");
                    if (!quiet) setLoadError(true);
                    return;
                }
                // 消している最中に届いた古い一覧は使わない（消し終えたときに、読み直した一覧へ替わる）
                if (quiet && deletingRef.current) return;
                const next = all.filter((p) => p.published === false && !goneRef.current.has(p.id));
                setDrafts(next);
                setPicked((ids) => ids.filter((id) => next.some((p) => p.id === id)));
            } else {
                log.error("drafts fetch failed", { status: res.status });
                if (!quiet) setLoadError(true);
            }
        } catch (e) {
            log.error("drafts load error:", e);
            if (!quiet) setLoadError(true);
        } finally {
            if (!quiet) setLoadingDrafts(false);
        }
    }, []);

    useEffect(() => {
        if (isAuthenticated && (isAdminUser || isGeneralUser)) void load();
    }, [isAuthenticated, isAdminUser, isGeneralUser, load]);

    // 公開範囲を絞った下書きの画像は期限つきの URL（`/user/photos` が署名する）。
    // 開いたまま期限が過ぎて割れたら、取り直して新しい URL をもらう（2026-10-18 判断・札 #294）
    const reloadSigned = useCallback(() => { if (!deletingRef.current) void load({ quiet: true }); }, [load]);
    useSignedImageRefetch(reloadSigned, isAuthenticated);

    // 権限が無い人はログイン画面へ送り返さない（/login が押し返して往復する）
    if (gate === "no-group") return <MemberOnlyNotice kind="edit" locale={locale} />;
    if (gate === "anonymous") return <SignInToSee page={{ ja: "下書き", en: "Drafts" }} locale={locale} />;

    const lc = isJa ? "ja" as const : "en" as const;
    // **事前描画で焼かれるのは、認証を確かめる前のこの形**（題と骨組み）。JS が走る前に見えるのもここ
    const waiting = gate === "loading" || loadingDrafts;
    const none = !waiting && !loadError && drafts.length === 0;
    // 0件のあいだは下の「下書きはまだありません」が同じ行き先のボタンを持つので、上には出さない
    const add = !none && !selecting && (
        <Link href={ROUTES.UPLOAD} prefetch={false} className={`${OWN_HEAD_ACTION} ${BTN_FILL}`} style={{ touchAction: "manipulation" }}>
            <PlusIcon aria-hidden="true" className="h-5 w-5" />
            {isJa ? "写真を追加する" : "Add photos"}
        </Link>
    );

    return (
        <main ref={mainRef} className="min-h-screen bg-bg text-white [&_h1]:outline-none">
            <div className={`${PAGE_BOX} pb-16`}>
                <BackRow href={userId ? ROUTES.USER_PROFILE(userId) : ROUTES.HOME} label={isJa ? "マイページに戻る" : "Back to your page"} />
                <OwnPageHead
                    title={isJa ? "下書き" : "Drafts"}
                    count={drafts.length > 0 ? (isJa ? `${drafts.length}枚` : String(drafts.length)) : undefined}
                    lead={isJa
                        ? <>写真を下書きに保存しておくと、あとで題や撮影地を入れて公開できます。<br className="hidden lg:inline" />下書きは、あなただけに見えます。</>
                        : "Keep photos as drafts, then add a title and location and publish them later. Only you can see your drafts."}
                    action={add}
                />

                {waiting ? (
                    <LoadingState kind="drafts" bones={<DraftBones />} locale={lc} className="mt-6 lg:mt-8" />
                ) : loadError ? (
                    <ErrorState
                        locale={lc}
                        title={isJa ? "下書きを読み込めませんでした" : "Couldn't load your drafts"}
                        message={isJa ? "下書きが消えたわけではありません。\n通信を確かめて、もう一度お試しください。" : "Your drafts haven't been removed.\nCheck your connection and try again."}
                        safe={isJa ? "下書きが消えたわけではありません。" : "Your drafts haven't been removed."}
                        onRetry={() => load()}
                    />
                ) : none ? (
                    <EmptyState
                        icon={PhotoIcon}
                        title={isJa ? "下書きはまだありません" : "No drafts yet"}
                        message={isJa ? "投稿の画面で「下書きに保存する」を押すと、\nここに残ります。" : "Photos you save as drafts when posting stay here."}
                        action={{ label: isJa ? "写真を選ぶ" : "Choose photos", href: ROUTES.UPLOAD }}
                    />
                ) : (
                    <section aria-label={isJa ? "下書きの写真" : "Your drafts"} className="mt-6 lg:mt-8">
                        {selecting ? (
                            <div className="flex items-center justify-between gap-2 min-h-[44px]">
                                <button ref={cancelRef} type="button" onClick={() => switchSelecting(false)} className={`${TEXT_BTN} -ml-2`} style={{ touchAction: "manipulation" }}>
                                    {isJa ? "キャンセル" : "Cancel"}
                                </button>
                                <p role="status" className="m-0 min-w-0 truncate text-sm font-semibold tabular-nums">
                                    {picked.length === 0 ? (isJa ? "選んでください" : "Select drafts") : (isJa ? `${picked.length}件を選択` : `${picked.length} selected`)}
                                </p>
                                <button type="button" onClick={() => setPicked(drafts.map((p) => p.id))} disabled={picked.length === drafts.length} className={`${TEXT_BTN} -mr-2`} style={{ touchAction: "manipulation" }}>
                                    {isJa ? "すべて" : "Select all"}
                                </button>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2 min-h-[44px]">
                                <p className="m-0 flex-1 min-w-0 text-xs text-text-3 text-balance">{isJa ? "押すと、続きを書いて公開できます。" : "Open one to finish and publish it."}</p>
                                <button ref={selectRef} type="button" onClick={() => switchSelecting(true)}
                                        className={`flex-none min-h-[44px] min-w-[44px] px-2 rounded text-base font-semibold text-accent hover:text-accent-strong ${FOCUS}`} style={{ touchAction: "manipulation" }}>
                                    {isJa ? "選ぶ" : "Select"}
                                </button>
                                {/* PC はいつも写真と字が並ぶので、切り替えはスマホだけ */}
                                <div className="flex-none flex px-0.5 rounded-lg bg-surface-2 lg:hidden">
                                    {([["grid", Squares2X2Icon, isJa ? "グリッドで表示" : "Show as grid"], ["rows", ListBulletIcon, isJa ? "リストで表示" : "Show as list"]] as const).map(([value, Icon, label]) => (
                                        <button key={value} type="button" aria-label={label} aria-pressed={layout === value} onClick={() => pickLayout(value)}
                                                className={`w-[44px] h-[44px] flex items-center justify-center rounded-lg ${FOCUS}`} style={{ touchAction: "manipulation" }}>
                                            <span aria-hidden="true" className={`w-full h-[40px] rounded-lg flex items-center justify-center ${layout === value ? "bg-white/10 text-white" : "text-text-3"}`}>
                                                <Icon style={{ width: 20, height: 20 }} />
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        <ul data-layout={layout} className={`m-0 mt-3 grid list-none p-0 lg:mx-0 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-10 ${layout === "rows" ? "grid-cols-1 gap-y-1" : "-mx-4 sm:-mx-6 grid-cols-3 gap-1"}`}>
                            {drafts.map((p) => {
                                const title = getLocalized(p.title, locale) || (typeof p.title === "string" ? p.title : "");
                                // 写真ページ（PhotoPageClient の shotAt）と同じ整形。
                                // 以前は生の値（"2024-10-12T08:30:15+09:00" 等）を
                                // そのまま出していた。整形できない値は出さない。
                                // exif 側が整形できない文字列でも、有効な date が
                                // あればそちらを出す（|| で先に選ぶと丸ごと消える）。
                                const dateText = formatStoredDateTime(p.exif?.dateTimeOriginal, lc)
                                    ?? formatStoredDateTime(p.date, lc) ?? "";
                                const rows = layout === "rows";
                                const on = picked.includes(p.id);
                                // 選んだ印は写真の上に重ねず、格子は写真の下、リストは行の右に置く
                                const mark = selecting && (
                                    <span aria-hidden="true" className={`flex-none w-[24px] h-[24px] rounded-full flex items-center justify-center ${on ? "bg-white text-ink" : "ring-[1.5px] ring-inset ring-text-3"} ${rows ? "ml-auto lg:ml-0 lg:mt-2" : "my-2 mx-auto lg:mx-0 lg:mb-0"}`}>
                                        {on && <CheckIcon style={{ width: 14, height: 14 }} strokeWidth={2.4} />}
                                    </span>
                                );
                                const cell = `group w-full text-left text-white no-underline rounded-none lg:rounded-xl focus:outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 lg:focus-visible:outline-offset-4 focus-visible:outline-accent ${rows ? "flex items-center gap-3 min-h-[76px] lg:block" : "block"}`;
                                const inner = (
                                    <>
                                        <span className={`relative block overflow-hidden bg-surface-4 lg:w-auto lg:aspect-square lg:rounded-xl ${rows ? "w-[56px] flex-none aspect-[4/5]" : "aspect-[4/5]"} ${selecting && !on ? "opacity-60" : ""}`} style={{ backgroundColor: p.dominantColor ?? undefined }}>
                                            {(p.thumbSrc || p.src) && (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img
                                                    src={publicImageUrl(p.thumbSrc || p.src)}
                                                    alt=""
                                                    loading="lazy"
                                                    className="absolute inset-0 w-full h-full object-cover"
                                                />
                                            )}
                                        </span>
                                        {/* スマホの格子は写真だけ。字は読み上げに残す（見える字はリストと PC） */}
                                        <span className={rows ? "block min-w-0 flex-1" : "sr-only lg:not-sr-only"}>
                                            {title
                                                ? <span className={`line-clamp-2 font-serif font-semibold lg:mt-2 lg:text-lg ${rows ? "text-base" : "text-lg"}`}>{title}</span>
                                                : <span className="block text-base text-text-3 lg:mt-2.5">{isDaily(p) ? (isJa ? "日常" : "Daily") : (isJa ? "題なし" : "Untitled")}</span>}
                                            {!isDaily(p) && <span className={`block truncate text-sm ${p.location ? "text-text-2" : "text-text-3"}`}>
                                                {p.location || (isJa ? "撮影地なし" : "No location")}
                                            </span>}
                                            {dateText && <span className="mt-0.5 block text-xs text-text-3 tabular-nums">{dateText}</span>}
                                        </span>
                                        {mark}
                                    </>
                                );
                                return (
                                    <li key={p.id} className="min-w-0">
                                        {selecting ? (
                                            <button type="button" aria-pressed={on} onClick={() => setPicked((ids) => ids.includes(p.id) ? ids.filter((id) => id !== p.id) : [...ids, p.id])}
                                                    className={cell} style={{ touchAction: "manipulation" }}>
                                                {inner}
                                            </button>
                                        ) : (
                                            <Link href={ROUTES.EDIT(p.id)} prefetch={false} className={cell} style={{ touchAction: "manipulation" }}>
                                                {inner}
                                            </Link>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                        {selecting && (
                            <div ref={deleteBarRef} data-testid="drafts-delete-bar" className="sticky z-30 mt-4 -mx-4 sm:-mx-6 lg:mx-0 px-4 sm:px-6 lg:px-0 border-t border-line bg-bg flex justify-end"
                                 style={{ bottom: "calc(var(--bottom-bar-h, 0px) + var(--mini-player-h, 0px))" }}>
                                <button type="button" onClick={() => { setDeleteError(null); setConfirming(true); }} disabled={picked.length === 0}
                                        className={`min-h-[52px] px-2 -mr-2 rounded text-base font-semibold text-danger disabled:opacity-35 ${FOCUS}`} style={{ touchAction: "manipulation" }}>
                                    {picked.length === 0 ? (isJa ? "削除" : "Delete") : (isJa ? `${picked.length}件を削除` : `Delete ${picked.length}`)}
                                </button>
                            </div>
                        )}
                    </section>
                )}
            </div>
            <ConfirmSheet
                open={confirming && !deleting}
                title={isJa ? `下書き${picked.length}件を削除しますか？` : picked.length === 1 ? "Delete 1 draft?" : `Delete ${picked.length} drafts?`}
                message={<>
                    {isJa ? "元に戻せません。" : "This can't be undone."}
                    {drafts.some((p) => picked.includes(p.id) && sourceStoryIdOf(p)) && (isJa ? "元のストーリーは残ります。" : " The original stories stay.")}
                </>}
                confirmLabel={isJa ? `${picked.length}件を削除する` : `Delete ${picked.length}`}
                cancelLabel={isJa ? "やめる" : "Cancel"}
                onConfirm={() => void deletePicked()}
                onCancel={() => { setConfirming(false); setDeleteError(null); }}
                error={deleteError}
            />
            {/* 消している間は、進みと「やめる」だけの窓に替える。いま送っている1件が終わったところで止まる */}
            {confirming && progress && (
                <SheetFrame label={isJa ? "下書きを削除しています" : "Deleting drafts"} onClose={stop} initialFocusRef={stopBtnRef}>
                    <SheetTitle>{isJa ? "下書きを削除しています" : "Deleting drafts"}</SheetTitle>
                    <p role="status" className="m-0 mt-2 text-sm text-text-2 tabular-nums">
                        {progress.total === 0
                            ? (isJa ? "いまの下書きを確かめています" : "Checking your drafts")
                            : (isJa ? `${progress.total}件中${progress.done}件` : `${progress.done} of ${progress.total}`)}
                    </p>
                    {/* 「削除する」の2度押しの2回目は、同じ場所に出たこのボタンに当たる。それは「やめる」に数えない */}
                    <button ref={stopBtnRef} type="button" onClick={(e) => { if (e.detail === 0 || performance.now() - startedRef.current > 500) stop(); }} aria-disabled={stopping || undefined} style={{ touchAction: "manipulation" }}
                            className={`${BTN_LINE} mt-6 w-full transition hover:bg-white/5 aria-disabled:opacity-50 ${FOCUS}`}>
                        {stopping ? (isJa ? "いまの1件が終わったら止まります" : "Stopping after this one") : (isJa ? "やめる" : "Stop")}
                    </button>
                </SheetFrame>
            )}
        </main>
    );
}

/** 読み込み中の骨組み（スマホは3列の 4:5、PC は4列の正方形と2行） */
function DraftBones() {
    return (
        <div className="-mx-4 sm:-mx-6 lg:mx-0 pt-14 grid grid-cols-3 gap-1 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-10">
            {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className={i > 3 ? "lg:hidden" : ""}>
                    <div className="aspect-[4/5] bg-surface-2 lg:aspect-square lg:rounded-xl" />
                    <div className="hidden lg:block mt-2.5 h-4 w-[70%] rounded bg-surface-2" />
                </div>
            ))}
        </div>
    );
}
