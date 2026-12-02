"use client";

import React from "react";
import Link from "next/link";
import type { Photo } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { useOwnName } from "@/lib/utils/ownName";
import { useFollow } from "@/lib/hooks/useFollow";
import { useDmInbox, retryDmInbox } from "@/lib/hooks/useDmInbox";
import type { SavedSpots } from "@/lib/hooks/useSavedSpots";
import { RailHead } from "../SpotsEntry";
import SavedSpotsShelf, { useSavedSpotCards } from "./SavedSpotsShelf";
import { HOME_BTN, HOME_BTN_STYLE } from "./GuestHome";

/**
 * **ログインしている人の PC の右の柱**（札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」・案の `pcMember`）。
 *
 *     自分（頭文字の丸・名前・写真の枚数とフォロワーの数）→「写真を投稿する」（白）
 *     → メッセージ（最近の2件・未読は真鍮の点）→ 行きたい場所（3件）
 *
 * - 数は取れてから出す（取れる前は「…」。0 と言い切らない）
 * - メッセージは `GET /dm`（ヘッダーのふきだしと同じ1回の答え・`useDmInbox`）。Web に会話の画面ができるまで、
 *   行き先は「メッセージの使い方」の頁（段2で受信箱に替える）
 * - 行きたい場所は並べる側（`MemberHome`）が1回だけ引いた答え（`spots`）を使う。0件なら節ごと出さない
 */
export default function MemberRail({ userId, locale, photos, spots }: {
    userId: string;
    locale: "ja" | "en";
    photos: readonly Photo[];
    spots: SavedSpots;
}) {
    const en = locale === "en";
    const own = useOwnName(userId);
    const name = own?.displayName || own?.username || (en ? "You" : "あなた");
    const { followers, countsKnown } = useFollow(userId, true);
    const myCount = React.useMemo(() => photos.filter((p) => p.userId === userId).length, [photos, userId]);
    const inbox = useDmInbox(userId);
    const wantCards = useSavedSpotCards(spots.pending || spots.failed ? NONE : spots.slugs, photos, locale);
    const messages = ROUTES.HELP_PAGE("messages");

    return (
        <div className="flex flex-col gap-5" data-testid="member-rail">
            <Link href={ROUTES.USER_PROFILE(userId)} prefetch={false} className="flex items-center gap-3 rounded-lg hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                  style={{ minHeight: 56 }} data-testid="member-rail-me">
                <span aria-hidden="true" className="flex-shrink-0 inline-flex items-center justify-center rounded-full bg-surface-3 text-white font-semibold"
                      style={{ width: 44, height: 44, fontSize: "16px" }}>{Array.from(name)[0]}</span>
                <span className="flex-1 min-w-0 flex flex-col">
                    <span className="font-semibold text-white truncate" style={{ fontSize: "15px", lineHeight: "20px" }}>{name}</span>
                    <span className="text-text-3 truncate tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>
                        {en
                            ? `${myCount} photos, ${countsKnown ? followers.toLocaleString() : "…"} followers`
                            : `写真 ${myCount}枚、フォロワー ${countsKnown ? followers.toLocaleString() : "…"}人`}
                    </span>
                </span>
            </Link>

            <Link href={ROUTES.UPLOAD} prefetch={false} data-testid="member-rail-post"
                  className={`${HOME_BTN} w-full bg-primary text-ink hover:brightness-110`} style={HOME_BTN_STYLE}>
                {en ? "Post a photo" : "写真を投稿する"}
            </Link>

            <section aria-labelledby="member-rail-messages" data-testid="member-rail-messages">
                <RailHead id="member-rail-messages" title={en ? "Messages" : "メッセージ"} href={messages} more={en ? "See all" : "すべて見る"} />
                {inbox.status === "ready" && inbox.items.length > 0 ? (
                    <ul className="m-0 p-0 flex flex-col" style={{ listStyle: "none" }}>
                        {inbox.items.slice(0, 2).map((c) => {
                            const who = c.name || (en ? "Traveler" : "旅人");
                            const line = c.lastMine ? (en ? `You: ${c.excerpt}` : `あなた: ${c.excerpt}`) : c.excerpt;
                            return (
                                <li key={c.id}>
                                    <Link href={messages} prefetch={false} className="flex items-center gap-3 rounded-lg py-1.5 hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                          style={{ minHeight: 56 }}>
                                        <span aria-hidden="true" className="flex-shrink-0 inline-flex items-center justify-center rounded-full bg-surface-3 text-white font-semibold"
                                              style={{ width: 36, height: 36, fontSize: "14px" }}>{Array.from(who)[0]}</span>
                                        <span className="flex-1 min-w-0 flex flex-col">
                                            <span className="font-semibold text-white truncate" style={{ fontSize: "14px", lineHeight: "20px" }}>{who}</span>
                                            <span className={`truncate ${c.unread > 0 ? "text-white" : "text-text-3"}`} style={{ fontSize: "12px", lineHeight: "16px" }}>{line}</span>
                                        </span>
                                        {c.unread > 0 && (
                                            <>
                                                <span aria-hidden="true" className="flex-shrink-0 rounded-full bg-accent" style={{ width: 8, height: 8 }} />
                                                <span className="sr-only">{en ? "Unread" : "未読"}</span>
                                            </>
                                        )}
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    inbox.status === "failed" ? (
                        // 読めなかったら、その場で「もう一度」（板 06 の失敗: 何が起きたか → 押せる一手）
                        <div className="flex items-center justify-between gap-3" data-testid="member-rail-messages-error">
                            <p className="m-0 text-text-3" style={{ fontSize: "12px", lineHeight: "18px" }}>
                                {en ? "Couldn't load your messages." : "メッセージを読み込めませんでした。"}
                            </p>
                            <button type="button" onClick={() => retryDmInbox(userId)}
                                    className="flex-shrink-0 inline-flex items-center justify-center rounded-full border border-line-strong text-white px-4 font-semibold focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                    style={{ minHeight: 44, fontSize: "13px", touchAction: "manipulation" }}>
                                {en ? "Try again" : "もう一度"}
                            </button>
                        </div>
                    ) : (
                        <p className="m-0 text-text-3" style={{ fontSize: "12px", lineHeight: "18px", minHeight: 18 }} data-testid="member-rail-messages-note">
                            {inbox.status === "ready"
                                ? (en ? "No messages yet. You can send them in the iPhone app." : "まだメッセージはありません。iPhone のアプリから送れます。")
                                : null}
                        </p>
                    )
                )}
            </section>

            <SavedSpotsShelf cards={wantCards} locale={locale} layout="rail" />
        </div>
    );
}

const NONE: readonly string[] = [];
