import type { Photo } from "../data/photos";
import { shortPlace } from "./editorialLayout";

/**
 * **ホームの「今週の5枚」**（2026-12-16・デザインの板 頁27 の 27c・ひゃんさん「おすすめどおり」）。
 *
 * 選び方（頁27 の問い4の答え）:
 *   - **運営が選ぶ。** 管理者が写真に付ける「おすすめ」の印（`featured`）のうち、**この7日に付けたもの**。
 *     付けた時刻は `featuredAt` で見る。`updatedAt` は使わない（持ち主が説明を直すだけでも新しくなり、
 *     何か月も前の印の写真が「運営が選びました」で出てしまう）。
 *     前の週に付けた印が残っていても「今週」とは言わない（`featured.ts` の「多くの週で嘘になる」への答え）
 *   - **選ばれていない週は、いいねの多い公開の写真から自動で選ぶ。** いいねが 0 の写真は選ばない
 *     （0 ばかりだと新着の並びの焼き直しになる）。この形のときは見出しを「みんなに人気の」にして、
 *     運営が選んだとは言わない
 *   - 運営が選んだ枚数が5枚に届かないときは、いいねの多い写真で足す（見出しの下で「運営が選んだ N 枚と、いいねの多い写真」と分ける）
 *   - **同じ人、同じ場所を重ねない**（場所は観光スポットの印があればそれ、無ければ撮影地の頭）
 *   - 公開の写真だけ（`published === false` は出さない）
 */
export const WEEKLY_PICKS_MAX = 5;
/** これより少なければ節ごと出さない（1枚と4つの小さな枠の形が崩れる） */
export const WEEKLY_PICKS_MIN = 3;
/** 「今週」の幅 */
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export type WeeklyPicks = {
    /** `hand` 全部を運営が選んだ／`mixed` 運営が選んだ写真といいねの多い写真／`auto` いいねの多い写真だけ */
    mode: "hand" | "mixed" | "auto";
    photos: Photo[];
    /** 運営が選んだ枚数（`photos` の先頭から） */
    handCount: number;
};

function timeOf(s: string | undefined): number {
    const t = s ? Date.parse(s) : NaN;
    return Number.isFinite(t) ? t : 0;
}

/** 同じ場所かを見る鍵（観光スポットの印 → 撮影地の頭）。どちらも無ければ鍵なし（重なりを見ない） */
function placeKey(p: Photo): string {
    if (p.spotId) return `spot:${p.spotId}`;
    const place = shortPlace(p.location);
    return place ? `place:${place}` : "";
}

/** 運営がこの7日に「おすすめ」の印を付けた写真か（`featuredAt` で見る） */
export function pickedThisWeek(p: Photo, now: number): boolean {
    if (p.featured !== true) return false;
    const t = timeOf(p.featuredAt);
    return t > 0 && t <= now && now - t < WEEK_MS;
}

function personKey(p: Photo): string {
    return p.userId ?? p.uploadedBy ?? "";
}

export function weeklyPicks(photos: readonly Photo[] | null | undefined, now: number): WeeklyPicks | null {
    const visible = (photos ?? []).filter((p) => p && p.published !== false);
    const people = new Set<string>();
    const places = new Set<string>();
    const out: Photo[] = [];
    const take = (p: Photo): boolean => {
        if (out.length >= WEEKLY_PICKS_MAX || out.includes(p)) return false;
        const who = personKey(p);
        const where = placeKey(p);
        if ((who && people.has(who)) || (where && places.has(where))) return false;
        if (who) people.add(who);
        if (where) places.add(where);
        out.push(p);
        return true;
    };

    const hand = visible
        .filter((p) => pickedThisWeek(p, now))
        .sort((a, b) => timeOf(b.featuredAt) - timeOf(a.featuredAt) || a.id.localeCompare(b.id));
    for (const p of hand) take(p);
    const handCount = out.length;

    const auto = visible
        .filter((p) => (p.likes ?? 0) > 0)
        .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0) || timeOf(b.createdAt) - timeOf(a.createdAt) || a.id.localeCompare(b.id));
    for (const p of auto) take(p);

    if (out.length < WEEKLY_PICKS_MIN) return null;
    const mode = handCount === 0 ? "auto" : handCount === out.length ? "hand" : "mixed";
    return { mode, photos: out, handCount };
}

/**
 * 最初の画面に大きく出した写真を「今週の5枚」から外す（同じ写真を続けて2度見せない）。
 *
 * 外したときは `heroIncluded: true` にして、見出しの枚数は外す前の数のまま数える
 * （「今週の5枚」のうち1枚は、いちばん上の大きな写真という扱い。下の説明の文で伝える）。
 * 外して残りが `WEEKLY_PICKS_MIN` に満たないときは節ごと出さない（大きく1枚と小さな1枠だけの形にしない）
 */
export type ShownWeeklyPicks = WeeklyPicks & { heroIncluded: boolean; total: number };

export function picksWithoutHero(picks: WeeklyPicks | null, heroId: string | null | undefined): ShownWeeklyPicks | null {
    if (!picks) return null;
    const total = picks.photos.length;
    if (!heroId || !picks.photos.some((p) => p.id === heroId)) return { ...picks, heroIncluded: false, total };
    const photos = picks.photos.filter((p) => p.id !== heroId);
    if (photos.length < WEEKLY_PICKS_MIN) return null;
    // `mode` と `handCount` は外す前のまま（説明の文は大きな写真も入れた5枚について言う）
    return { mode: picks.mode, photos, handCount: picks.handCount, heroIncluded: true, total };
}
