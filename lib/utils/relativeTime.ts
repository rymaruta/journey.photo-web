import { EN_MONTHS } from "./photoDate";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 暦日の差（**転がる24時間ではなく、日付が何回変わったか**）。
 *
 * 🔴 `Math.floor((now - at) / DAY_MS)` だと、**午前0時を回った直後に
 * 「今日」の見出しの下に昨日の夜の通知が並ぶ**。しかも通知の行は時刻だけを
 * 出す（`NotificationsBell` の `fmtTime`）ので、**午前1時に「今日 23:00」＝まだ来ていない
 * 時刻**に見える。見出しを暦日の言葉（今日・昨日）にした以上、判定も
 * 暦日にしないと表示が嘘になる。
 *
 * `Math.round` なのは夏時間のため（23時間・25時間の日がある）。
 */
export function calendarDaysAgo(at: number, now: number): number {
    const a = new Date(at); a.setHours(0, 0, 0, 0);
    const b = new Date(now); b.setHours(0, 0, 0, 0);
    return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}

/**
 * 経った時間「たった今」「12分前」「3時間前」「2日前」（iOS の `NotificationText.elapsed` と同じ）。
 * **「何分前」を作るのはここだけ**（2026-11-30 判断）。`relativeTime` の今日の分と、`timeSince` が使う。
 * 先の時刻（端末の時計がずれている）は0として「たった今」
 */
export function elapsedTime(ms: number, locale: "ja" | "en"): string {
    const en = locale === "en";
    const minutes = Math.floor(Math.max(0, ms) / 60_000);
    if (minutes < 1) return en ? "just now" : "たった今";
    if (minutes < 60) return en ? `${minutes}m ago` : `${minutes}分前`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return en ? `${hours}h ago` : `${hours}時間前`;
    const days = Math.floor(hours / 24);
    return en ? `${days}d ago` : `${days}日前`;
}

/**
 * ストーリーの時刻（ビューアの見出し・見た人・返信）。**転がる時間で数える**——24時間で消えるので、
 * 暦の日をまたいでも「昨日」ではなく「20時間前」（iOS の `StoryPlayback.ago` → `NotificationText.elapsed`）。
 * 2026-11-30 判断: 前は `lib/stories.ts` の `timeAgo` が別に作っていて、英語が「now」「3h」「2d」と iOS と割れていた。
 * 読めない値は空の文字列（何も出さない）
 */
export function timeSince(iso: string, locale: "ja" | "en", now: number = Date.now()): string {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return "";
    return elapsedTime(now - t, locale);
}

/**
 * 「何分前」の書き方（2026-11-30 判断・iOS の `NotificationText.ago` と同じ決まり）。
 *
 *     今日         たった今 / 12分前 / 3時間前
 *     昨日（暦の日） 昨日
 *     6日前まで     3日前
 *     それより前    9月12日（今年）/ 2025年9月12日（英語は September 12 / September 12, 2025）
 *
 * 前の Web のコメントは「今日」「昨日」「34日前」で、iOS（「2時間前」、7日前からは日付）と割れていた。
 * 先の時刻（端末の時計がずれている）は「たった今」。読めない値は空の文字列（何も出さない）
 */
export function relativeTime(iso: string, locale: "ja" | "en", now: number = Date.now()): string {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return "";
    if (t > now) return elapsedTime(0, locale);
    const days = calendarDaysAgo(t, now);
    if (days <= 0) return elapsedTime(now - t, locale);
    return pastDay(t, days, locale, now);
}

/**
 * 昨日より前の書き方（`days` は暦の日の差・1以上）。「昨日」、6日前までは「3日前」、それより前は日付
 * （「9月12日」・去年より前は「2025年9月12日」）。`relativeTime` と、行の時刻を見出しに合わせるお知らせの鈴が使う
 */
export function pastDay(t: number, days: number, locale: "ja" | "en", now: number = Date.now()): string {
    const en = locale === "en";
    if (days <= 1) return en ? "yesterday" : "昨日";
    if (days <= 6) return en ? `${days}d ago` : `${days}日前`;
    const d = new Date(t);
    const sameYear = d.getFullYear() === new Date(now).getFullYear();
    const month = d.getMonth() + 1, day = d.getDate(), year = d.getFullYear();
    if (en) return sameYear ? `${EN_MONTHS[month - 1]} ${day}` : `${EN_MONTHS[month - 1]} ${day}, ${year}`;
    return sameYear ? `${month}月${day}日` : `${year}年${month}月${day}日`;
}
