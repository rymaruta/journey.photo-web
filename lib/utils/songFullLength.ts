// マイページの曲の「フル尺」（YouTube・2026-12-16 owner「曲は30秒の中からじゃなくフル尺の中から選べるように」
// 「今のもできるし、フル尺もできる」）。アプリの `YouTubeLink.swift` と同じ決まり。
//
// - 動画はリンクを貼って付ける（YouTube の API の鍵は使わない）
// - 流すのは見える埋め込みの再生器（YouTube の決まり: 音だけにしない・広告をそのまま出す）
// - ID と流し始めの確かめはサーバーと同じ関数（`mediaHosts.ts` の `safeYoutubeId`・`safeYoutubeStart`）

import { safeYoutubeId, safeYoutubeStart } from "./mediaHosts";

const HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"]);

/** `t=` の値（「95」「95s」「1m35s」「1h2m3s」）を秒に */
export function youtubeSeconds(value: string): number | undefined {
    const v = value.trim().toLowerCase();
    if (/^\d+(\.\d+)?s?$/.test(v)) return Number(v.replace(/s$/, ""));
    const m = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    if (!m || (!m[1] && !m[2] && !m[3])) return undefined;
    return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

/**
 * 貼った文から動画の ID と流し始めを読む。YouTube と YouTube Music のリンクだけ
 * （`youtu.be/ID`・`watch?v=ID`・`/shorts/ID`・`/embed/ID`・`/live/ID`）。共有の文に混ざっていても拾う
 */
export function parseYoutubeLink(text: string): { id: string; start?: number } | null {
    for (const word of (text ?? "").split(/\s+/)) {
        if (!/youtu/i.test(word)) continue;
        let u: URL;
        try { u = new URL(/^https?:\/\//i.test(word) ? word : `https://${word}`); } catch { continue; }
        const host = u.hostname.toLowerCase();
        const path = u.pathname.split("/").filter(Boolean);
        let raw: string | undefined;
        if (host === "youtu.be" || host === "www.youtu.be") raw = path[0];
        else if (HOSTS.has(host)) {
            if (path[0] === "watch") raw = u.searchParams.get("v") ?? undefined;
            else if (path.length >= 2 && ["shorts", "embed", "live", "v"].includes(path[0])) raw = path[1];
        }
        const id = safeYoutubeId(raw);
        if (!id) continue;
        const t = u.searchParams.get("t") ?? u.searchParams.get("start");
        const start = t ? safeYoutubeStart(youtubeSeconds(t)) : undefined;
        return start ? { id, start } : { id };
    }
    return null;
}

/** 「1:12」「1:02:03」 */
export function youtubeTimeLabel(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    const mm = String(Math.floor((s % 3600) / 60)).padStart(s >= 3600 ? 2 : 1, "0");
    const ss = String(s % 60).padStart(2, "0");
    return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 入力の「1:12」「72」「1:02:03」を秒に。読めなければ undefined（空は 0＝頭から） */
export function parseTimeInput(raw: string): number | undefined {
    const v = (raw ?? "").trim();
    if (v === "") return 0;
    if (/^\d+$/.test(v)) return Number(v);
    const m = v.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    if (!m) return undefined;
    if (Number(m[3]) >= 60 || (m[1] !== undefined && Number(m[2]) >= 60)) return undefined;
    return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/**
 * 埋め込みの再生器の URL（流し始めつき・iPhone で全画面にしない）。
 * 見る人が「フル尺」を押して開くときは自動で流す。編集の下見では流さない（`autoplay: false`）
 */
export function fullLengthEmbedSrc(id: string, start?: number, { autoplay = true }: { autoplay?: boolean } = {}): string | null {
    const safe = safeYoutubeId(id);
    if (!safe) return null;
    const params = new URLSearchParams({ autoplay: autoplay ? "1" : "0", playsinline: "1", rel: "0" });
    const s = safeYoutubeStart(start);
    if (s) params.set("start", String(s));
    return `https://www.youtube.com/embed/${safe}?${params.toString()}`;
}

/** YouTube で開く URL（流し始めつき） */
export function youtubeWatchUrl(id: string, start?: number): string | null {
    const safe = safeYoutubeId(id);
    if (!safe) return null;
    const s = safeYoutubeStart(start);
    return `https://www.youtube.com/watch?v=${safe}${s ? `&t=${s}s` : ""}`;
}

/** 曲名と歌手名で YouTube を探す URL */
export function youtubeSearchUrl(title: string, artist?: string): string {
    const q = [title, artist ?? ""].map((x) => x.trim()).filter(Boolean).join(" ");
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
}
