"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PhotoIcon } from "@heroicons/react/24/outline";
import type { Photo } from "../../lib/data/photos";
import { fetchPhotoById } from "../../lib/utils/photoById";
import { isDaily } from "../../lib/utils/photoKind";
import { hasPhotoPage, ROUTES } from "../../lib/routes";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { useLocale } from "../i18n/context";
import PhotoPageClient from "../photo/[id]/PhotoPageClient";

const SHELL = "p-4 sm:p-6 md:p-8 min-h-screen text-white bg-bg max-w-5xl mx-auto w-full";

/**
 * 日常の写真1枚（`/daily?id=<写真ID>`）。静的には作らないので、開いたときに読む。
 * 入口は人のページとホームの「日常」、いいねと保存の一覧、`/?photo=`（知らせ、DM、共有のリンク）
 */
function DailyPhoto() {
    const { locale } = useLocale();
    const isJa = locale !== "en";
    const id = useSearchParams().get("id") ?? "";
    const [photo, setPhoto] = useState<Photo | null | undefined>(undefined);
    const [failed, setFailed] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        setPhoto(undefined);
        setFailed(false);
        (id ? fetchPhotoById(id, controller.signal) : Promise.resolve(null)).then((p) => {
            if (controller.signal.aborted) return;
            // 旅へ戻した写真は、いつもの頁へ
            if (p && !isDaily(p) && hasPhotoPage(id)) { window.location.replace(ROUTES.PHOTO(id)); return; }
            setPhoto(p);
        }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => controller.abort();
    }, [id, reloadKey]);

    if (photo) return <PhotoPageClient key={photo.id} photoId={photo.id} initialPhoto={photo} single />;
    return (
        <main className={SHELL}>
            {photo === undefined && !failed && <h1 className="sr-only">{isJa ? "写真" : "Photo"}</h1>}
            {failed ? (
                <ErrorState className="min-h-[60vh]" headingLevel={1} locale={isJa ? "ja" : "en"}
                    title={isJa ? "写真を読み込めませんでした" : "Couldn't load the photo"}
                    message={isJa ? "通信を確かめて、もう一度お試しください。" : "Check your connection and try again."}
                    onRetry={() => setReloadKey((k) => k + 1)} />
            ) : photo === null ? (
                <EmptyState className="min-h-[60vh]" icon={PhotoIcon} testId="daily-missing" headingLevel={1}
                    title={isJa ? "写真が見つかりません" : "Photo not found"}
                    message={isJa ? "消されたか、見られる人が限られている写真です。" : "It may have been removed or shared with fewer people."}
                    action={{ label: isJa ? "ホームに戻る" : "Back to home", href: ROUTES.HOME }} />
            ) : <LoadingState kind="photo" className="min-h-[60vh]" locale={isJa ? "ja" : "en"} />}
        </main>
    );
}

export default function DailyPage() {
    return (
        <Suspense fallback={
            // 事前に描かれて HTML に残るのはこの形（`/users` と同じ）
            <main className={SHELL}><h1 className="sr-only">写真</h1><LoadingState kind="photo" className="min-h-[60vh]" /></main>
        }>
            <DailyPhoto />
        </Suspense>
    );
}
