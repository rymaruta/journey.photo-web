import { EN_MONTHS, splitStoredDate } from "./photoDate";

/**
 * 旅の日付の言い方（旅行プランと、旅行プランへの招待で同じ形）。
 *
 *     1日   「12月24日（木）」
 *     期間  「12月24日（木）〜28日（月）」、月をまたげば「12月30日（水）〜1月3日（日）」
 *
 * **今年でない年は頭に付ける**（省くと、何年の旅か読めない）。帰りの年は、行きと違うときだけ書く。
 * 読めない値は出さない。`Date` は曜日を引くためだけに UTC で使う（見る人の時刻帯で1日ずれない）
 */
type Day = { y: number; m: number; d: number };

const WEEK_JA = "日月火水木金土";
const WEEK_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const weekday = ({ y, m, d }: Day) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** 行き（か1日だけ）は「年月日」、帰りは行きと同じ年と月を省く */
function say(day: Day, from: Day | null, en: boolean, thisYear: number): string {
    const year = from ? day.y !== from.y : day.y !== thisYear;
    if (en) return `${WEEK_EN[weekday(day)]}, ${EN_MONTHS[day.m - 1].slice(0, 3)} ${day.d}${year ? `, ${day.y}` : ""}`;
    const month = !from || year || day.m !== from.m;
    return `${year ? `${day.y}年` : ""}${month ? `${day.m}月` : ""}${day.d}日（${WEEK_JA[weekday(day)]}）`;
}

/** 1日。読めなければ空文字 */
export function tripDayText(value: unknown, en: boolean, thisYear = new Date().getFullYear()): string {
    const day = splitStoredDate(value);
    return day ? say(day, null, en, thisYear) : "";
}

/** 行きと帰り。片方だけならその1日、どちらも無ければ空文字 */
export function tripPeriodText(start: unknown, end: unknown, en: boolean, thisYear = new Date().getFullYear()): string {
    const [s, e] = [splitStoredDate(start), splitStoredDate(end)];
    if (!s || !e) return tripDayText(s ? start : end, en, thisYear);
    if (s.y === e.y && s.m === e.m && s.d === e.d) return say(s, null, en, thisYear);
    return `${say(s, null, en, thisYear)}${en ? " – " : "〜"}${say(e, s, en, thisYear)}`;
}
