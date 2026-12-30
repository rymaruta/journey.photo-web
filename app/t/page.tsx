"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useInvite } from "../../lib/hooks/useInvite";
import { useAuth } from "../auth/context";
import { ROUTES } from "../../lib/routes";
import { InviteFallback, InviteStatus } from "../components/InviteStatus";
import { tripInviteParts, type InviteTrip } from "../../lib/utils/tripInvite";

/**
 * 旅行プランへのお誘い（`/t?t=<トークン>`・2026-11-12・資料「SNS をもっと SNS に」2b）。
 *
 * 形は共同アルバムの招待（`/j`）と同じ: **見るのはログイン不要、参加はログイン**。
 * 見せるのは題・日付・人数・場所の数だけ（サーバーの `GET /trip-invites/{token}` がそれしか返さない。
 * 仲間の名前・日程の中身・会話は、参加してから旅行プランの頁で見る）。
 * 参加すると、そのプランは旅行プランの頁（Web）とアプリの旅行プランの一覧に並ぶ。
 */

const HEADING = "旅行プランへのお誘い";

function readInvite(data: unknown): InviteTrip | null {
    const { trip } = data as { trip?: InviteTrip };
    return typeof trip?.title === "string" ? trip : null;
}

function TripInviteView() {
    const token = useSearchParams().get("t") ?? "";
    const { isAuthenticated, loading: authLoading } = useAuth();
    const { invite: trip, error, joined, joining, join } = useInvite({
        path: "trip-invites", token, read: readInvite,
        joinedMessage: "旅行プランに参加しました", alreadyMessage: "すでにこの旅行プランの仲間です",
    });

    if (!trip) return <InviteStatus heading={HEADING} error={error} />;

    const next = `/t?t=${token}`;
    return (
        <main className="min-h-screen bg-bg text-white px-4 py-8">
            <div className="max-w-md mx-auto text-center">
                <p className="text-[11px] tracking-widest text-accent">旅行プランへのお誘い</p>
                <h1 className="font-serif text-2xl mt-2">{trip.title || "旅行プラン"}</h1>
                {/* 日付・人数・場所の数は余白で分ける（中黒で区切らない・2026-11-12） */}
                <p className="text-sm text-white/70 mt-2 tabular-nums flex flex-wrap justify-center gap-x-2">
                    {tripInviteParts(trip).map((part) => <span key={part}>{part}</span>)}
                </p>

                <div className="mt-8">
                    {joined ? (
                        <>
                            <Link
                                href={ROUTES.TRIPS}
                                prefetch={false}
                                className="inline-flex items-center justify-center rounded-full bg-accent-fill text-ink text-sm font-semibold px-6"
                                style={{ minHeight: 44 }}
                            >
                                旅行プランを開く
                            </Link>
                            <p className="text-xs text-white/60 mt-3">アプリの旅行プランにも並びます。日程を足したり、仲間と話したりできます。</p>
                        </>
                    ) : authLoading ? (
                        <p className="text-sm text-white/60">…</p>
                    ) : isAuthenticated ? (
                        <button
                            type="button"
                            onClick={join}
                            aria-disabled={joining}
                            className="rounded-full bg-accent-fill text-ink text-sm font-semibold px-8"
                            style={{ minHeight: 44 }}
                        >
                            {joining ? "参加しています…" : "参加する"}
                        </button>
                    ) : (
                        <>
                            <Link
                                href={`${ROUTES.LOGIN}?next=${encodeURIComponent(next)}`}
                                prefetch={false}
                                className="inline-flex items-center justify-center rounded-full bg-accent-fill text-ink text-sm font-semibold px-6"
                                style={{ minHeight: 44 }}
                            >
                                ログインして参加する
                            </Link>
                            <p className="text-xs text-white/60 mt-3">
                                はじめての方は{" "}
                                <Link
                                    href={`${ROUTES.SIGNUP}?next=${encodeURIComponent(next)}`}
                                    prefetch={false}
                                    className="underline hover:text-white transition-colors"
                                >
                                    新規登録
                                </Link>
                                。
                            </p>
                        </>
                    )}
                </div>
            </div>
        </main>
    );
}

export default function TripInvitePage() {
    return (
        <Suspense fallback={<InviteFallback heading={HEADING} />}>
            <TripInviteView />
        </Suspense>
    );
}
