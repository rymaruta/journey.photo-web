"use client";

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import type { Photo } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { ErrorState } from "../StateViews";
import { useOwnName } from "@/lib/utils/ownName";
import { useFollow } from "@/lib/hooks/useFollow";
import { useDmInbox, retryDmInbox } from "@/lib/hooks/useDmInbox";
import type { SavedSpots } from "@/lib/hooks/useSavedSpots";
import { RailHead } from "../SpotsEntry";
import { TextLink } from "../SpotList";
import SavedSpotsShelf, { useSavedSpotCards } from "./SavedSpotsShelf";

/**
 * **ログインしている人の PC の右の柱**（札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」・案の `pcMember`）。
 *
 *     自分（頭文字の丸・名前・写真の枚数とフォロワーの数）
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
            <Link href={ROUTES.USER_PROFILE(userId)} prefetch={false} className="flex items-center gap-3 rounded-lg text-white no-underline hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                  style={{ minHeight: 64 }} data-testid="member-rail-me">
                <span aria-hidden="true" className="flex-shrink-0 inline-flex items-center justify-center rounded-full bg-surface-3 text-white font-serif font-bold"
                      style={{ width: 64, height: 64, fontSize: "22px" }}>{Array.from(name)[0]}</span>
                <span className="flex-1 min-w-0 flex flex-col">
                    <span className="font-semibold text-white truncate" style={{ fontSize: "17px", lineHeight: "24px" }}>{name}</span>
                    <span className="text-text-3 truncate tabular-nums" style={{ fontSize: "12px", lineHeight: "16px" }}>
                        {en
                            ? `${myCount} photos, ${countsKnown ? followers.toLocaleString() : "…"} followers`
                            : `写真 ${myCount}枚、フォロワー ${countsKnown ? followers.toLocaleString() : "…"}人`}
                    </span>
                </span>
                <ChevronRightIcon aria-hidden="true" className="flex-shrink-0 text-text-3" style={{ width: 16, height: 16 }} />
            </Link>

            <section aria-labelledby="member-rail-messages" className="pt-5 border-t border-line" data-testid="member-rail-messages">
                {/* 「すべて見る」とは書かない。Web に受信箱は無く、行き先はアプリでの読み方の頁（下のリンクが言う） */}
                <RailHead id="member-rail-messages" title={en ? "Messages" : "メッセージ"} aside={en ? "Read in the iPhone app" : "iPhone のアプリで読めます"} />
                {inbox.status === "ready" && inbox.items.length > 0 ? (
                    <ul className="m-0 p-0 divide-y divide-line" style={{ listStyle: "none" }}>
                        {inbox.items.slice(0, 2).map((c) => {
                            const who = c.name || (en ? "Traveler" : "旅人");
                            const line = c.lastMine ? (en ? `You: ${c.excerpt}` : `あなた: ${c.excerpt}`) : c.excerpt;
                            return (
                                <li key={c.id}>
                                    <Link href={messages} prefetch={false} className="flex items-center gap-3 rounded-lg py-2 text-white no-underline hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                                          style={{ minHeight: 64 }}>
                                        <span aria-hidden="true" className="flex-shrink-0 inline-flex items-center justify-center rounded-full bg-surface-3 text-white font-serif font-bold"
                                              style={{ width: 40, height: 40, fontSize: "15px" }}>{Array.from(who)[0]}</span>
                                        <span className="flex-1 min-w-0 flex flex-col">
                                            <span className="font-semibold text-white truncate" style={{ fontSize: "15px", lineHeight: "22px" }}>{who}</span>
                                            <span className={`truncate ${c.unread > 0 ? "text-white" : "text-text-3"}`} style={{ fontSize: "13px", lineHeight: "18px" }}>{line}</span>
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
                        // 読めなかったら、その場で読み直せるようにする（区画の中の失敗の形）
                        <ErrorState compact testId="member-rail-messages-error" locale={en ? "en" : "ja"}
                                    title={en ? "Couldn't load your messages" : "メッセージを読み込めませんでした"}
                                    onRetry={() => retryDmInbox(userId)} />
                    ) : (
                        <p className="m-0 text-text-3" style={{ fontSize: "12px", lineHeight: "18px", minHeight: 18 }} data-testid="member-rail-messages-note">
                            {inbox.status === "ready"
                                ? (en ? "No messages yet. You can send them in the iPhone app." : "まだメッセージはありません。iPhone のアプリから送れます。")
                                : null}
                        </p>
                    )
                )}
                <TextLink href={messages} testId="member-rail-messages-link">{en ? "How to read them in the app" : "アプリでの読み方を見る"}</TextLink>
            </section>

            <SavedSpotsShelf cards={wantCards} locale={locale} layout="rail" />
        </div>
    );
}

const NONE: readonly string[] = [];
