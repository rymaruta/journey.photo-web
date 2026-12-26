"use client";
import React from "react";
import {
    XMarkIcon, ChevronLeftIcon, ChevronRightIcon, HeartIcon, BookmarkIcon, ArrowUpOnSquareIcon, LinkIcon,
} from "@heroicons/react/24/outline";
import { HeartIcon as HeartSolid, BookmarkIcon as BookmarkSolid } from "@heroicons/react/24/solid";
import type { Locale } from "@/lib/data/photos";
import { shareToTwitter, shareToLine } from "../../../lib/utils/share";
import { BTN_FILL, INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "../buttonStyles";

const ICON = { width: 20, height: 20, strokeWidth: 1.6 } as const;
const ICON_SM = { width: 16, height: 16, strokeWidth: 1.6 } as const;
const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
/** 字のボタン（当たり 44） */
const TEXT_BTN = `inline-flex items-center gap-1 min-h-[44px] rounded-md transition-colors ${FOCUS}`;

/**
 * 上の帯。**どこまで読んでも閉じられる**ように、枠の上に留める。
 * スマホは「閉じる」の字と何枚目か（高さ 56）、PC は札の右上の丸い ✕ だけ（高さは取らない）。
 * 安全領域（時計の帯）はここで空ける——留まる物なので、枠の余白で空けると帯の下へ潜る
 */
export function ModalTopBar({ onClose, count, locale }: { onClose: () => void; count: string; locale: Locale }) {
    const label = locale === "en" ? "Close" : "閉じる";
    return (
        <div data-testid="modal-top-bar"
             className="sticky top-0 z-20 flex items-center justify-between bg-black pl-2 pr-4 pt-[env(safe-area-inset-top,0px)] min-h-[calc(56px+env(safe-area-inset-top,0px))] lg:min-h-0 lg:h-0 lg:p-0 lg:items-start lg:justify-end lg:bg-transparent">
            <button type="button" onClick={onClose} aria-label={label}
                    className={`${TEXT_BTN} px-2 gap-1.5 text-white hover:text-white/80 lg:absolute lg:top-8 lg:right-8 lg:w-[44px] lg:justify-center lg:rounded-full lg:bg-surface lg:ring-1 lg:ring-inset lg:ring-line-strong lg:hover:bg-surface-3`}
                    style={{ fontSize: "15px", lineHeight: "20px", touchAction: "manipulation" }}>
                <XMarkIcon aria-hidden="true" className="w-4 h-4 lg:w-5 lg:h-5" style={{ strokeWidth: 1.6 }} />
                <span className="lg:hidden">{label}</span>
            </button>
            <span aria-hidden="true" className="text-text-3 tabular-nums lg:hidden" style={{ fontSize: "12px", lineHeight: "16px" }}>{count}</span>
        </div>
    );
}

/** 写真のすぐ下の「前の写真」「次の写真」。写真の上には何も重ねない */
export function ModalPhotoNav({ onPrev, onNext, count, locale, firstFocusableRef }: {
    onPrev: () => void; onNext: () => void; count: string; locale: Locale;
    firstFocusableRef: React.RefObject<HTMLButtonElement | null>;
}) {
    const en = locale === "en";
    const cls = `${TEXT_BTN} px-2 text-white hover:text-white/80`;
    const style = { fontSize: "15px", lineHeight: "20px", touchAction: "manipulation" } as const;
    return (
        <nav aria-label={en ? "Previous and next photo" : "前後の写真"} className="flex items-center justify-between gap-3 min-h-[48px] px-2 lg:px-0 lg:mt-2 lg:min-h-[44px]">
            <button ref={firstFocusableRef} type="button" onClick={onPrev} className={cls} style={style}>
                <ChevronLeftIcon aria-hidden="true" style={ICON_SM} />{en ? "Previous" : "前の写真"}
            </button>
            <span aria-hidden="true" className="hidden lg:inline text-text-3 tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>{count}</span>
            <button type="button" onClick={onNext} className={cls} style={style}>
                {en ? "Next" : "次の写真"}<ChevronRightIcon aria-hidden="true" style={ICON_SM} />
            </button>
        </nav>
    );
}

/**
 * いいね（この画面の主の操作・写真のある画面なので白）、保存、共有。
 *
 * - **読み上げの名前は見えている字のまま。** 押した後は「いいね済み」「保存済み」と状態を言うので、`aria-pressed` は付けない
 *   （付けると「いいね済み、押されています」と二重になる）。取り消せることは `title` で添える
 * - いいねは投稿者に届く反応、保存は自分だけの棚（`/saves`）。別の物なので、同じ言葉を使わない
 * - 保存の往復中は `aria-busy` だけ。`disabled` にすると、Enter で押した人の焦点が body へ落ちて戻らない
 */
export function ModalActions({ isFav, likeCount, onToggleFavorite, isSaved, onToggleSave, savePending = false, onShare, onCopyLink, url, shareText, locale }: {
    isFav: boolean; likeCount: number; onToggleFavorite: () => void;
    isSaved: boolean; onToggleSave: () => void;
    /** 保存の往復中／ログイン状態の確認中。押しても何も起きない期間 */
    savePending?: boolean;
    onShare: () => void | Promise<void>;
    onCopyLink: () => void | Promise<void>;
    url: string; shareText: string; locale: Locale;
}) {
    const en = locale === "en";
    const half = `${INLINE_BTN} ${INLINE_LINE} flex-1 gap-1.5`;
    const quiet = `${TEXT_BTN} text-text-2 hover:text-white`;
    const quietStyle = { fontSize: "13px", lineHeight: "18px", touchAction: "manipulation" } as const;
    return (
        <div>
            <button type="button" onClick={onToggleFavorite} data-testid="modal-like"
                    title={isFav ? (en ? "Tap to remove your like" : "押すと、いいねを取り消します") : undefined}
                    className={`${BTN_FILL} w-full inline-flex items-center justify-center gap-2 transition active:scale-[0.98] ${FOCUS} ${isFav ? "ring-1 ring-inset ring-line-strong text-white hover:bg-white/10" : "bg-primary text-ink hover:brightness-110"}`}
                    style={{ lineHeight: "22px", touchAction: "manipulation" }}>
                {isFav ? <HeartSolid aria-hidden="true" style={ICON} /> : <HeartIcon aria-hidden="true" style={ICON} />}
                {isFav ? (en ? "Liked" : "いいね済み") : (en ? "Like" : "いいねする")}
                {likeCount > 0 && <span className="font-normal tabular-nums">{likeCount.toLocaleString()}</span>}
            </button>
            <div className="flex gap-2 mt-3">
                <button type="button" onClick={onToggleSave} aria-busy={savePending} data-testid="modal-save"
                        title={isSaved ? (en ? "Tap to remove from saved" : "押すと、保存を取り消します") : undefined}
                        className={half} style={{ ...INLINE_BTN_STYLE, touchAction: "manipulation" }}>
                    {isSaved ? <BookmarkSolid aria-hidden="true" className="text-accent" style={ICON_SM} /> : <BookmarkIcon aria-hidden="true" style={ICON_SM} />}
                    {isSaved ? (en ? "Saved" : "保存済み") : (en ? "Save" : "保存する")}
                </button>
                <button type="button" onClick={() => void onShare()} className={half} style={{ ...INLINE_BTN_STYLE, touchAction: "manipulation" }}>
                    <ArrowUpOnSquareIcon aria-hidden="true" style={ICON_SM} />{en ? "Share" : "共有する"}
                </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-2 mt-1">
                <button type="button" onClick={() => void onCopyLink()} className={quiet} style={quietStyle}>
                    <LinkIcon aria-hidden="true" style={ICON_SM} />{en ? "Copy link" : "リンクをコピーする"}
                </button>
                <button type="button" onClick={() => shareToTwitter(url, shareText, "photo")} className={quiet} style={quietStyle}>
                    {en ? "Share on X" : "X で共有する"}
                </button>
                {!en && (
                    <button type="button" onClick={() => shareToLine(url, shareText, "photo")} className={quiet} style={quietStyle}>
                        LINE で共有する
                    </button>
                )}
            </div>
        </div>
    );
}
