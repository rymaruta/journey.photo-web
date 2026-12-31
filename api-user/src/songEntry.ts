import { safeSongArtworkUrl, safeSongPreviewUrl, safeSongStartSec, safeSongTrackUrl } from "./mediaHosts";
import { truncate } from "./sanitize";

/**
 * アプリの検索で選んだ曲を、保存してよい形にする。題名と、許したホストの試聴（`previewUrl`）が無ければ undefined。
 * ホストまで見るのは、任意の URL を入れさせると、見た人の IP や時刻を集められるため
 */
export function parseSong(raw: unknown) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const o = raw as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === "string" ? truncate(v.trim(), 200) : "");
    const title = text(o.title);
    const previewUrl = safeSongPreviewUrl(o.previewUrl);
    if (!title || !previewUrl) return undefined;
    const artist = text(o.artist);
    const artwork = safeSongArtworkUrl(o.artwork);
    const trackUrl = safeSongTrackUrl(o.trackUrl);
    // 「好きな部分」＝30秒の試聴の中で鳴らし始める位置
    const startSec = safeSongStartSec(o.startSec);
    return {
        title,
        previewUrl,
        ...(artist ? { artist } : {}),
        ...(artwork ? { artwork } : {}),
        ...(trackUrl ? { trackUrl } : {}),
        ...(startSec ? { startSec } : {}),
    };
}
