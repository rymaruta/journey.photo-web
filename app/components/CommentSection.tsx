"use client";
import { CHIP_HIT, CHIP_OFF, CHIP_SIZE, HIT_44 } from "./chipStyles";

// 写真ページのコメント欄。公開閲覧、認証ユーザーが投稿でき、
// 投稿者本人または写真オーナーが削除できる。

import { FIELD } from "./fieldStyles";
import React, { Fragment, useCallback, useState, useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowPathIcon, TrashIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { PaperAirplaneIcon } from "@heroicons/react/24/solid";
import { useComments, type CommentItem } from "../../lib/hooks/useComments";
import { threadComments } from "../../lib/utils/commentThreads";
import { splitMentions } from "../../lib/utils/commentMentions";
import { relativeTime } from "../../lib/utils/relativeTime";
import { useAuth } from "../auth/context";
import { useToast } from "../../lib/hooks/useToast";
import { useGuestPrompt } from "../../lib/hooks/useGuestPrompt";
import { ROUTES } from "../../lib/routes";
import UserAvatar from "./UserAvatar";
import ConfirmSheet from "./ConfirmSheet";
import SendError from "./SendError";
import { offlineMessage } from "../../lib/utils/networkCopy";
import { EmptyState, ErrorState, LoadingState } from "./StateViews";
import { loginWithNext, signupWithNext } from "../../lib/routes";
import { commentSuggestions, showsCommentSuggestions } from "../../lib/utils/commentSuggestions";
import { INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "./buttonStyles";

type Props = {
    photoId: string;
    photoOwnerId?: string;
    locale: "ja" | "en";
    initialCount?: number;
};

/** ログインしていない人の案内の「新規登録」「ログイン」（当たり 44） */
const GUEST_LINK = "flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center whitespace-nowrap rounded-sm font-semibold text-accent no-underline hover:text-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

/** 「返信」の読み上げ（誰に返すか） */
function replyLabel(c: CommentItem, locale: "ja" | "en"): string {
    const who = c.name;
    return locale === "en" ? `Reply to ${who}` : `${who}さんに返信する`;
}

/**
 * 見出しは持たない（写真の頁の「コメント N件」が持つ）。
 * @param onCountChange 件数が変わったら親へ（見出しと操作の段の数字を更新する）
 */
export default function CommentSection({ photoId, photoOwnerId, locale, initialCount = 0, onCountChange }: Props & { onCountChange?: (n: number) => void }) {
    // ログイン後にこの写真へ戻す（サイト内パスだけを通す safeNextPath 経由）。
    // 戻り先が無いと、コメントしようとしていた写真を見失う。
    const here = typeof window === "undefined" ? null : window.location.pathname + window.location.search;
    const loginHref = loginWithNext(here, "comment");   // 2026-11-09: via=comment（ログイン画面が理由を言う）
    // authLoading = ログイン状態がまだ分からない期間。ここを見ないと、
    // ログイン済みの人にも一瞬「ログインするとコメントできます」が出て、
    // その間にリンクを押すとログインページ経由で別の場所へ飛ばされる。
    const { isAuthenticated, userId, loading: authLoading } = useAuth();
    const { showToast } = useToast();
    const promptLogin = useGuestPrompt(locale);
    const { items, count, loading, loadError, reload, pending, add, remove } = useComments(photoId, isAuthenticated, initialCount, authLoading);
    const [text, setText] = useState("");
    /**
     * **返信している相手のコメント**（2026-11-11・journey.photo-ios#541 の ②）。コメントの下の「返信」で入り、
     * 欄の上に「〇〇さんに返信中」と ×。送れたら外す。相手への知らせはサーバーが決める
     * （自分自身・ブロックのある相手には送らない・`comments.ts`）
     */
    const [pickedReply, setReplyingTo] = useState<CommentItem | null>(null);
    // 相手のコメントが一覧から消えたら（削除・読み直し）、返信中として扱わない（無い相手に「返信中」を出さない）
    const replyingTo = pickedReply && items.some((c) => c.id === pickedReply.id) ? pickedReply : null;
    const inputRef = useRef<HTMLTextAreaElement | null>(null);
    useEffect(() => { onCountChange?.(count); }, [count, onCountChange]);

    // **送ったコメントを見せる**（2026-10-21 判断）。並びは iOS と同じ新しい順（先頭）のまま——
    // 入力欄は下に貼ってあるので、送った1件が画面の外（上）に出ることがある。送れたら先頭の1件を
    // 画面内へ送り（`block: "nearest"`＝見えていれば動かさない。動きを減らす設定なら滑らせない）、
    // 読み上げには「送りました」を1回だけ出す
    const listRef = useRef<HTMLUListElement | null>(null);
    const [postedTick, setPostedTick] = useState(0);
    // 読み上げの文は送れた回数から決める。続けて送ったときに同じ文だと読み上げが黙るので、
    // 回ごとに末尾の見えない空白を付け外しする
    const announce = postedTick === 0 ? ""
        : `${locale === "en" ? "Comment posted" : "コメントを送りました"}${postedTick % 2 === 0 ? "\u00A0" : ""}`;
    useEffect(() => {
        if (postedTick === 0) return;
        const first = listRef.current?.firstElementChild as HTMLElement | null | undefined;
        let reduced = false;
        try { reduced = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches; } catch { /* 動かす */ }
        first?.scrollIntoView?.({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
    }, [postedTick]);

    // **返信の知らせから来たら、そのコメントの位置へ**（`#comment-<id>`・2026-11-11 #541）。
    // 一覧を読み終えてから1回だけ送り、2秒だけ地を明るくして「これ」と分かるようにする。
    // 消えたコメントなら何もしない（写真の先頭のまま）
    const [jumpedTo, setJumpedTo] = useState<string | null>(null);
    const jumpedRef = useRef(false);
    useEffect(() => {
        if (jumpedRef.current || loading || items.length === 0 || typeof window === "undefined") return;
        const hash = window.location.hash;
        if (!hash.startsWith("#comment-")) return;
        jumpedRef.current = true;
        let id = "";
        try { id = decodeURIComponent(hash.slice("#comment-".length)); } catch { return; }
        if (!items.some((c) => c.id === id)) return;
        const el = document.getElementById(`comment-${id}`);
        let reduced = false;
        try { reduced = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches; } catch { /* 動かす */ }
        el?.scrollIntoView?.({ block: "center", behavior: reduced ? "auto" : "smooth" });
        // 外（URL の `#`）を読み終えた一覧と突き合わせた結果を1回だけ映す（描画中には決められない）
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setJumpedTo(id);
        const timer = setTimeout(() => setJumpedTo(null), 2000);
        return () => clearTimeout(timer);
    }, [loading, items]);

    // **消す前に一度聞く**（アプリの写真の詳細と同じ文・2026-12-21）。ゴミ箱は小さく、返信や名前のすぐ近くにある
    const [pendingDelete, setPendingDelete] = useState<CommentItem | null>(null);
    const cancelDelete = useCallback(() => setPendingDelete(null), []);
    const confirmDelete = async () => {
        const target = pendingDelete;
        if (!target) return;
        setPendingDelete(null);
        const ok = await remove(target.id);
        // 失敗すると楽観削除がロールバックし、コメントが一瞬消えて黙って戻る。
        // 投稿は理由を出すのに削除だけ無言だった（SW-b3）
        if (!ok) showToast(locale === "en"
            ? "Couldn't delete the comment"
            : "コメントを削除できませんでした", "error", undefined, undefined, undefined,
            locale === "en" ? "Please try again." : "もう一度お試しください。");
    };

    // `reason`: サーバーが断った理由（同じ物を送り直しても通らないので、ボタンは「送信する」のまま）
    const [sendError, setSendError] = useState<{ text: string; reason: boolean } | null>(null);
    const submit = async () => {
        // 送っている間の Ctrl/Cmd+Enter で「できませんでした」を出さない（1回目は届いている）
        if (pending) return;
        setSendError(null);
        const r = await add(text, replyingTo?.id);
        if (r.status === "ok") {
            setText("");
            setReplyingTo(null);
            setPostedTick((n) => n + 1);
        }
        else if (r.status === "auth-required") promptLogin("comment");   // 2026-11-09: 「ログイン」のリンク付き
        // 断られた理由はサーバーが日本語で返している
        // （「同じ写真へのコメントは10件までです」など）。
        // 一律「投稿に失敗しました」だと障害だと思って送り直され、
        // そのたびに写真と200件のコメント文書を読み直すことになる。
        //
        // 理由は `add` の**戻り値**から取る。フックの state から読むと、
        // この関数が作られた描画時点の値——つまり1回前の理由——になり、
        // 初回は必ず既定文、2回目に1回目の文言、とずれる。
        else if (r.status === "error") {
            // 押した所のすぐ上に出し、書いた文は消さない（消えていくトーストだと、直して送り直す間に読めなくなる）
            setSendError({
                reason: !!r.message,
                text: r.message ?? offlineMessage("written", locale === "en")
                    ?? (locale === "en" ? "Couldn't post. What you wrote is still here." : "コメントできませんでした。書いた文は残っています。"),
            });
        }
    };

    const suggests = showsCommentSuggestions({ text, isMine: !!photoOwnerId && photoOwnerId === userId, replying: !!replyingTo });

    return (
        <div>
            {/* 一覧 */}
            {/* 読み込み中・失敗・0件は共通の形（`StateViews`・iOS の `ErrorBanner` と同じ並び） */}
            {loading ? (
                <LoadingState kind="people" locale={locale} testId="comments-loading" />
            ) : loadError ? (
                // 取得の失敗を「0件」と混ぜない。付いているコメントが
                // 消えたように見える（admin 一覧・下書き一覧と同じ扱い）
                <ErrorState
                    compact
                    title={locale === "en" ? "Couldn't load comments" : "コメントを読み込めませんでした"}
                    safe={locale === "en" ? "You can still view the photo." : "写真はそのまま見られます。"}
                    onRetry={reload}
                    locale={locale}
                    testId="comments-error"
                />
            ) : items.length === 0 ? (
                <EmptyState
                    compact
                    message={locale === "en" ? "No comments yet" : "まだコメントはありません"}
                    testId="comments-empty"
                />
            ) : (
                <ul ref={listRef} className="m-0 p-0 flex flex-col" style={{ listStyle: "none" }}>
                    {threadComments(items).map(({ comment: c, isReply }) => {
                        const canDelete = isAuthenticated && (c.uid === userId || (photoOwnerId && photoOwnerId === userId));
                        // 返信は1段下げ、顔を小さく（iOS と同じ・2026-11-11）
                        return (
                            <li key={c.id} id={`comment-${c.id}`}
                                // 線は親のコメントの上だけ（返信は相手と1つの会話に見せる）。先頭は見出しの線があるので引かない
                                className={`flex items-start gap-3 transition-colors duration-500 ${isReply ? "py-2 pl-11" : "border-t border-line py-3 first:border-t-0"}${jumpedTo === c.id ? " bg-white/[0.08]" : ""}`}
                                data-reply={isReply ? "true" : undefined} data-jumped={jumpedTo === c.id ? "true" : undefined}>
                                {/* 退会した人のプロフィールはもう無い（墓石になり、
                                    公開APIは空を返す）。リンクを出すと「開いても
                                    何も無いページ」へ誘うので、名前とアイコンだけ出す。 */}
                                {c.deleted ? (
                                    <span className="flex-shrink-0">
                                        <UserAvatar userId="" className={isReply ? "w-6 h-6" : "w-8 h-8"} iconClassName="w-4 h-4" />
                                    </span>
                                ) : (
                                    <Link href={ROUTES.USER_PROFILE(c.uid)} prefetch={false} className={`flex-shrink-0 ${HIT_44}`}>
                                        <UserAvatar userId={c.uid} name={c.name} className={isReply ? "w-6 h-6" : "w-8 h-8"} iconClassName="w-4 h-4" />
                                    </Link>
                                )}
                                <div className="min-w-0 flex-1">
                                    <div className={`flex items-center gap-2 ${isReply ? "min-h-6" : "min-h-8"}`}>
                                        {c.deleted ? (
                                            <span className="text-sm font-semibold text-text-3 truncate">
                                                {c.name}
                                            </span>
                                        ) : (
                                            // 当たりは上下を 13、左右を 9 ずつ広げる（2文字の名前で 44）（`truncate` は擬似要素を切るので余白で広げる・2026-11-15）
                                            <Link href={ROUTES.USER_PROFILE(c.uid)} prefetch={false} className="text-sm font-semibold text-white hover:underline truncate px-[9px] -mx-[9px] py-[13px] -my-[13px]">
                                                {c.name}
                                            </Link>
                                        )}
                                        <span className="text-xs text-text-3 flex-shrink-0">{relativeTime(c.t, locale)}</span>
                                        {canDelete && (
                                            <button
                                                type="button"
                                                onClick={() => setPendingDelete(c)}
                                                aria-label={locale === "en" ? "Delete this comment" : "このコメントを削除する"}
                                                className={`ml-auto flex-shrink-0 p-0.5 text-text-3 hover:text-danger transition ${HIT_44}`}
                                                style={{ touchAction: "manipulation" }}
                                            >
                                                <TrashIcon className="w-4 h-4" aria-hidden="true" />
                                            </button>
                                        )}
                                    </div>
                                    <p className="m-0 text-base text-text-2 whitespace-pre-wrap break-words">
                                        {/* 返信の相手の名前（黒地の上の合図なので真鍮）。退会した相手はリンクにしない */}
                                        {c.replyTo && (c.replyTo.deleted ? (
                                            <span className="text-white/50 mr-1">@{c.replyTo.name}</span>
                                        ) : (
                                            <Link href={ROUTES.USER_PROFILE(c.replyTo.uid)} prefetch={false} className="text-accent underline underline-offset-2 mr-1">
                                                @{c.replyTo.name}
                                            </Link>
                                        ))}
                                        {/* 呼んだ人（@名前・#901）は返信の相手と同じ真鍮のリンク。呼んでいない @ はふつうの文 */}
                                        {splitMentions(c.text, c.mentions).map((seg, i) => (seg.uid ? (
                                            <Link key={i} href={ROUTES.USER_PROFILE(seg.uid)} prefetch={false} className="text-accent">
                                                {seg.text}
                                            </Link>
                                        ) : (
                                            <Fragment key={i}>{seg.text}</Fragment>
                                        )))}
                                    </p>
                                    {/* 「返信」（12・灰・当たり 44）。ログインしていて、退会していない人のコメントだけ */}
                                    {isAuthenticated && !c.deleted && (
                                        <button
                                            type="button"
                                            onClick={() => { setReplyingTo(c); inputRef.current?.focus(); }}
                                            aria-label={replyLabel(c, locale)}
                                            className="-mt-2 -mb-3.5 inline-flex items-center text-xs font-semibold text-text-2 hover:text-white rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                            style={{ minHeight: "44px", minWidth: "44px", touchAction: "manipulation" }}
                                        >
                                            {locale === "en" ? "Reply" : "返信"}
                                        </button>
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}

            {/* 入力欄。**画面の下に貼る**（iOS の写真の詳細と同じ・2026-10-21）。一覧の後ろに置き、
                コメントの段が画面に入っている間は下の案内（`BottomNav`・`--bottom-bar-h`）の**すぐ上**に
                留まる——下の案内と重ならない。段を過ぎれば一緒に流れる（`sticky`）。
                **ログインしていない人にも同じ場所に、案内の1行と「新規登録」「ログイン」**。
                **再生バー（`MiniPlayer`）が出ている間はそのぶん上がる**（`--mini-player-h`・2026-10-21 判断）。
                同じ所に重なり、入力欄が再生バーの裏に入っていた */}
            <div
                data-testid="comment-composer"
                className="sticky z-30 mt-3 -mb-2 -mx-4 px-4 lg:mx-0 lg:px-0 py-2 bg-bg/95 backdrop-blur"
                style={{ bottom: "calc(var(--bottom-bar-h, calc(max(22px, env(safe-area-inset-bottom, 0px)) + 62px)) + var(--mini-player-h, 0px))" }}
            >
            {isAuthenticated && replyingTo && (
                <div className="mb-2 flex min-h-[44px] items-center justify-between rounded-field bg-surface-2 pl-[14px] pr-1 text-sm text-text-2" data-testid="comment-replying">
                    <span className="truncate">
                        {locale === "en"
                            ? <>Replying to <span className="font-semibold text-white">{replyingTo.name}</span></>
                            : <><span className="font-semibold text-white">{replyingTo.name}</span>さんに返信中</>}
                    </span>
                    <button
                        type="button"
                        onClick={() => setReplyingTo(null)}
                        aria-label={locale === "en" ? "Cancel reply" : "返信をやめる"}
                        className="flex items-center justify-center flex-shrink-0 text-white hover:text-white/80 rounded-full focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                        style={{ minHeight: "44px", minWidth: "44px", touchAction: "manipulation" }}
                    >
                        <XMarkIcon className="w-4 h-4" aria-hidden="true" />
                    </button>
                </div>
            )}
            {isAuthenticated && sendError && <SendError message={sendError.text} testId="comment-send-error" className="mb-2" />}
            {isAuthenticated ? (
                <>
                {suggests && (
                    // 押すと欄に入るだけで、送らない。上下の余白 4 は当たり 44 のぶん
                    <div role="group" aria-label={locale === "en" ? "Quick comments. Tap one to put it in the comment field" : "ひとことの候補。押すとコメントの欄に入ります"}
                         className="-mx-4 mb-1 flex gap-1.5 overflow-x-auto no-scrollbar px-4 py-1 lg:mx-0 lg:flex-wrap lg:gap-y-2.5 lg:px-0" data-testid="comment-suggestions">
                        {commentSuggestions(locale).map((phrase) => (
                            <button key={phrase} type="button" onClick={() => { setText(phrase); inputRef.current?.focus(); }}
                                    className={`${CHIP_HIT} flex-shrink-0 whitespace-nowrap rounded-full transition-colors ${CHIP_OFF}`}
                                    style={{ ...CHIP_SIZE, touchAction: "manipulation" }}>
                                {phrase}
                            </button>
                        ))}
                    </div>
                )}
                <div className="flex items-end gap-2">
                    {/* **Ctrl/Cmd+Enter に IME のガードは付けない。**
                        変換確定に使われるのは Enter 単体で、修飾キー付きは
                        IME が消費しない。それでも `isComposing` は
                        「そのとき変換が生きているか」だけを見るので、
                        変換の要らない語（「ありがとう」）を打ち終えた直後は
                        true のまま——ガードを付けると**送信が黙って死ぬ**。
                        `onChange` は変換中も発火するので `text` は画面と
                        一致しており、押した時点で見えている文字を送るのが正しい。
                        （一度ガードを付けて、レビューで実測されて外した） */}
                    <textarea
                        ref={inputRef}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit(); } }}
                        placeholder={locale === "en" ? "Write a comment" : "コメントを書く"}
                        rows={1}
                        maxLength={500}
                        aria-label={locale === "en" ? "Comment" : "コメント"}
                        aria-invalid={sendError ? true : undefined}
                        // `disabled` にしない。送っている間にフォーカスが外れ、スマホのキーボードが閉じる
                        readOnly={pending}
                        // 1行のときは丸い端（高さ 44 の半分）。行が増えても同じ角のまま（全部丸めると字が角で切れる）
                        className={`block flex-1 min-w-0 px-4 py-[11px] resize-none field-sizing-content read-only:opacity-60 ${FIELD} !rounded-[22px] ${sendError ? "!ring-danger" : ""}`}
                        style={{ fontSize: "16px", minHeight: "44px", maxHeight: "134px", lineHeight: "22px" }}
                    />
                    {/* 白い丸に墨の紙飛行機（写真のある画面なので真鍮の塗りにしない）。送れない間は薄く、送っている間は回る印 */}
                    <button
                        type="button"
                        onClick={() => void submit()}
                        disabled={pending || !text.trim()}
                        aria-busy={pending || undefined}
                        aria-label={locale === "en" ? "Post" : "送信する"}
                        className={`inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-primary text-ink transition hover:brightness-110 disabled:cursor-not-allowed focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${!pending && !text.trim() ? "opacity-40" : ""}`}
                        style={{ touchAction: "manipulation" }}
                    >
                        {pending
                            ? <ArrowPathIcon aria-hidden="true" className="h-5 w-5 motion-safe:animate-spin" />
                            : <PaperAirplaneIcon aria-hidden="true" className="h-5 w-5" />}
                    </button>
                </div>
                {/* 送れなかったときのやり直し。サーバーが断った文は、送り直しても通らないので出さない */}
                {sendError && !sendError.reason && !!text.trim() && (
                    // 押すとこのボタンは消えるので、フォーカスは欄へ移す
                    <button type="button" onClick={() => { inputRef.current?.focus(); void submit(); }} disabled={pending}
                            className={`mt-2 ${INLINE_BTN} ${INLINE_LINE}`} style={{ ...INLINE_BTN_STYLE, touchAction: "manipulation" }}>
                        {locale === "en" ? "Send again" : "もう一度送る"}
                    </button>
                )}
                </>
            ) : authLoading ? (
                // 判定中は入力欄の高さだけ確保する。ここで「ログインしてください」を
                // 出すと、ログイン済みの人にも一瞬表示されて誤操作を誘う。
                <div className="h-[44px]" aria-hidden={true} />
            ) : (
                // 戻り先を添える。無いとログイン後に自分のプロフィールへ
                // 飛ばされ、コメントしようとしていた写真を見失う。
                // 黒い地の上のリンクなので真鍮の字。塗りのボタンにはしない
                <div className="flex min-h-[44px] items-center gap-3 text-sm" data-testid="comment-guest">
                    <p className="m-0 min-w-0 flex-1 text-text-2">{locale === "en" ? "Log in to comment" : "ログインするとコメントできます"}</p>
                    <Link href={signupWithNext(here, "comment")} prefetch={false} data-testid="comment-signup" className={GUEST_LINK}>
                        {locale === "en" ? "Sign up" : "新規登録"}
                    </Link>
                    <Link href={loginHref} prefetch={false} data-testid="comment-login" className={GUEST_LINK}>
                        {locale === "en" ? "Log in" : "ログイン"}
                    </Link>
                </div>
            )}
            </div>
            {/* 送れたことの読み上げ（1回だけ）。見た目は送った1件が先頭に出ることで伝える */}
            <p className="sr-only" role="status" aria-live="polite" data-testid="comment-posted-status">{announce}</p>
            <ConfirmSheet
                open={pendingDelete !== null}
                title={locale === "en" ? "Delete this comment?" : "このコメントを削除しますか"}
                message={pendingDelete && (locale === "en"
                    ? `Deletes the comment by ${pendingDelete.name}. This cannot be undone.`
                    : `${pendingDelete.name}さんのコメントを削除します。元に戻せません。`)}
                confirmLabel={locale === "en" ? "Delete" : "削除する"}
                cancelLabel={locale === "en" ? "Cancel" : "やめる"}
                onConfirm={() => void confirmDelete()}
                onCancel={cancelDelete}
            />
        </div>
    );
}
