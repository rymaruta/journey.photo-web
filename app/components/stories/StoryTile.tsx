"use client";

import React from "react";
import type { Story } from "@/lib/stories";
import StoryThumb from "./StoryThumb";

/**
 * アーカイブのストーリー1枚（縦長 9:16）と、その下の1行。
 *
 * アーカイブの一覧（`/user/archive`）とハイライトの作成画面（`/user/highlights`）が同じ絵を並べる
 * ——**中身は同じ行**なので、描き方も1つにする。押したときに何が起きるかは呼び出し側が決める（開く／選ぶ）。
 *
 * **写真の上には何も重ねない**（2026-12-27 の板 Mypage）。日付、動画、選んだ印、表紙は写真の下の行に出す。
 *
 * **`<li>` の中に `<button>`。** `role="listitem"` を button に乗せると
 * 押せるものとして読まれない（アーカイブの画面で一度踏んだ）。
 */
export default function StoryTile({ story, label, locale, ariaLabel, onClick, disabled, pressed, mark, note, after }: {
    story: Story;
    /** 写真の下の短い文字（投稿した日） */
    label: string;
    locale: string;
    ariaLabel: string;
    onClick: () => void;
    disabled?: boolean;
    /** 選ぶ用途で「選んでいる」を伝える（`aria-pressed`・真鍮の枠）。開く用途では渡さない */
    pressed?: boolean;
    /** 日付の前の印（選んだ丸、鍵） */
    mark?: React.ReactNode;
    /** 日付の後の言葉（「表紙」「選べません」） */
    note?: React.ReactNode;
    /** ボタンの**外**（下）に置くもの。押せる字（リンク）はボタンの中に入れられない */
    after?: React.ReactNode;
}) {
    return (
        <li className="min-w-0">
            <button
                type="button"
                onClick={onClick}
                disabled={disabled}
                aria-label={ariaLabel}
                {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
                className="block w-full rounded-md text-left focus:outline-hidden focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white disabled:cursor-not-allowed"
                style={{ touchAction: "manipulation" }}
            >
                <span className={`relative block aspect-[9/16] overflow-hidden rounded-md bg-surface-4 ${pressed ? "ring-2 ring-accent ring-offset-2 ring-offset-bg" : ""}`}>
                    <StoryThumb src={story.src} mediaType={story.mediaType} className={disabled ? "opacity-40" : ""} />
                </span>
                <span className={`mt-2 flex items-start gap-1.5 text-xs tabular-nums ${disabled ? "text-text-3" : pressed ? "text-white" : "text-text-2"}`}>
                    {mark}
                    <span className={`flex min-w-0 flex-wrap gap-x-2 ${mark && !disabled ? "py-0.5" : ""}`}>
                        <span className="whitespace-nowrap">{label}</span>
                        {story.mediaType === "video" && <span className="whitespace-nowrap text-text-3">{locale === "en" ? "Video" : "動画"}</span>}
                        {note}
                    </span>
                </span>
            </button>
            {after}
        </li>
    );
}
