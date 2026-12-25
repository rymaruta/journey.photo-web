import { isPlanId, readSharedTrip, isTripMember, type SharedTrip } from "./tripPlans";
import { titleText } from "./dmPhotoQuote";

/**
 * DM の会話に出す「送った旅行プラン」の札（2026-12-25・札 journey.photo-ios#877・`dmPhotoQuote.ts` と同じ作り）。
 * `GET /dm/{id}` が、`tripPlanId` を持つ通にだけ付ける。
 *
 *     { id, state: "live", title, start?, end?, places }   読む人がそのプランの仲間
 *     { id, state: "gone" }                                仲間でない・消えた・読めなかった
 *
 * ## 見せる門は旅行プランと同じ（仲間だけ）
 *
 * **読む人ごとに**、そのプランの仲間かを今の行で確かめる。送った時に仲間でも、外された・抜けた・プランが消えたら
 * `gone`（「まだ在るが、あなたには見せない」を区別して出さない）。**読めなかったら `gone`**（見せない側に倒す）。
 * **仲間にも、か所の名前・メモ・お金は返さない**（題と日付とか所の数だけ。中身はプランの画面で読む）。
 * 新しい表・GSI は作らない（共有プランの本体 `trip#<planId>` を1件ずつ GetItem で読む）。
 */
export type TripPlanQuote =
    | { id: string; state: "live"; title: string; start?: string; end?: string; places: number }
    | { id: string; state: "gone" };

/** 1回の会話の読みで引くプランの数の上限（`PHOTO_QUOTE_MAX` と同じ考え） */
export const TRIP_QUOTE_MAX = 20;
/** 題が空のプランの代わりの題（アプリの画面の言葉） */
export const TRIP_QUOTE_FALLBACK_TITLE = "旅行プラン";
const errName = (e: unknown) => (e as { name?: string })?.name ?? "Error";

/** プランの「か所の数」＝全日の項目の合計 */
export function placeCountOf(row: Pick<SharedTrip, "days">): number {
    return Array.isArray(row.days)
        ? row.days.reduce((n, d) => n + (Array.isArray(d?.items) ? d.items.length : 0), 0)
        : 0;
}

function shape(id: string, row: SharedTrip, viewer: string): TripPlanQuote {
    if (!isTripMember(row, viewer)) return { id, state: "gone" };
    const start = typeof row.startDate === "string" && row.startDate ? row.startDate : undefined;
    const end = typeof row.endDate === "string" && row.endDate ? row.endDate : undefined;
    return {
        id, state: "live", title: titleText(row.title) ?? TRIP_QUOTE_FALLBACK_TITLE,
        ...(start ? { start } : {}), ...(end ? { end } : {}), places: placeCountOf(row),
    };
}

/**
 * `viewer` から見たプランの札を、プラン ID ごとに返す。**投げない**。上限を越えた古いプランは Map に入れない（札なし）。
 * 1件ずつの GetItem（`photoQuotesFor` と同じ）。
 */
export async function tripPlanQuotesFor(viewer: string, planIds: readonly string[]): Promise<Map<string, TripPlanQuote>> {
    const out = new Map<string, TripPlanQuote>();
    const order = new Map<string, true>();
    for (const s of planIds) {
        if (typeof s !== "string" || s.length === 0) continue;
        order.delete(s);
        order.set(s, true);
    }
    const targets = [...order.keys()].slice(-TRIP_QUOTE_MAX);
    await Promise.all(targets.map(async (id) => {
        try {
            // 形の違う ID は読まずに gone（`readSharedTrip` も形を見るが、読みに行かない）
            const row = isPlanId(id) ? await readSharedTrip(id) : null;
            out.set(id, row ? shape(id, row, viewer) : { id, state: "gone" });
        } catch (e) {
            console.error("tripPlanQuotesFor: プランを読めませんでした:", errName(e));
            out.set(id, { id, state: "gone" });
        }
    }));
    return out;
}
