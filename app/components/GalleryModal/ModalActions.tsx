"use client";

import React from "react";
import { ArrowUpOnSquareIcon, BookmarkIcon, HeartIcon, LinkIcon } from "@heroicons/react/24/outline";
import { BookmarkIcon as BookmarkSolidIcon, HeartIcon as HeartSolidIcon } from "@heroicons/react/24/solid";
import type { Locale } from "@/lib/data/photos";
import { shareToLine, shareToTwitter } from "../../../lib/utils/share";
import { BTN_FILL, INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "../buttonStyles";

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const SUB = `${INLINE_BTN} ${INLINE_LINE} flex-1 gap-1.5`;
const TEXT = `inline-flex min-h-[44px] min-w-[44px] items-center gap-1 text-sm text-text-2 hover:text-white transition-colors rounded-sm ${FOCUS}`;

type Props = {
    locale: Locale;
    liked: boolean;
    likeCount: number;
    onToggleLike: () => void;
    saved: boolean;
    /** 保存の往復中と、ログイン状態の確認中 */
    savePending?: boolean;
    onToggleSave: () => void;
    onShare: () => void | Promise<void>;
    onCopyLink: () => void | Promise<void>;
    currentUrl: string;
    shareText: string;
};

/**
 * 写真のモーダルの操作（板 Home_modal・2026-12-26）。**塗りは「いいねする」1つだけ**で、
 * 押したあとは線の「いいね済み」（写真の頁の操作の段と同じ形）。写真の上には重ねない。
 */
export default function ModalActions({
    locale, liked, likeCount, onToggleLike, saved, savePending = false, onToggleSave,
    onShare, onCopyLink, currentUrl, shareText,
}: Props) {
    const en = locale === "en";
    return (
        <div data-testid="modal-actions">
            <button
                type="button"
                onClick={onToggleLike}
                aria-pressed={liked}
                className={`flex w-full items-center justify-center gap-2 transition ${BTN_FILL} ${liked ? "ring-1 ring-inset ring-line-strong text-white hover:bg-white/5" : "bg-primary text-ink hover:brightness-110"} focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg`}
                style={{ touchAction: "manipulation" }}
            >
                {liked ? <HeartSolidIcon aria-hidden="true" className="h-5 w-5" /> : <HeartIcon aria-hidden="true" className="h-5 w-5" />}
                <span>{liked ? (en ? "Liked" : "いいね済み") : (en ? "Like" : "いいねする")}</span>
                {likeCount > 0 && <span className="font-normal tabular-nums">{likeCount.toLocaleString()}</span>}
            </button>
            <div className="mt-3 flex gap-2">
                {/* **`pending` の間は `aria-busy` だけ付けて、`disabled` にしない。** Enter で押した人のフォーカスが
                    往復の間に body へ落ちて戻らない。続けて押した分は `usePhotoSave` が弾く */}
                <button type="button" onClick={onToggleSave} aria-pressed={saved} aria-busy={savePending} className={SUB} style={INLINE_BTN_STYLE}>
                    {saved ? <BookmarkSolidIcon aria-hidden="true" className="h-4 w-4" /> : <BookmarkIcon aria-hidden="true" className="h-4 w-4" />}
                    {saved ? (en ? "Saved" : "保存済み") : (en ? "Save" : "保存する")}
                </button>
                <button type="button" onClick={() => void onShare()} className={SUB} style={INLINE_BTN_STYLE}>
                    <ArrowUpOnSquareIcon aria-hidden="true" className="h-4 w-4" />
                    {en ? "Share" : "共有する"}
                </button>
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2">
                <button type="button" onClick={() => void onCopyLink()} className={TEXT}>
                    <LinkIcon aria-hidden="true" className="h-4 w-4" />
                    {en ? "Copy link" : "リンクをコピーする"}
                </button>
                <button type="button" onClick={() => shareToTwitter(currentUrl, shareText, "photo")} className={TEXT}>
                    {en ? "Share on X" : "X で共有する"}
                </button>
                {!en && (
                    <button type="button" onClick={() => shareToLine(currentUrl, shareText, "photo")} className={TEXT}>
                        LINE で共有する
                    </button>
                )}
            </div>
        </div>
    );
}
