"use client";

// プロフィールの編集の曲の行の「フル尺（YouTube）」（2026-12-16 owner「今のもできるし、フル尺もできる」）。
// YouTube のリンクを貼り、流し始めを「1:12」の形で入れる。下見の再生器の時刻を見て決められる。
// アプリの「フル尺を付ける（YouTube）」と同じ値（`youtubeId`・`youtubeStart`）を持つ

import { useState } from "react";
import {
    parseYoutubeLink, parseTimeInput, youtubeTimeLabel, fullLengthEmbedSrc, youtubeSearchUrl,
} from "../../../lib/utils/songFullLength";

type Props = {
    title: string;
    artist?: string;
    youtubeId?: string;
    youtubeStart?: number;
    locale: string;
    onChange: (id: string | undefined, start: number | undefined) => void;
};

export default function SongFullLengthField({ title, artist, youtubeId, youtubeStart, locale, onChange }: Props) {
    const en = locale === "en";
    const [open, setOpen] = useState(false);
    const [link, setLink] = useState(youtubeId ? `https://youtu.be/${youtubeId}` : "");
    const [startText, setStartText] = useState(youtubeStart ? youtubeTimeLabel(youtubeStart) : "");
    const linkBad = link.trim() !== "" && !parseYoutubeLink(link);
    const startBad = parseTimeInput(startText) === undefined;
    const embed = youtubeId ? fullLengthEmbedSrc(youtubeId, youtubeStart, { autoplay: false }) : null;

    if (!open) {
        return (
            <button
                type="button"
                onClick={() => setOpen(true)}
                aria-expanded={false}
                className="min-h-[44px] -my-2 text-[12px] font-semibold text-accent hover:brightness-110"
            >
                {youtubeId
                    ? (en ? `Full song: ${youtubeStart ? `from ${youtubeTimeLabel(youtubeStart)}` : "from the start"}`
                        : `フル尺: ${youtubeStart ? `${youtubeTimeLabel(youtubeStart)} から` : "頭から"}`)
                    : (en ? "+ Full song (YouTube)" : "＋ フル尺（YouTube）")}
            </button>
        );
    }

    return (
        <div className="space-y-2 pt-1">
            <p className="text-[12px] text-text-2">
                {en ? "Paste the YouTube link to the song. On your page, it plays from the start point you set. The 30-second preview stays as it is."
                    : "曲の YouTube のリンクを貼ってください。ページでは、決めた流し始めから流れます。30秒の試聴はそのまま残ります。"}
            </p>
            <a
                href={youtubeSearchUrl(title, artist)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center text-[12px] font-semibold text-accent hover:brightness-110"
            >
                {en ? "Find this song on YouTube ↗" : "YouTube でこの曲を探す ↗"}
            </a>
            <input
                type="url"
                inputMode="url"
                value={link}
                onChange={(e) => {
                    const text = e.target.value;
                    setLink(text);
                    const parsed = parseYoutubeLink(text);
                    if (parsed) {
                        // 開始位置つきのリンクなら、その位置を流し始めにする
                        const start = parsed.start ?? parseTimeInput(startText) ?? undefined;
                        if (parsed.start) setStartText(youtubeTimeLabel(parsed.start));
                        onChange(parsed.id, start || undefined);
                    } else if (text.trim() === "") {
                        onChange(undefined, undefined);
                    }
                }}
                placeholder={en ? "Paste a YouTube link" : "YouTube のリンクを貼る"}
                aria-label={en ? "YouTube link" : "YouTube のリンク"}
                aria-invalid={linkBad}
                className="w-full rounded-field bg-surface-2 ring-1 ring-line px-3 py-2.5 text-sm text-white placeholder:text-white/40 focus:outline-hidden focus:ring-accent"
            />
            {linkBad && (
                <p className="text-[12px] text-danger" role="alert">
                    {en ? "That isn't a YouTube video link." : "YouTube の動画のリンクではないようです。"}
                </p>
            )}
            {youtubeId && (
                <>
                    <label className="flex items-center gap-2 text-[12px] text-text-2">
                        {en ? "Start at" : "流し始め"}
                        <input
                            type="text"
                            inputMode="numeric"
                            value={startText}
                            onChange={(e) => {
                                setStartText(e.target.value);
                                const sec = parseTimeInput(e.target.value);
                                if (sec !== undefined) onChange(youtubeId, sec || undefined);
                            }}
                            placeholder="1:12"
                            aria-invalid={startBad}
                            className="w-24 rounded-field bg-surface-2 ring-1 ring-line px-2.5 py-2 text-sm text-white tabular-nums placeholder:text-white/40 focus:outline-hidden focus:ring-accent"
                        />
                        <span className="text-text-3">{en ? "Empty starts from the top" : "空なら頭から"}</span>
                    </label>
                    {startBad && (
                        <p className="text-[12px] text-danger" role="alert">
                            {en ? "Enter a time like 1:12." : "「1:12」のように入れてください。"}
                        </p>
                    )}
                    {embed && (
                        <div className="relative w-full overflow-hidden rounded-lg bg-black" style={{ aspectRatio: "16 / 9" }}>
                            <iframe
                                key={embed}
                                src={embed}
                                title={en ? `${title} on YouTube` : `${title}（YouTube）`}
                                className="absolute inset-0 w-full h-full"
                                allow="autoplay; encrypted-media; picture-in-picture"
                                allowFullScreen
                                referrerPolicy="strict-origin-when-cross-origin"
                            />
                        </div>
                    )}
                    <button
                        type="button"
                        onClick={() => { setLink(""); setStartText(""); onChange(undefined, undefined); }}
                        className="min-h-[44px] text-[12px] font-semibold text-danger"
                    >
                        {en ? "Remove full song" : "フル尺を外す"}
                    </button>
                </>
            )}
        </div>
    );
}
