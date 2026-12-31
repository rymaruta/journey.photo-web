"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PhotoIcon } from "@heroicons/react/24/outline";
import { useLocale } from "../../../i18n/context";
import { BTN_FILL, BTN_LINE } from "../../../components/buttonStyles";
import { BackLink } from "../../../components/formParts";
import GuestNotice from "../../../components/GuestNotice";
import MemberOnlyNotice from "../../../components/MemberOnlyNotice";
import SpacedParts from "../../../components/SpacedParts";
import { EmptyState, ErrorState, LoadingState, RetryButton } from "../../../components/StateViews";
import { SPOT_FRAME } from "../../../components/spotListShape";
import { useMemberGate } from "../../../../lib/hooks/useMemberGate";
import { ROUTES } from "../../../../lib/routes";
import { sessionErrorMessage, userFetch } from "../../../../lib/utils/api";
import { AlbumGrid, AlbumMosaic, membersText, type AlbumPhoto } from "../AlbumPhotos";

/**
 * 自分のアルバムの中（`/user/albums/view?id=`、iOS の `OwnAlbumView`）。招待リンクが無くても、期限が切れていても開ける。
 * 読むのは `GET /albums/{id}`（持ち主だけ、新しい順の1頁）。どの写真を見せるかはサーバーが決める
 */

type Page = { album: { id: string; title: string; memberCount: number }; photos: AlbumPhoto[]; next?: string };
const touch = { touchAction: "manipulation" } as const;

function OwnAlbum({ id }: { id: string }) {
    const { locale } = useLocale();
    const en = locale === "en";
    const L = en ? "en" : "ja";
    const gate = useMemberGate(true);
    const [page, setPage] = useState<Page | null>(null);
    /** 読めなかった。`gone` は消された、自分の物ではない（読み直しても変わらないことが多い） */
    const [trouble, setTrouble] = useState<{ gone: boolean; reason: string | null } | null>(null);
    const [more, setMore] = useState<"idle" | "busy" | "failed">("idle");

    const fetchPage = useCallback(async (before?: string): Promise<Page | "gone" | null> => {
        const res = await userFetch(`/albums/${encodeURIComponent(id)}${before ? `?before=${encodeURIComponent(before)}` : ""}`);
        if (res.status === 404) return "gone";
        if (!res.ok) return null;
        const data = await res.json() as Partial<Page>;
        if (!data.album?.id) return null;
        return { album: data.album, photos: Array.isArray(data.photos) ? data.photos : [], next: data.next || undefined };
    }, [id]);

    const load = useCallback(async () => {
        if (!id) { setTrouble({ gone: true, reason: null }); return; }
        try {
            const got = await fetchPage();
            if (got && got !== "gone") { setPage(got); setTrouble(null); setMore("idle"); }
            else setTrouble({ gone: got === "gone", reason: null });
        } catch (e) {
            setTrouble({ gone: false, reason: sessionErrorMessage(e) });
        }
    }, [id, fetchPage]);
    useEffect(() => { if (gate === "ok") void load(); }, [gate, load]);

    const loadMore = async () => {
        if (!page?.next || more === "busy") return;
        setMore("busy");
        try {
            const got = await fetchPage(page.next);
            if (!got || got === "gone") { setMore("failed"); return; }
            // 読んでいる間に足された写真で頁の境目がずれても、同じ写真を2度並べない
            const have = new Set(page.photos.map((p) => p.id));
            setPage({ ...page, photos: [...page.photos, ...got.photos.filter((p) => !have.has(p.id))], next: got.next });
            setMore("idle");
        } catch {
            setMore("failed");
        }
    };

    if (gate === "no-group") return <MemberOnlyNotice locale={locale} kind="album" />;
    const h1 = en ? "Shared album" : "共同アルバム";
    if (gate === "anonymous") {
        return (
            <main className={SPOT_FRAME}>
                <GuestNotice title={h1} locale={locale} message={en ? "Shared albums are for people who are logged in." : "共同アルバムは、ログインした人だけの画面です。"} />
            </main>
        );
    }
    const back = <BackLink href={ROUTES.ALBUMS}>{en ? "Back to shared albums" : "共同アルバムに戻る"}</BackLink>;
    if (!page) {
        return (
            <main className={SPOT_FRAME}>
                {back}
                <h1 className="sr-only">{h1}</h1>
                {trouble ? (
                    <div role="alert">
                        <ErrorState headingLevel={2} locale={L} onRetry={load}
                            title={trouble.gone ? (en ? "Couldn't open the album" : "アルバムを\n開けませんでした") : (en ? "Couldn't load the photos" : "写真を\n読み込めませんでした")}
                            message={trouble.gone
                                ? (en ? "It may have been deleted, or it can't be opened right now.\nPlease try again later." : "削除されたか、いまは開けない状態です。\n時間をおいて、もう一度お試しください。")
                                : trouble.reason ?? undefined} />
                    </div>
                ) : <LoadingState className="mt-4" locale={L} bones={<AlbumBones />} />}
            </main>
        );
    }

    const { album, photos, next } = page;
    const none = photos.length === 0;
    // 写真のある画面の主ボタンは白、無ければ真鍮
    const add = (className: string) => (
        <Link href={`${ROUTES.UPLOAD}?album=${encodeURIComponent(album.id)}`} prefetch={false} style={touch}
              className={`${BTN_FILL} ${className} items-center justify-center gap-2 no-underline text-ink transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${none ? "bg-accent-fill hover:brightness-110" : "bg-primary hover:bg-white/90"}`}>
            <PhotoIcon aria-hidden="true" className="h-5 w-5" />
            {none ? (en ? "Add the first photo" : "最初の写真を足す") : (en ? "Add photos" : "写真を足す")}
        </Link>
    );
    return (
        <main className={`${SPOT_FRAME} lg:pb-[72px]`}>
            {back}
            <div className="lg:hidden"><AlbumMosaic photos={photos} /></div>
            <header className={`flex items-end justify-between gap-6 lg:pt-0 ${none ? "pt-2" : "pt-4"}`}>
                <div className="min-w-0">
                    <p className="m-0 eyebrow text-accent">{en ? "Your album" : "作ったアルバム"}</p>
                    <h1 className="m-0 mt-2 font-serif font-bold text-3xl lg:text-4xl text-white text-balance [overflow-wrap:anywhere] [word-break:auto-phrase]">{album.title || (en ? "Untitled album" : "無題のアルバム")}</h1>
                    {/* 枚数は全部を読めたときだけ（続きがある間に数を出すと、実際より少ない） */}
                    <p className="m-0 mt-2 text-[13px] leading-[18px] text-text-2 tabular-nums">
                        <SpacedParts parts={[membersText(album.memberCount, en), !next && !none && (en ? `${photos.length} ${photos.length === 1 ? "photo" : "photos"}` : `${photos.length}枚`)]} />
                    </p>
                </div>
                {add("hidden lg:inline-flex flex-none")}
            </header>
            {none ? (
                <EmptyState icon={PhotoIcon} headingLevel={2} className="pt-8! pb-6!"
                    title={en ? "No photos yet" : "まだ写真がありません"}
                    message={en ? "Add photos and everyone who joined can see them." : "写真を足すと、参加した人も見られます。"} />
            ) : (
                <section aria-labelledby="album-photos" className="mt-6 lg:mt-10">
                    <h2 id="album-photos" className="m-0 mb-2.5 text-[13px] leading-[18px] font-semibold text-text-2">{en ? "Photos in this album" : "このアルバムの写真"}</h2>
                    <AlbumGrid photos={photos} en={en} wideCols="lg:grid-cols-6" href={ROUTES.PHOTO} />
                    {next && (
                        <div className="mt-6 flex justify-center">
                            {more === "failed" ? <RetryButton onRetry={loadMore} locale={L} /> : (
                                <button type="button" onClick={() => void loadMore()} aria-disabled={more === "busy" || undefined} aria-busy={more === "busy" || undefined} style={touch}
                                        className={`${BTN_LINE} transition hover:bg-white/5 aria-disabled:opacity-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}>
                                    {more === "busy" ? (en ? "Loading" : "読み込み中") : (en ? "Show more" : "もっと見る")}
                                </button>
                            )}
                        </div>
                    )}
                </section>
            )}
            <div className="sticky z-30 mt-6 -mx-4 bg-bg px-4 py-3 sm:-mx-6 sm:px-6 lg:hidden" style={{ bottom: "calc(var(--bottom-bar-h, 84px) + var(--mini-player-h, 0px))" }}>
                {add("flex w-full")}
            </div>
        </main>
    );
}

/** 組み絵、題、格子の骨組み */
function AlbumBones() {
    const bone = "bg-surface-4 rounded";
    return (
        <>
            <div className="-mx-4 h-[300px] bg-surface-4 sm:-mx-6 lg:hidden" />
            <div className={`${bone} mt-4 h-3 w-[104px]`} /><div className={`${bone} mt-3 h-[26px] w-[180px]`} /><div className={`${bone} mt-3 h-3.5 w-20`} />
            <div className="mt-8 grid grid-cols-4 gap-0.5 overflow-hidden rounded-field lg:grid-cols-6 lg:gap-1">
                {Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-square bg-surface-4" />)}
            </div>
        </>
    );
}

function FromUrl() {
    const id = useSearchParams().get("id") ?? "";
    return <OwnAlbum key={id} id={id} />;
}

export default function OwnAlbumPage() {
    // `useSearchParams` は Suspense の中で使う（静的書き出しの前提）。事前描画で焼かれるのはこの fallback
    return (
        <Suspense fallback={(
            <main className={SPOT_FRAME}>
                <BackLink href={ROUTES.ALBUMS}>共同アルバムに戻る</BackLink>
                <h1 className="sr-only">共同アルバム</h1>
                <LoadingState className="mt-4" bones={<AlbumBones />} />
            </main>
        )}>
            <FromUrl />
        </Suspense>
    );
}
