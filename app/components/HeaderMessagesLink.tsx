"use client";

import React from "react";
import Link from "next/link";
import { ChatBubbleOvalLeftIcon } from "@heroicons/react/24/outline";
import { useAuth } from "../auth/context";
import { useLocale } from "../i18n/context";
import { useDmInbox } from "../../lib/hooks/useDmInbox";
import { ROUTES } from "../../lib/routes";
import { HEADER_ICON_BTN, HEADER_ICON_BTN_STYLE, HEADER_ICON_STYLE } from "./headerIcon";

/**
 * **上のバーのメッセージ**（ふきだし・札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」）。
 *
 * 並びは iOS のホームのバーと同じ「メッセージ → お知らせ → メニュー」。ログインしている人だけに出す。
 *
 * **行き先は、Web に会話の画面ができるまで「メッセージの使い方」**（`/help/messages`・アプリで読む案内。今ある頁）。
 * 段2で Web の受信箱を作ったら、行き先をそこへ替える。
 *
 * 未読の数は iOS と同じ `GET /dm` の `unread`（未読のある会話の数。リクエストは数えない）。
 * 形は件数バッジ（真鍮＋墨＋黒 2px の縁・板 03）。数は読み上げの名前に入れる（「メッセージ 未読 2件」）。
 * 引けなかった回は数を出さない（0 と言い切らない）
 */
export default function HeaderMessagesLink({ className = "" }: { className?: string }) {
    const { isAuthenticated, userId } = useAuth();
    const { locale } = useLocale();
    const inbox = useDmInbox(isAuthenticated ? userId : null);
    if (!isAuthenticated) return null;
    const en = locale === "en";
    const unread = inbox.status === "ready" ? inbox.unread : 0;
    const shown = unread > 99 ? "99+" : String(unread);
    return (
        <Link href={ROUTES.HELP_PAGE("messages")} prefetch={false} data-testid="header-messages"
              aria-label={unread > 0 ? (en ? `Messages, ${unread} unread` : `メッセージ 未読 ${unread}件`) : (en ? "Messages" : "メッセージ")}
              className={`${HEADER_ICON_BTN} ${className}`} style={HEADER_ICON_BTN_STYLE}>
            <ChatBubbleOvalLeftIcon aria-hidden="true" style={HEADER_ICON_STYLE} />
            {unread > 0 && (
                <span aria-hidden="true" data-testid="header-messages-badge"
                      className="absolute inline-flex items-center justify-center rounded-full bg-accent text-ink font-semibold tabular-nums"
                      style={{ top: 4, right: 2, minWidth: 18, height: 18, padding: "0 5px", fontSize: "12px", lineHeight: "18px", boxShadow: "0 0 0 2px var(--color-bar)" }}>
                    {shown}
                </span>
            )}
        </Link>
    );
}
