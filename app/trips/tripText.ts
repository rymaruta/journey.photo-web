import type { TripDay, TripPlan } from "../../lib/hooks/useTripPlans";
import type { Trip } from "../../lib/utils/tripBook";
import { ymdToDay } from "../../lib/utils/tripBook";

/** 旅行プランの一覧と日程の、画面に依らない部分（iOS の `TripPlanText`・`TripPlanEdit`・`TripDraft` と同じ決まり） */

/** 「出発までN日」を出す日数（iOS の `departureWindowDays`） */
export const DEPARTURE_WINDOW_DAYS = 14;
/** 日付から決める日の数の上限（iOS の `TripPlanService.daysMax`） */
export const DAYS_MAX = 60;
/** 1日に置ける数の上限。超えた分はサーバーが黙って落とす（`TRIP_ITEMS_PER_DAY_MAX`） */
export const ITEMS_PER_DAY_MAX = 20;

const dayNumber = (ymd: string | undefined) => (ymd ? ymdToDay(ymd) : null);

/** 今日（見ている端末の暦） */
export function localToday(now = new Date()): string {
    const two = (n: number) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** 旅から帰ったか。帰着の日（無ければ出発の日）が今日より前。日付の無いプランは、帰ったとは言わない */
export function isBackHome(plan: Pick<TripPlan, "startDate" | "endDate">, today: string): boolean {
    const last = dayNumber(plan.endDate) ?? dayNumber(plan.startDate);
    const now = dayNumber(today);
    return last !== null && now !== null && last < now;
}

/** 札の眉。出発が今日から14日以内のときだけ */
export function departureText(plan: Pick<TripPlan, "startDate">, today: string, en: boolean): string | null {
    const start = dayNumber(plan.startDate);
    const now = dayNumber(today);
    if (start === null || now === null) return null;
    const left = start - now;
    if (left < 0 || left > DEPARTURE_WINDOW_DAYS) return null;
    if (left === 0) return en ? "Leaving today" : "今日出発";
    return en ? `${left} ${left === 1 ? "day" : "days"} to go` : `出発まで${left}日`;
}

/** 帰った旅に当たる一冊。期間がいちばん長く重なる物、同じなら終わりが新しい方。日付の無いプランには無い */
export function bookOf(plan: Pick<TripPlan, "startDate" | "endDate">, shelf: readonly Trip[]): Trip | null {
    const start = dayNumber(plan.startDate) ?? dayNumber(plan.endDate);
    const end = dayNumber(plan.endDate) ?? start;
    if (start === null || end === null) return null;
    let best: { trip: Trip; days: number } | null = null;
    for (const trip of shelf) {
        const days = Math.min(end, trip.end) - Math.max(start, trip.start) + 1;
        if (days <= 0) continue;
        if (!best || days > best.days || (days === best.days && trip.end > best.trip.end)) best = { trip, days };
    }
    return best?.trip ?? null;
}

/** 出発から帰着までの日数。どちらかが無い、逆さなら null */
function dayCount(start: string, end: string): number | null {
    const [s, e] = [dayNumber(start), dayNumber(end)];
    return s === null || e === null || e < s ? null : Math.min(e - s + 1, DAYS_MAX);
}

/** 「1泊2日」「日帰り」。帰着が無ければ出発の1日。出せなければ空文字 */
export function stayText(start: string, end: string, en: boolean): string {
    const days = dayCount(start, end || start);
    if (days === null) return "";
    if (days === 1) return en ? "Day trip" : "日帰り";
    return en ? `${days - 1} ${days === 2 ? "night" : "nights"}, ${days} days` : `${days - 1}泊${days}日`;
}

/** 日付を決めた後の日程。足りなければ空の日を足し、多ければ後ろの空の日だけ落とす（場所のある日は残す） */
export function fitDays(days: readonly TripDay[], start: string, end: string): TripDay[] {
    const count = dayCount(start, end);
    const out = [...days];
    if (count === null) return out;
    while (out.length < count) out.push({ items: [] });
    while (out.length > count && out[out.length - 1].items.length === 0) out.pop();
    return out;
}

/** 場所を移せる日（いっぱいの日は外す） */
export const moveTargets = (days: readonly TripDay[], from: number): number[] =>
    days.flatMap((d, i) => (i !== from && d.items.length < ITEMS_PER_DAY_MAX ? [i] : []));

/** 場所を別の日の終わりへ移す */
export function moveToDay(days: readonly TripDay[], from: number, index: number, to: number): TripDay[] {
    const item = days[from]?.items[index];
    if (!item || !days[to] || from === to) return [...days];
    return days.map((d, i) => (i === from
        ? { ...d, items: d.items.filter((_, k) => k !== index) }
        : i === to ? { ...d, items: [...d.items, item] } : d));
}
