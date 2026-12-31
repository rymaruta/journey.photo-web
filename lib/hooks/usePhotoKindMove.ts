"use client";

import { useCallback, useRef } from "react";
import type { Photo } from "../data/photos";
import { usablePhotoRows } from "../utils/apiRows";
import { readApiError, sessionErrorMessage, userFetch } from "../utils/api";
import { asDaily, isDaily, type PhotoKind } from "../utils/photoKind";
import { fetchPhotoById } from "../utils/photoById";
import { staticPageState, withStaticPageNotice, STATIC_NOTICE_TOAST_MS } from "../utils/staticPage";
import { useToast } from "./useToast";

/** 「元に戻す」を押せる時間 */
const UNDO_MS = 6000;

/** 一緒に移す写真の id。束ねた投稿は写真すべて、**見ている1枚は最後**（途中で失敗しても、もう一度押せば続きから揃う） */
async function idsToMove(photo: Photo): Promise<string[]> {
    if (!photo.groupId) return [photo.id];
    const res = await userFetch("/user/photos?kind=all");
    const rows = res.ok ? usablePhotoRows<Photo>(await res.json(), "GET /user/photos?kind=all") : null;
    if (!rows) throw new Error("group lookup failed");
    return [...rows.filter((p) => p.groupId === photo.groupId && p.id !== photo.id).map((p) => p.id), photo.id];
}

/** 旅と日常を入れ替える（写真の「…」）。終わると「元に戻す」を出す。`onMoved` には移したあとの写真を渡す */
export function usePhotoKindMove(locale: string, onMoved: (photo: Photo) => void) {
    const { showToast } = useToast();
    const busy = useRef(false);
    const isJa = locale !== "en";

    const move = useCallback(async (photo: Photo, back?: Photo) => {
        if (busy.current) return;
        busy.current = true;
        const to: PhotoKind = isDaily(photo) ? "trip" : "daily";
        const failed = isJa ? "移せませんでした。もう一度お試しください" : "Couldn't move the photo. Please try again.";
        try {
            let stale = false;
            for (const id of await idsToMove(photo)) {
                const res = await userFetch(`/photos/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ kind: to }) });
                if (!res.ok) { showToast(await readApiError(res, failed), "error"); return; }
                stale ||= staticPageState(await res.json().catch(() => null)) === "pending";
            }
            // 旅へ移すと、隠していた題と撮影地が戻る。手元に無いので読み直す（読めなければ、いま見えている分だけ）
            const next = back ?? (to === "daily" ? asDaily(photo)
                : { ...(await fetchPhotoById(photo.id).catch(() => null) ?? photo), kind: undefined });
            onMoved(next);
            const done = back ? (isJa ? "元に戻しました" : "Undone")
                : to === "daily" ? (isJa ? "日常に移しました" : "Moved to Daily") : (isJa ? "旅に移しました" : "Moved to Trips");
            showToast(withStaticPageNotice(done, stale ? "pending" : "fresh", isJa), "success", stale ? STATIC_NOTICE_TOAST_MS : UNDO_MS,
                back ? undefined : { label: isJa ? "元に戻す" : "Undo", onSelect: () => void moveRef.current(next, photo) });
        } catch (e) {
            showToast(sessionErrorMessage(e) ?? failed, "error");
        } finally {
            busy.current = false;
        }
    }, [isJa, showToast, onMoved]);
    const moveRef = useRef(move);
    moveRef.current = move;
    return move;
}
