import type { Photo } from "../data/photos";
import { getCurrentSession } from "../auth/session";
import { usablePhotoRows } from "./apiRows";
import { publicFetch, userFetch } from "./api";

/**
 * 写真1枚を id で読む（静的な一覧に無い日常の写真のため）。ログインしていれば公開範囲を絞った物も見られる口、
 * していなければ公開の口。見せられない、無いは `null`。通信の失敗は投げる（「無い」と混ぜない）
 */
export async function fetchPhotoById(id: string, signal?: AbortSignal): Promise<Photo | null> {
    const path = encodeURIComponent(id);
    const res = await getCurrentSession()
        ? await userFetch(`/user/photos/${path}`, { signal })
        : await publicFetch(`/photos/${path}`, { signal, cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GET photo ${res.status}`);
    return usablePhotoRows<Photo>([await res.json()], "GET /photos/<id>")?.[0] ?? null;
}
