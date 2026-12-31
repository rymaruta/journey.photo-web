import type { Photo } from "../data/photos";
import { prefectureByName } from "../data/prefectures";
import { PREFECTURES } from "./placeParts";

/** 写真の頁の「〇〇さんのほかの写真」の下の1行の値（iOS の `AuthorMorePhotos.Shelf`） */
export type AuthorShelf = {
    /** この人の公開写真の枚数（開いている写真も含む） */
    total: number;
    /** 多い順に2つまでの都道府県 */
    places: string[];
    /** 2つのほかにも撮った所がある（3つ目の県、県の読めない写真） */
    more: boolean;
};

export function authorShelf(photo: Photo, all: Photo[]): AuthorShelf | null {
    if (!photo.userId) return null;
    const theirs = all.filter((p) => p.userId === photo.userId && p.published !== false && !!p.src);
    const total = theirs.length + (theirs.some((p) => p.id === photo.id) ? 0 : 1);
    const counts = new Map<string, number>();
    let placed = 0;
    for (const p of theirs) {
        // 正式名だけを見る（「京都」だけの字は東京都と区別できない）
        const pref = PREFECTURES.find((name) => typeof p.location === "string" && p.location.includes(name));
        if (!pref) continue;
        placed += 1;
        counts.set(pref, (counts.get(pref) ?? 0) + 1);
    }
    // 同じ数なら先に出た順（`sort` は安定）
    const names = [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
    return { total, places: names.slice(0, 2), more: names.length > 2 || placed < total };
}

/** 「香川県、愛媛県などで 42枚」（英語は県名も英語）。県が読めなければ枚数だけ */
export function authorShelfText({ total, places, more }: AuthorShelf, locale: "ja" | "en"): string {
    const en = locale === "en";
    const count = en ? (total === 1 ? "1 photo" : `${total.toLocaleString()} photos`) : `${total.toLocaleString()}枚`;
    if (places.length === 0) return count;
    if (en) return `${count} in ${places.map((p) => prefectureByName(p)?.nameEn ?? p).join(", ")}${more ? " and more" : ""}`;
    return `${places.join("、")}${more ? "など" : ""}で ${count}`;
}
