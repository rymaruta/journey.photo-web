"use client";

import React from "react";
import Link from "next/link";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import type { Photo, Locale } from "@/lib/data/photos";
import { useImagePreloader } from "@/lib/hooks/useImagePreloader";
import BackToMyPage from "./BackToMyPage";
import ListPageHeader from "./ListPageHeader";
import PhotoColumns from "./PhotoColumns";
import { ErrorState, LoadingState } from "./StateViews";
import { PAGE_BOX } from "./spotListShape";

type Icon = React.ComponentType<React.SVGProps<SVGSVGElement>>;

/**
 * **自分が取っておいた写真の頁**（保存した写真 `/saves` と、いいねした写真 `/favorites`）の共通の形（2026-12-26 の板 Saved_photos）。
 *
 * 眉「取っておいたもの」→ 題と枚数 → 何の一覧かの一文 → もう一方への字のリンク → 写真（`PhotoColumns` の `detail`）。
 * 2つの頁は、文と印だけが違う。「まだ」「失敗」「0件」「ログイン前」は混ぜない:
 *
 *   ログイン前      題と案内だけ（もう一方の頁もログインしてからの物なので、リンクも出さない）
 *   0件、失敗       真ん中の文が同じ事を言うので、題の下の一文を省く
 *   一部だけ失敗    読めた写真は残し、並びの上に1行で知らせる
 *
 * `embedded`（マイページの札の中）は、札の名前がそのまま題なので見出しを出さず、一文とリンクを写真の下に置く
 */
export default function PhotoShelf({ photos, pending, failed, retry, signedOut, locale, title, listLabel, description, other, guest, empty, error, embedded = false, testId }: {
    photos: Photo[];
    /** まだ答えが出そろっていない（ログインの確かめも含む） */
    pending: boolean;
    failed: boolean;
    retry: () => void;
    signedOut: boolean;
    locale: Locale;
    title: string;
    listLabel: string;
    description: React.ReactNode;
    /** もう一方の頁への道 */
    other: { href: string; label: string; icon: Icon };
    guest: React.ReactNode;
    empty: React.ReactNode;
    /** 読めなかったとき。題は「\n」で折る所を決められる */
    error: { title: string; safe: string };
    embedded?: boolean;
    testId: string;
}) {
    const en = locale === "en";
    const lang = en ? "en" : "ja";
    const { preloadMultiple } = useImagePreloader();
    React.useEffect(() => {
        if (photos.length > 0) preloadMultiple(photos.slice(0, 10).map((p) => p.thumbSrc ?? p.src));
    }, [photos, preloadMultiple]);

    const n = photos.length;
    const Other = other.icon;
    const otherLink = (
        <Link href={other.href} prefetch={false} data-testid={`${testId}-other`}
              className="mt-1 -ml-0.5 self-start inline-flex items-center gap-1 min-h-[44px] rounded no-underline font-semibold text-accent text-[13px] leading-[18px] hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
              style={{ touchAction: "manipulation" }}>
            <Other aria-hidden="true" className="w-4 h-4" strokeWidth={1.6} />
            {other.label}
            <ChevronRightIcon aria-hidden="true" className="w-4 h-4" strokeWidth={1.6} />
        </Link>
    );

    const body = signedOut ? guest
        : n > 0 ? (
            <section aria-label={listLabel}>
                {failed && (
                    <ErrorState compact className="mb-3" title={en ? "Some photos couldn't be loaded" : "読み込めなかった写真があります"} onRetry={retry} locale={lang} testId={`${testId}-partial`} />
                )}
                <PhotoColumns photos={photos} locale={locale} detail />
            </section>
        ) : pending ? <LoadingState kind="columns" locale={lang} testId={`${testId}-loading`} />
            : failed ? (
                <div role="alert">
                    <ErrorState
                        title={error.title}
                        safe={error.safe}
                        message={`${error.safe}\n${en ? "Check your connection and try again." : "通信を確かめて、もう一度お試しください。"}`}
                        onRetry={retry} locale={lang} testId={`${testId}-error`}
                    />
                </div>
            ) : empty;

    if (embedded) {
        return (
            <section className="w-full text-white">
                {body}
                {n > 0 && (
                    <div className="mt-6 flex flex-col">
                        <p className="m-0 text-text-3 text-[13px] leading-[18px] [word-break:auto-phrase]">{description}</p>
                        {otherLink}
                    </div>
                )}
            </section>
        );
    }
    return (
        <main className={`min-h-screen text-white bg-bg ${PAGE_BOX} pb-10`}>
            <BackToMyPage />
            <ListPageHeader
                className={`${signedOut ? "" : "pt-2 lg:pt-0"} mb-3 lg:mb-4`}
                titleId="site-title"
                eyebrow={en ? "Kept for later" : "取っておいたもの"}
                title={title}
                count={!pending && !failed && !signedOut && n > 0 ? (en ? `${n} ${n === 1 ? "photo" : "photos"}` : `${n}枚`) : null}
                description={!signedOut && (n > 0 || pending) ? description : null}
            >
                {!signedOut && otherLink}
            </ListPageHeader>
            {body}
        </main>
    );
}
