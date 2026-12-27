"use client";

import React from "react";
import Link from "next/link";
import { ChevronRightIcon, ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import type { Photo } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { LoadingState, OFFLINE_TITLE, RetryButton, STATE_RETRY_CLASS } from "../StateViews";
import OfflineIcon from "../OfflineIcon";
import { useOffline } from "@/lib/hooks/useOffline";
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
    const offline = useOffline();
    const lang = en ? "en" : "ja";
    const FailedIcon = offline ? OfflineIcon : ExclamationTriangleIcon;
    const noMessages = inbox.status === "ready" && inbox.items.length === 0;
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
                ) : inbox.status === "failed" ? (
                    // 読めなかったら、何が無事かを言って、その場で読み直せるようにする
                    <div role="alert" className="flex items-start gap-3 mt-2 mb-2" data-testid="member-rail-messages-error">
                        <FailedIcon aria-hidden="true" className="flex-shrink-0 mt-px text-text-3" strokeWidth={1.6} style={{ width: 20, height: 20 }} />
                        <div className="flex-1 min-w-0">
                            <p className="m-0 font-semibold text-white" style={{ fontSize: "15px", lineHeight: "22px" }}>
                                {offline ? OFFLINE_TITLE[lang] : en ? "Couldn't load your messages" : "メッセージを読み込めませんでした"}
                            </p>
                            <p className="m-0 mt-1 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>
                                {en ? "Your conversations are still there." : "届いた会話は消えていません。"}
                            </p>
                            <RetryButton onRetry={() => retryDmInbox(userId)} locale={lang} className="mt-4" />
                        </div>
                    </div>
                ) : noMessages ? (
                    <div data-testid="member-rail-messages-note">
                        <p className="m-0 mt-2 font-semibold text-white" style={{ fontSize: "15px", lineHeight: "22px" }}>{en ? "No messages yet" : "まだメッセージはありません"}</p>
                        <p className="m-0 mt-1 text-text-2 text-pretty [word-break:auto-phrase]" style={{ fontSize: "13px", lineHeight: "18px" }}>
                            {en ? "Send or receive one in the iPhone app, and the latest two will show up here." : "iPhone のアプリで送ったり届いたりすると、最近の2件がここに出ます。"}
                        </p>
                        <Link href={messages} prefetch={false} data-testid="member-rail-messages-link" className={`mt-4 no-underline ${STATE_RETRY_CLASS}`}>
                            {en ? "How to send them in the app" : "アプリでの送り方を見る"}
                        </Link>
                    </div>
                ) : (
                    // 2行ぶんの席を先に取る。読めた瞬間に、下の「行きたい場所」が動かない
                    <LoadingState delayMs={0} locale={lang} testId="member-rail-messages-loading" bones={
                        <div className="divide-y divide-line">
                            {[["32%", "72%"], ["44%", "60%"]].map(([a, b]) => (
                                <div key={a} className="flex items-center gap-3 py-2" style={{ minHeight: 64 }}>
                                    <span className="flex-shrink-0 rounded-full bg-surface-4" style={{ width: 40, height: 40 }} />
                                    <span className="flex-1 flex flex-col gap-2">
                                        <span className="rounded-sm bg-surface-4" style={{ width: a, height: 14 }} />
                                        <span className="rounded-sm bg-surface-4" style={{ width: b, height: 14 }} />
                                    </span>
                                </div>
                            ))}
                        </div>
                    } />
                )}
                {!noMessages && <TextLink href={messages} testId="member-rail-messages-link">{en ? "How to read them in the app" : "アプリでの読み方を見る"}</TextLink>}
            </section>

            <SavedSpotsShelf cards={wantCards} locale={locale} layout="rail" />
        </div>
    );
}

const NONE: readonly string[] = [];
