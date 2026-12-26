"use client";

import React, { useState } from "react";
import { ArrowPathIcon, CheckIcon } from "@heroicons/react/24/outline";
import SheetFrame, { SheetTitle } from "./SheetFrame";
import { BTN_FILL, BTN_LINE } from "./buttonStyles";
import { FIELD } from "./fieldStyles";
import { userFetch, readApiError } from "../../lib/utils/api";
import { useToast } from "../../lib/hooks/useToast";
import { sessionErrorMessage } from "../../lib/utils/api";
import { log } from "../../lib/utils/log";
import { noteFollowSevered } from "../../lib/hooks/useFollow";

/**
 * **不適切な投稿の通報。**
 *
 * `api-user/src/block.ts` が「通報（誰かが読んで裁く仕組みが要る。
 * 利用者1人の今は空回りする）」として見送っていたもの。前提が変わった
 * ——他人の投稿が並ぶ画面ができ、確認済みの利用者も増えた。
 *
 * **自動で何かを消す仕組みは作らない。** 受け付けて運営が読む、まで。
 * 誤報や嫌がらせで正当な投稿が消える方が、対応が数日遅れるより悪い。
 *
 * 理由の一覧は**サーバーと同じもの**（`api-user/src/report.ts` の
 * `REPORT_REASONS`）。片方だけ増やすと、選べるのに 400 で断られる
 * ——`reportReasons.test.ts` が突き合わせる。
 */
export const REPORT_REASON_LABELS: ReadonlyArray<{ value: string; ja: string; en: string }> = [
    { value: "copyright", ja: "自分の写真を無断で使われている", en: "My photo is used without permission" },
    { value: "privacy", ja: "写っている人や場所の権利を害している", en: "Violates someone's privacy" },
    { value: "sexual", ja: "わいせつな内容", en: "Sexual content" },
    { value: "violence", ja: "暴力的、残虐な内容", en: "Violent content" },
    { value: "harassment", ja: "特定の人への攻撃、いやがらせ", en: "Harassment" },
    { value: "spam", ja: "広告、勧誘、スパム", en: "Spam" },
    { value: "minor", ja: "未成年へのいやな接触、誘い出し", en: "Inappropriate contact with a minor" },
    { value: "other", ja: "その他", en: "Other" },
];

/** 補足の上限。**サーバーの `REPORT_NOTE_MAX` と揃える** */
export const NOTE_MAX = 500;

type Props = {
    photoId: string;
    /**
     * **ブロックできる相手**（投稿者）。自分の投稿・持ち主の分からない投稿では
     * 渡さない——渡したときだけ「この人をブロックする」を出す（iOS の通報画面と同じ）
     */
    blockTargetId?: string;
    /**
     * ブロックが効いたときに呼ぶ。**呼ぶ側の後片付け**のため——ストーリーは
     * 相手の束を閉じてバーを取り直す（`StoryViewer` の `blockSender` と同じ）
     */
    onBlocked?: (userId: string) => void;
    locale: string;
    onClose: () => void;
    openerRef?: React.RefObject<HTMLElement | null>;
};

export default function ReportDialog({ photoId, blockTargetId, onBlocked, locale, onClose, openerRef }: Props) {
    const isJa = locale !== "en";
    const [reason, setReason] = useState("");
    const [note, setNote] = useState("");
    const [alsoBlock, setAlsoBlock] = useState(false);
    const [sending, setSending] = useState(false);
    const { showToast } = useToast();

    /** 閉じずに知らせる。理由が分かっていればそれを、無ければ「書いた物は残っている」ことを言う */
    const failed = (why: string) => showToast(
        isJa ? "通報できませんでした" : "Couldn't send the report", "error", 6000, undefined, undefined,
        why || (isJa ? "選んだ理由と補足は残っています。もう一度お試しください。" : "Your reason and note are still here. Please try again."),
    );

    const submit = async () => {
        if (!reason || sending) return;
        setSending(true);
        try {
            const res = await userFetch(`/photos/${encodeURIComponent(photoId)}/report`, {
                method: "POST",
                body: JSON.stringify({ reason, ...(note.trim() ? { note: note.trim() } : {}) }),
            });
            if (!res.ok) {
                failed(await readApiError(res, ""));
                return;
            }
            // **ブロックは通報が通ってから。** 通報が断られたのにブロックだけ
            // 効くと、「通報した」つもりで何も届いていない状態になる。
            // ブロックだけ失敗したら、通報は受け付けた旨と分けて伝える
            let blockFailed = false;
            if (alsoBlock && blockTargetId) {
                try {
                    const b = await userFetch(`/users/${encodeURIComponent(blockTargetId)}/block`, { method: "POST" });
                    if (b.ok) {
                        noteFollowSevered(blockTargetId);
                        onBlocked?.(blockTargetId);
                    } else blockFailed = true;
                } catch (e) {
                    log.error("block after report failed:", e);
                    blockFailed = true;
                }
            }
            // **「対応しました」とは言わない。** 読むのは人で、すぐには終わらない
            if (alsoBlock && blockTargetId && !blockFailed) {
                showToast(isJa ? "通報を受け付け、この人をブロックしました" : "Report received and this user is blocked", "success", 6000, undefined, undefined,
                    isJa ? "解除は設定の「ブロックした人」からできます。" : "You can unblock them from Settings.");
            } else {
                showToast(isJa ? "通報を受け付けました。運営が確認します。" : "Report received. We'll review it.", "success");
            }
            if (blockFailed) {
                showToast(isJa ? "ブロックはできませんでした" : "Couldn't block this user", "error", 6000, undefined, undefined,
                    isJa ? "プロフィールからもう一度お試しください。" : "Try again from their profile.");
            }
            onClose();
        } catch (e) {
            log.error("report failed:", e);
            failed(sessionErrorMessage(e) ?? "");
        } finally {
            setSending(false);
        }
    };

    return (
        // ストーリーの中（z-90）からも開くので、外へ出さずに置いた所へ描く。
        // **送信中は閉じない。** 閉じても送信は続くので、「やめた」つもりの人の通報とブロックがそのまま通る
        <SheetFrame inline labelledBy="report-title" onClose={onClose} closable={!sending} openerRef={openerRef} desktopWidth="lg:max-w-[680px]">
            <SheetTitle id="report-title">{isJa ? "この投稿を通報する" : "Report this post"}</SheetTitle>
            <p className="m-0 mt-1 text-sm text-text-2 [word-break:auto-phrase]">
                {isJa
                    ? "運営が内容を確認します。すぐに削除されるとは限りません。"
                    : "We'll review it. This doesn't remove the post immediately."}
            </p>

            <fieldset className="mt-5 m-0 p-0 border-0 min-w-0">
                <legend className="p-0 text-sm font-semibold text-text-2">{isJa ? "理由を選んでください" : "Choose a reason"}</legend>
                <div className="mt-1 lg:grid lg:grid-cols-[auto_1fr] lg:grid-rows-4 lg:grid-flow-col lg:gap-x-6">
                    {REPORT_REASON_LABELS.map((r) => (
                        <label key={r.value} className="flex items-center gap-3 min-h-[44px] text-base text-white cursor-pointer">
                            <input
                                type="radio"
                                name="report-reason"
                                value={r.value}
                                checked={reason === r.value}
                                disabled={sending}
                                onChange={() => setReason(r.value)}
                                // 見た目だけ描き直す（選ぶ、矢印で動く、読み上げは標準のまま）
                                className="appearance-none m-0 flex-shrink-0 w-5 h-5 rounded-full ring-1 ring-inset ring-text-3 checked:ring-2 checked:ring-accent checked:bg-[radial-gradient(circle,var(--color-accent)_5px,transparent_5.5px)] focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                            />
                            <span>{isJa ? r.ja : r.en}</span>
                        </label>
                    ))}
                </div>
            </fieldset>

            <div className="mt-4">
                <label className="block mb-1.5 text-sm font-semibold text-text-2" htmlFor="report-note">
                    {isJa ? "補足（書かなくても送れます）" : "Details (optional)"}
                </label>
                <textarea
                    id="report-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={NOTE_MAX}
                    disabled={sending}
                    rows={2}
                    aria-describedby="report-note-help"
                    style={{ fontSize: "16px", lineHeight: "22px", minHeight: "72px" }}
                    className={`block w-full px-[14px] py-3 resize-none ${FIELD}`}
                    placeholder={isJa ? "分かる範囲でお書きください" : "Anything that helps us review"}
                />
                <p id="report-note-help" className="m-0 mt-1.5 text-xs text-text-3">{isJa ? `${NOTE_MAX}字まで書けます。` : `Up to ${NOTE_MAX} characters.`}</p>
            </div>

            {blockTargetId && (
                <label className={`mt-4 pt-4 border-t border-line flex items-start gap-3 ${sending ? "opacity-50" : "cursor-pointer"}`}>
                    <span className="relative flex-shrink-0 w-5 h-5 text-ink">
                        <input
                            type="checkbox"
                            checked={alsoBlock}
                            disabled={sending}
                            onChange={(e) => setAlsoBlock(e.target.checked)}
                            aria-describedby="report-block-help"
                            aria-label={isJa ? "この人をブロックする" : "Block this user"}
                            className="peer appearance-none m-0 block w-5 h-5 rounded-md ring-1 ring-inset ring-text-3 checked:ring-0 checked:bg-accent-fill focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        />
                        <CheckIcon aria-hidden="true" className="absolute inset-0 m-auto pointer-events-none opacity-0 peer-checked:opacity-100" strokeWidth={2.4} style={{ width: 14, height: 14 }} />
                    </span>
                    <span className="min-w-0">
                        <span className="block text-base text-white">{isJa ? "この人をブロックする" : "Block this user"}</span>
                        <span id="report-block-help" className="block mt-0.5 text-xs text-text-3 [word-break:auto-phrase]">
                            {isJa
                                ? "返信、コメント、フォローができなくなり、お互いのフォローは外れます。"
                                : "They can't reply, comment, or follow you, and follows in both directions are removed."}
                        </span>
                    </span>
                </label>
            )}

            {/* スマホは主を上に縦、PC は右端に主 */}
            <div className="mt-4 flex flex-col gap-3 lg:flex-row-reverse lg:justify-start">
                <button
                    type="button"
                    onClick={() => void submit()}
                    disabled={!reason || sending}
                    className={`w-full lg:w-auto inline-flex items-center justify-center gap-2 ${BTN_FILL} lg:min-h-[44px] lg:px-[20px] lg:text-[15px] bg-accent-fill text-ink enabled:hover:brightness-110 disabled:opacity-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white`}
                    style={{ touchAction: "manipulation" }}
                >
                    {sending && <ArrowPathIcon aria-hidden="true" className="motion-safe:animate-spin" style={{ width: 16, height: 16 }} />}
                    {isJa ? "通報する" : "Report"}
                </button>
                <button
                    type="button"
                    onClick={onClose}
                    disabled={sending}
                    className={`w-full lg:w-auto ${BTN_LINE} enabled:hover:bg-white/5 disabled:opacity-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
                    style={{ touchAction: "manipulation" }}
                >
                    {isJa ? "やめる" : "Cancel"}
                </button>
            </div>
        </SheetFrame>
    );
}
