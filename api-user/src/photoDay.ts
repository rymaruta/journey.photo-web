import { jstDate } from "./tripAiKeys";
import type { Photo } from "./types";

/**
 * 写真の「撮った日」（2026-12-14 に `camper.ts` から移した）。
 *
 * **台帳の JSON を読まない葉のファイルに置く。** `camper.ts` は撮影スポットと行事の JSON、`badges.ts` は
 * バッジの台帳（約170KB）を読み込むので、日付が欲しいだけの関数（旅行プランの共有 `tripShare.ts`）が
 * そこから取ると、Lambda の束に台帳まで乗る。
 */

/** 撮影日（その土地の時計の YYYY-MM-DD）。EXIF の撮影日時 → 写真の日付。読めなければ null */
export function shotDayOf(p: Photo): string | null {
    for (const raw of [p.exif?.dateTimeOriginal, p.date]) {
        if (typeof raw !== "string") continue;
        const m = /^(\d{4})[-:/](\d{2})[-:/](\d{2})/.exec(raw.trim());
        if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[3]) >= 1 && Number(m[3]) <= 31) return `${m[1]}-${m[2]}-${m[3]}`;
    }
    return null;
}

/**
 * その写真の日（YYYY-MM-DD）。**撮影日を先に見て**、無ければ投稿した日（日本時間の暦日）。
 * どちらも読めなければ null。
 *
 * 投稿日で代わりにするのは、EXIF を消す編集アプリを通した写真も、旅の間に上げたものなら拾うため
 * （「みんなの一冊」・`tripShare.ts` の `bookPhotos`）。旅の一冊の棚（`lib/utils/tripBook.ts`）は
 * 日付だけで旅を作るので撮影日の無い写真を入れないが、こちらは日付をプランが決めている
 */
export function photoDayOf(p: Photo): string | null {
    const shot = shotDayOf(p);
    if (shot) return shot;
    if (typeof p.createdAt !== "string") return null;
    const ms = Date.parse(p.createdAt);
    return Number.isFinite(ms) ? jstDate(ms) : null;
}
