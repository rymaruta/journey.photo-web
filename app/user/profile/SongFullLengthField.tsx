"use client";

// プロフィールの編集の曲の行の「1曲まるごと流す（YouTube）」（2026-12-16 owner「今のもできるし、フル尺もできる」）。
// YouTube のリンクを貼り、流し始めを「1:12」の形で入れる。下見の再生器の時刻を見て決められる。
// アプリの同じ設定と同じ値（`youtubeId`・`youtubeStart`）を持つ

import { useId, useState } from "react";
import { ArrowTopRightOnSquareIcon, ChevronDownIcon, ChevronUpIcon, PlusIcon } from "@heroicons/react/24/outline";
import {
    parseYoutubeLink, parseTimeInput, youtubeTimeLabel, fullLengthEmbedSrc, youtubeSearchUrl,
} from "../../../lib/utils/songFullLength";

const TEXT_BTN = "inline-flex min-h-[44px] items-center gap-1 rounded-sm text-sm font-semibold focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
/** 札の中の欄（地は札より暗い `surface`）。16px なので iPhone で拡大されない */
const FIELD = "w-full min-h-[48px] rounded-field bg-surface px-[14px] text-[16px] text-white ring-1 ring-inset ring-line-strong placeholder:text-text-3 focus:outline-hidden focus:ring-2 focus:ring-accent";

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

    const panelId = useId();
    const Chevron = open ? ChevronUpIcon : ChevronDownIcon;

    return (
        <div className="pl-5">
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                aria-controls={open ? panelId : undefined}
                className={`${TEXT_BTN} -mt-1 mb-1 text-left text-accent hover:text-accent-strong`}
            >
                {youtubeId ? (
                    <>
                        <span className="tabular-nums">{en
                            ? `Full song: ${youtubeStart ? `from ${youtubeTimeLabel(youtubeStart)}` : "from the start"}`
                            : `1曲まるごと: ${youtubeStart ? `${youtubeTimeLabel(youtubeStart)} から` : "頭から"}`}</span>
                        <Chevron aria-hidden="true" className="h-4 w-4 flex-shrink-0" />
                    </>
                ) : (
                    <>
                        {open ? <ChevronUpIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0" /> : <PlusIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0" />}
                        {en ? "Play the full song (add a YouTube link)" : "1曲まるごと流す（YouTube のリンクを足す）"}
                    </>
                )}
            </button>
            {open && (
                <div id={panelId} className="mb-2 rounded-xl bg-surface-2 p-3">
                    <p className="m-0 text-sm font-semibold">{en ? "Play the full song (YouTube)" : "1曲まるごと流す（YouTube）"}</p>
                    <p className="m-0 mt-1 text-xs text-text-3">
                        {en ? "Paste the YouTube link to the song. On your profile, it plays from the start point you set. The 30-second preview stays as it is."
                            : "曲の YouTube のリンクを貼ってください。プロフィールでは、決めた流し始めから流れます。30秒の試聴はそのまま残ります。"}
                    </p>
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
                        className={`${FIELD} mt-3`}
                    />
                    {linkBad && (
                        <p className="m-0 mt-1.5 text-xs text-danger" role="alert">
                            {en ? "That isn't a YouTube video link." : "YouTube の動画のリンクではないようです。"}
                        </p>
                    )}
                    {youtubeId && (
                        <>
                            <label className="mt-3 flex items-center gap-3 text-sm text-text-2">
                                <span className="flex-shrink-0">{en ? "Start at" : "流し始め"}</span>
                                <input
                                    type="text"
                                    value={startText}
                                    onChange={(e) => {
                                        setStartText(e.target.value);
                                        const sec = parseTimeInput(e.target.value);
                                        if (sec !== undefined) onChange(youtubeId, sec || undefined);
                                    }}
                                    placeholder="1:12"
                                    aria-invalid={startBad}
                                    className={`${FIELD} !w-[88px] tabular-nums`}
                                />
                                <span className="text-xs text-text-3">{en ? "Empty starts from the top" : "空なら頭から"}</span>
                            </label>
                            {startBad && (
                                <p className="m-0 mt-1.5 text-xs text-danger" role="alert">
                                    {en ? "Enter a time like 1:12." : "「1:12」のように入れてください。"}
                                </p>
                            )}
                            {embed && (
                                <>
                                    <div className="relative mt-3 w-full overflow-hidden rounded-lg bg-black ring-1 ring-line-strong" style={{ aspectRatio: "16 / 9" }}>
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
                                    <p className="m-0 mt-1.5 text-xs text-text-3">{en ? "Play it to check where the song starts." : "再生して、流し始めを確かめられます。"}</p>
                                </>
                            )}
                        </>
                    )}
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2">
                        <a href={youtubeSearchUrl(title, artist)} target="_blank" rel="noopener noreferrer"
                           className={`${TEXT_BTN} text-accent no-underline hover:text-accent-strong`}>
                            {en ? "Find this song on YouTube" : "YouTube でこの曲を探す"}
                            <ArrowTopRightOnSquareIcon aria-hidden="true" className="h-4 w-4 flex-shrink-0" />
                        </a>
                        {youtubeId && (
                            <button
                                type="button"
                                onClick={() => { setLink(""); setStartText(""); onChange(undefined, undefined); }}
                                className={`${TEXT_BTN} font-normal text-text-2 hover:text-white`}
                            >
                                {en ? "Remove link" : "リンクを外す"}
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
