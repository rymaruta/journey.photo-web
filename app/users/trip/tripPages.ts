import { getLocalizedParagraphs } from "../../../lib/data/photos";
import { exifSettingsParts } from "../../../lib/utils/exifDisplay";
import { photoOwnTitle } from "../../../lib/utils/photoTitle";
import type { Trip, TripPhoto } from "../../../lib/utils/tripBook";

/** 旅の一冊の頁の組み方（iOS の `TripBookReading`、`TripStyle.pageMeta`、`TripBook.word` と同じ決まり） */

/** これより縦長（幅÷高さ）なら、2枚並びの候補 */
const PORTRAIT_RATIO = 0.9;

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** 旅のひとこと。旅の写真から上げた一冊で、**説明を持つ写真が1枚だけ**のときのその説明 */
export function bookWord(trip: Pick<Trip, "groupId" | "photos">, lang: "ja" | "en"): { photoId: string; text: string } | null {
    if (!trip.groupId) return null;
    const told = trip.photos.flatMap((p) => {
        const body = getLocalizedParagraphs(p.description, lang).join("\n");
        return body ? [{ photoId: p.id, text: body }] : [];
    });
    return told.length === 1 ? told[0] : null;
}

/** 段の頭（その日の地名）と違う撮影地。同じか無ければ null */
export function extraPlace(photo: TripPhoto, dayPlace: string): string | null {
    const place = text(photo.location);
    return place && place !== dayPlace.trim() ? place : null;
}

/** 撮影時刻（「07:12」）。撮影日と EXIF の日が食い違えば出さない */
export function pageTime(photo: TripPhoto): string | null {
    const m = /^(\d{4})[-:](\d{2})[-:](\d{2})[T ](\d{2}):(\d{2})/.exec(text(photo.exif?.dateTimeOriginal));
    if (!m) return null;
    const day = text(photo.date).slice(0, 10);
    return !day || day === `${m[1]}-${m[2]}-${m[3]}` ? `${m[4]}:${m[5]}` : null;
}

/** 写真の下の1行（「07:12」「24mm」「f/8」）。持っているものだけ */
export function pageMeta(photo: TripPhoto): string[] {
    const time = pageTime(photo);
    return [
        ...(time ? [time] : []),
        ...(exifSettingsParts({ focalLength: photo.exif?.focalLength, aperture: photo.exif?.aperture }) ?? []),
    ];
}

const pairable = (p: TripPhoto, dayPlace: string): boolean => {
    const ratio = p.width && p.height ? p.width / p.height : p.aspectRatio;
    return !!ratio && ratio < PORTRAIT_RATIO
        && !photoOwnTitle(p, "ja") && getLocalizedParagraphs(p.description, "ja").length === 0
        && !p.song && !p.songYoutubeUrl && !extraPlace(p, dayPlace);
};

/** 日の中の並び。題も文も無い縦長が2枚続く所だけ2枚。2枚並びは続けて1段まで（格子に見せない） */
export function pageSlots(photos: readonly TripPhoto[], dayPlace: string): TripPhoto[][] {
    const out: TripPhoto[][] = [];
    for (let i = 0; i < photos.length;) {
        const pair = out[out.length - 1]?.length !== 2 && i + 1 < photos.length
            && pairable(photos[i], dayPlace) && pairable(photos[i + 1], dayPlace);
        out.push(photos.slice(i, i + (pair ? 2 : 1)));
        i += pair ? 2 : 1;
    }
    return out;
}

/** 棚の前と次の一冊。撮った順の前後 */
export function neighbors(trip: Trip, shelf: readonly Trip[]): { previous: Trip | null; next: Trip | null } {
    const order = [...shelf].sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const i = order.findIndex((t) => t.id === trip.id);
    return i < 0 ? { previous: null, next: null } : { previous: order[i - 1] ?? null, next: order[i + 1] ?? null };
}
