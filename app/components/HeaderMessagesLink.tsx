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
 * **押す前に、行き先がアプリの話だと言う**（板 Dm の2・2026-12-27）。読み上げの名前と、PC でマウスを乗せるか
 * キーボードで選んだときの小さな札が、同じ言葉「iPhone のアプリで読めます」を言う。スマホは着いた頁が言う
 *
 * 未読の数は iOS と同じ `GET /dm` の `unread`（未読のある会話の数。リクエストは数えない）。
 * 印は真鍮の点だけ（お知らせのベルと同じ 8px・iOS の `AppHeader`）。数は読み上げの名前に入れる（「メッセージ 未読 2件、iPhone のアプリで読めます」）。
 * 引けなかった回は点も数も出さない（0 と言い切らない）
 */
export default function HeaderMessagesLink({ className = "" }: { className?: string }) {
    const { isAuthenticated, userId } = useAuth();
    const { locale } = useLocale();
    const inbox = useDmInbox(isAuthenticated ? userId : null);
    if (!isAuthenticated) return null;
    const en = locale === "en";
    const unread = inbox.status === "ready" ? inbox.unread : 0;
    const where = en ? "Read them in the iPhone app" : "iPhone のアプリで読めます";
    const label = unread > 0 ? (en ? `Messages, ${unread} unread` : `メッセージ 未読 ${unread}件`) : (en ? "Messages" : "メッセージ");
    return (
        <Link href={ROUTES.HELP_PAGE("messages")} prefetch={false} data-testid="header-messages"
              aria-label={en ? `${label}. ${where}` : `${label}、${where}`}
              className={`group ${HEADER_ICON_BTN} ${className}`} style={HEADER_ICON_BTN_STYLE}>
            <ChatBubbleOvalLeftIcon aria-hidden="true" style={HEADER_ICON_STYLE} />
            {unread > 0 && (
                <span aria-hidden="true" data-testid="header-messages-dot" className="absolute rounded-full bg-accent"
                      style={{ top: 10, right: 10, width: 8, height: 8, boxShadow: "0 0 0 2px var(--color-bar)" }} />
            )}
            {/* 名前と同じ言葉なので読み上げには出さない。`display: none` で隠す（閉じている間に幅を取らず、横に流れない） */}
            <span aria-hidden="true" data-testid="header-messages-tip"
                  className="hidden lg:group-hover:flex lg:group-focus-visible:flex pointer-events-none absolute right-0 top-full mt-2 flex-col gap-0.5 rounded-field bg-surface-5 px-[14px] py-[10px] text-left whitespace-nowrap ring-1 ring-inset ring-line shadow-[0_8px_24px_rgb(0_0_0/0.5)]">
                <span className="font-semibold text-white" style={{ fontSize: "13px", lineHeight: "18px" }}>
                    {en ? label : unread > 0 ? `メッセージ　未読 ${unread}件` : label}
                </span>
                <span className="text-text-2" style={{ fontSize: "12px", lineHeight: "16px" }}>{where}</span>
            </span>
        </Link>
    );
}
