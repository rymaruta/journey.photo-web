"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { usePrivateLinkToken } from "../../lib/hooks/usePrivateLinkToken";
import { useInvite } from "../../lib/hooks/useInvite";
import { useAuth } from "../auth/context";
import { ROUTES } from "../../lib/routes";
import { rememberJoinedAlbum } from "../../lib/utils/joinedAlbums";
import { InviteFallback, InviteStatus } from "../components/InviteStatus";
import { publicImageUrl } from "@/lib/utils/seo";

/**
 * 共同アルバムの招待（案C）。
 *
 * **`/j?t=<トークン>` というクエリ形式**にしてある。このサイトは静的書き出しで
 * `dynamicParams = false`（列挙外は404）なので、`/j/<トークン>` にすると
 * **全トークンをビルド時に列挙しないと開けない**。`/?photo=<id>`・
 * `/users?id=` と同じ形で、実績がある。
 *
 * **閲覧はログイン不要。** 開いた瞬間にログインを求めると、拡散の輪が
 * そこで切れる。参加と投稿だけログインが要る。
 */

type InviteAlbum = { id: string; title: string; memberCount: number };
type InvitePhoto = { id: string; src: string; thumbSrc?: string; blurDataURL?: string };

const HEADING = "アルバムへの招待";

function readInvite(data: unknown): { album: InviteAlbum; photos: InvitePhoto[] } | null {
    const { album, photos } = data as { album?: InviteAlbum; photos?: InvitePhoto[] };
    return album?.id ? { album, photos: Array.isArray(photos) ? photos : [] } : null;
}

function InviteView() {
    // 合図は state に持ち、URL からはすぐ外す（GA4・履歴に残さない・`usePrivateLinkToken`）
    const token = usePrivateLinkToken();
    const { isAuthenticated, loading: authLoading, userId } = useAuth();
    const { invite, error, joined, joining, join } = useInvite({
        path: "invites", token, read: readInvite,
        joinedMessage: "このアルバムに参加しました", alreadyMessage: "すでにこのアルバムに参加しています",
        // 参加したアルバムをこの端末に覚える。サーバーの一覧は自分が作った分しか返さないので、
        // 覚えないとアルバムの頁から入口が消える（iOS `JoinedAlbumsStore`）
        onJoined: ({ album }) => rememberJoinedAlbum(userId, { id: album.id, title: album.title, token }),
    });

    if (!invite) return <InviteStatus heading={HEADING} error={error} />;
    const { album, photos } = invite;

    return (
        <main className="min-h-screen bg-bg text-white px-4 py-8">
            <div className="max-w-2xl mx-auto">
                <p className="text-[11px] tracking-widest uppercase text-white/50">アルバムへの招待</p>
                <h1 className="text-xl mt-1">{album.title}</h1>
                {/* **枚数は出さない。** サーバーは返さない——消された写真の ID を
                    持ち続けるので、数えると嘘になる */}
                <p className="text-xs text-white/60 mt-1">{album.memberCount}人が参加</p>

                {photos.length > 0 && (
                    <ul className="grid grid-cols-3 gap-1 mt-6">
                        {photos.map((p) => (
                            <li key={p.id} className="aspect-square overflow-hidden rounded-sm bg-surface">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                    src={publicImageUrl(p.thumbSrc || p.src)}
                                    alt=""
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                />
                            </li>
                        ))}
                    </ul>
                )}

                <div className="mt-8">
                    {joined ? (
                        <Link
                            href={`${ROUTES.UPLOAD}?album=${encodeURIComponent(album.id)}`}
                            prefetch={false}
                            className="inline-block rounded-full bg-accent-fill text-ink text-sm px-5 py-2.5"
                        >
                            写真を追加する
                        </Link>
                    ) : authLoading ? (
                        <p className="text-sm text-white/60">…</p>
                    ) : isAuthenticated ? (
                        <button
                            type="button"
                            onClick={join}
                            aria-disabled={joining}
                            className="rounded-full bg-accent-fill text-ink text-sm px-5 py-2.5"
                            style={{ minHeight: 44 }}
                        >
                            {joining ? "参加しています…" : "このアルバムに参加する"}
                        </button>
                    ) : (
                        <>
                            {/* **閲覧は誰でも、参加はログイン。** 戻り先を渡して、
                                ログイン後にこの招待へ帰ってこられるようにする */}
                            <Link
                                href={`${ROUTES.LOGIN}?next=${encodeURIComponent(`/j?t=${token}`)}`}
                                prefetch={false}
                                className="inline-block rounded-full bg-accent-fill text-ink text-sm px-5 py-2.5"
                            >
                                ログインして参加する
                            </Link>
                            {/* **はじめての人の入口も出す。** ログインしか
                                無いと、未登録の人はログイン画面の「新規登録」を
                                押すことになり、そこで戻り先が消えていた */}
                            <p className="text-xs text-white/60 mt-3">
                                はじめての方は{" "}
                                <Link
                                    href={`${ROUTES.SIGNUP}?next=${encodeURIComponent(`/j?t=${token}`)}`}
                                    prefetch={false}
                                    className="underline hover:text-white transition-colors"
                                >
                                    新規登録
                                </Link>
                                。写真を見るだけならログインは要りません。
                            </p>
                        </>
                    )}
                </div>
            </div>
        </main>
    );
}

export default function InvitePage() {
    // `useSearchParams` は Suspense の中で使う（静的書き出しの前提。`/users` も同じ形）
    return (
        <Suspense fallback={<InviteFallback heading={HEADING} />}>
            <InviteView />
        </Suspense>
    );
}
