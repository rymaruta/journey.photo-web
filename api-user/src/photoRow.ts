/** 公開中の写真の行か（下書き・ストーリー・画像の無い行・無い行は違う）。**見せる範囲（`audience`）は見ない** */
export const isLivePhoto = <T extends { src?: unknown; published?: unknown; story?: unknown }>(row: T | null | undefined): row is T =>
    !!row?.src && row.published !== false && row.story !== true;

/** 写真の持ち主。**古い行は `uploadedBy` だけを持つ**。どちらも無ければ undefined */
export function ownerIdOf(row: { userId?: unknown; uploadedBy?: unknown } | null | undefined): string | undefined {
    const id = row?.userId ?? row?.uploadedBy;
    return id ? String(id) : undefined;
}

/** 写真の ID として受ける形（`saves.ts`・`likes.ts` と同じ: 1〜128 字・行の種類の区切り `#` を含まない） */
export const isPhotoId = (x: unknown): x is string =>
    typeof x === "string" && x.length > 0 && x.length <= 128 && !x.includes("#");
