import React from "react";
import Link from "next/link";
import { ROUTES } from "../../lib/routes";
import { LoadingState } from "./StateViews";

/**
 * 招待の画面の、中身が出る前の形（読み込み中・失敗・JS が走る前）。
 * **どの形でも見出しを1つ持つ**——読み上げは見出しでページを渡り歩き、失効したリンクで着地する人もいる
 */
function InviteFrame({ heading, children }: { heading: string; children: React.ReactNode }) {
    return (
        <main className="min-h-screen bg-bg text-white flex items-center justify-center px-4">
            <h1 className="sr-only">{heading}</h1>
            {children}
        </main>
    );
}

/** `useSearchParams` のための Suspense の fallback。**事前描画で焼かれるのはこれ** */
export function InviteFallback({ heading }: { heading: string }) {
    return <InviteFrame heading={heading}><p className="text-sm text-white/60">読み込み中…</p></InviteFrame>;
}

/** `error` が無ければ読み込み中 */
export function InviteStatus({ heading, error }: { heading: string; error: string | null }) {
    return (
        <InviteFrame heading={heading}>
            {error === null ? (
                <div className="w-full max-w-sm"><LoadingState kind="rows" /></div>
            ) : (
                <div className="text-center max-w-sm">
                    <p className="text-sm text-white/85" role="alert">{error}</p>
                    <Link href={ROUTES.HOME} prefetch={false} className="inline-block mt-4 text-sm underline decoration-white/40 underline-offset-2">
                        トップへ
                    </Link>
                </div>
            )}
        </InviteFrame>
    );
}
