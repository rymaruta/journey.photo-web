import type { Photo } from "../data/photos";
import { usablePhotoRows } from "./apiRows";
import { publicFetch, userFetch } from "./api";
import { isDaily } from "./photoKind";

export type DailyPage = { items: Photo[]; nextCursor: string | null };
export const NO_DAILY: DailyPage = { items: [], nextCursor: null };
const LIMIT = 60;

async function readPage(path: string, cursor: string | null, signal?: AbortSignal): Promise<DailyPage> {
    const res = await userFetch(`${path}?limit=${LIMIT}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { signal });
    if (!res.ok) throw new Error(`GET ${path} ${res.status}`);
    const body = await res.json() as { items?: unknown; nextCursor?: unknown };
    return {
        items: (usablePhotoRows<Photo>(body.items, `GET ${path}`) ?? []).filter(isDaily),
        nextCursor: typeof body.nextCursor === "string" ? body.nextCursor : null,
    };
}

/** ホームの「日常」（自分とフォロー中の人）。空なのに続きがある回があるので、1枚出るか終わるまで読む（回数は切る） */
export async function fetchDailyFeed(cursor: string | null, signal?: AbortSignal): Promise<DailyPage> {
    let page = await readPage("/feed/daily", cursor, signal);
    for (let i = 0; i < 4 && page.items.length === 0 && page.nextCursor; i++) {
        page = await readPage("/feed/daily", page.nextCursor, signal);
    }
    return page;
}

/** ある人の日常。ログインしていなければ、全体に公開した物だけの口（頁なし） */
export async function fetchDailyOf(userId: string, signedIn: boolean, cursor: string | null, signal?: AbortSignal): Promise<DailyPage> {
    const id = encodeURIComponent(userId);
    if (signedIn) return readPage(`/user/daily/${id}`, cursor, signal);
    const res = await publicFetch(`/photos?userId=${id}&kind=daily`, { signal, cache: "no-store" });
    if (!res.ok) throw new Error(`GET daily ${res.status}`);
    // **日常の印の無い行は捨てる**——`kind` を知らない古いサーバーは旅を返す
    return { items: (usablePhotoRows<Photo>(await res.json(), "GET /photos?kind=daily") ?? []).filter(isDaily), nextCursor: null };
}
