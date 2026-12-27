"use client";

// グローバル音楽（MusicContext）で再生する "Now Playing" カード。
// プロフィールのマイBGMプレイリストと旅アルバムBGMで使う。
// ここから再生した曲は、ページを移動してもミニプレイヤーで流れ続ける。

import React, { useEffect } from "react";
import { safeSongArtworkUrl, safeSongTrackUrl } from "../../lib/utils/mediaHosts";
import { PlayIcon, PauseIcon } from "@heroicons/react/24/solid";
import { PlayIcon as PlayOutlineIcon, PauseIcon as PauseOutlineIcon } from "@heroicons/react/24/outline";
import { MusicalNoteIcon } from "@heroicons/react/24/outline";
import { useMusic, type SongEntry } from "../music/MusicContext";
import SmoothProgress from "./SmoothProgress";
import { UGC_LINK_REL } from "@/lib/utils/linkRel";
import { safeYoutubeId } from "../../lib/utils/mediaHosts";
import { fullLengthEmbedSrc, youtubeTimeLabel } from "../../lib/utils/songFullLength";

type Props = {
    /** 再生キューの識別子（例: "bgm:<userId>" / "trip:<tripId>"） */
    queueKey: string;
    songs: SongEntry[];
    label: string;
    locale: string;
    /** マウント時に自動で再生を開始する（旅アルバムを開いた時など） */
    autoPlay?: boolean;
    /** 写真の頁の曲（板 Photo_detail の12）: 見出し行なし・幅いっぱい・再生は線の丸（塗りは「いいねする」だけに残す） */
    compact?: boolean;
    /**
     * 札の行 64（人のページのマイ BGM・2026-10-31 束 1 U8・比較の板 ProfileCompare の 8）。
     * 左に 44 のジャケット、眉（真鍮 12）・題 15 semibold・歌い手 12 text-2、右に再生 44（真鍮の塗り＋墨）。
     * 曲が2つ以上なら左右に払って送る（前・次の小さな ‹ › も残す——払えない人の操作）
     */
    row?: boolean;
};

export default function MusicCard({ queueKey, songs, label, locale, autoPlay = false, compact = false, row = false }: Props) {
    const music = useMusic();
    const active = music.queueKey === queueKey;
    const index = active ? music.index : 0;
    const cur = songs[Math.min(index, songs.length - 1)];
    // **分岐も描画も同じ値で。** 生の値で分岐すると、許可外のホストのとき
    // `src` が消えた `<img>` になり、音符のフォールバックに落ちない
    const artwork = safeSongArtworkUrl(cur?.artwork);
    const playing = active && music.playing;
    // フル尺（YouTube）を開いている曲。曲を送ったら閉じる（別の曲の動画を流し続けない）
    const [fullFor, setFullFor] = React.useState<string | null>(null);
    const youtubeId = safeYoutubeId(cur?.youtubeId);
    const fullOpen = !!youtubeId && fullFor === `${index}:${youtubeId}`;

    // 開いたときに自動再生（タップ起点なのでブラウザに許可されやすい。失敗時は手動で）
    useEffect(() => {
        if (autoPlay && songs.length > 0) music.play(queueKey, songs, 0, label);
        // マウント時のみ
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    if (!cur) return null;

    const prev = () => { if (active) music.prev(); else music.play(queueKey, songs, Math.max(0, songs.length - 1), label); };
    const next = () => { if (active) music.next(); else music.play(queueKey, songs, Math.min(1, songs.length - 1), label); };

    if (row) {
        return (
            <>
            <MusicRow
                title={cur.title}
                trackUrl={cur.trackUrl ? safeSongTrackUrl(cur.trackUrl) : undefined}
                artist={cur.artist ?? ""}
                artwork={artwork}
                eyebrow={`${label}${songs.length > 1 ? ` ${index + 1}/${songs.length}` : ""}`}
                many={songs.length > 1}
                playing={playing}
                locale={locale}
                onPlay={() => { setFullFor(null); music.play(queueKey, songs, index, label); }}
                onPrev={prev}
                onNext={next}
                fullLength={youtubeId ? {
                    open: fullOpen,
                    start: cur.youtubeStart,
                    onToggle: () => {
                        if (fullOpen) { setFullFor(null); return; }
                        // 試聴と動画を同時に鳴らさない
                        music.stop();
                        setFullFor(`${index}:${youtubeId}`);
                    },
                } : undefined}
            />
            {fullOpen && youtubeId && (
                <div className="mt-2 relative w-full overflow-hidden rounded-xl bg-black ring-1 ring-line" style={{ aspectRatio: "16 / 9" }} data-testid="music-full-length">
                    <iframe
                        src={fullLengthEmbedSrc(youtubeId, cur.youtubeStart) ?? undefined}
                        title={locale === "en" ? `${cur.title} on YouTube` : `${cur.title}（YouTube）`}
                        className="absolute inset-0 w-full h-full"
                        allow="autoplay; encrypted-media; picture-in-picture"
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                    />
                </div>
            )}
            </>
        );
    }

    return (
        <div className={`rounded-2xl bg-surface ring-1 ring-inset ring-line overflow-hidden ${compact ? "" : "max-w-md"}`}>
            <div className="flex items-center gap-1.5 px-3.5 pt-2.5 pb-1.5" hidden={compact}>
                <MusicalNoteIcon className="w-3.5 h-3.5 text-accent" />
                <span className="text-[12px] tracking-widest uppercase text-white/50">
                    {label}{songs.length > 1 ? ` ${index + 1}/${songs.length}` : ""}
                </span>
            </div>
            <div className={`flex items-center gap-3 px-3 pb-3 ${compact ? "pt-3" : ""}`}>
                <div className={`relative w-14 h-14 rounded-lg overflow-hidden flex-shrink-0 ${compact ? "bg-surface-2" : "bg-white/10 ring-1 ring-line"}`}>
                    {artwork ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={artwork} alt="" className="w-full h-full object-cover" />
                    ) : (
                        <div className="w-full h-full flex items-center justify-center">
                            <MusicalNoteIcon className="w-6 h-6 text-white/30" />
                        </div>
                    )}
                </div>
                <div className="min-w-0 flex-1">
                    {cur.trackUrl ? (
                        <a href={safeSongTrackUrl(cur.trackUrl)} target="_blank" rel={UGC_LINK_REL} className={`${compact ? "text-base" : "text-sm"} font-semibold text-white truncate block hover:underline`}>{cur.title}</a>
                    ) : (
                        <p className={`m-0 ${compact ? "text-base" : "text-sm"} font-semibold text-white truncate`}>{cur.title}</p>
                    )}
                    <p className={`m-0 text-xs truncate ${compact ? "text-text-3" : "text-white/50"}`}>{cur.artist ?? ""}</p>
                    <SmoothProgress
                        getAudio={music.getAudio}
                        active={active}
                        className="mt-2 h-1 rounded-full bg-line-strong overflow-hidden"
                        barClassName="bg-white/70 rounded-full"
                    />
                </div>
                <button
                    onClick={() => music.play(queueKey, songs, index, label)}
                    aria-label={playing ? (locale === "en" ? "Pause" : compact ? "一時停止する" : "一時停止") : (locale === "en" ? "Play" : compact ? "再生する" : "再生")}
                    className={compact
                        ? "w-11 h-11 rounded-full ring-1 ring-inset ring-line-strong text-white flex items-center justify-center hover:bg-white/10 active:scale-95 transition flex-shrink-0 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                        : "w-10 h-10 rounded-full bg-accent-fill text-ink flex items-center justify-center hover:brightness-110 active:scale-95 transition flex-shrink-0 shadow-lg shadow-black/30"}
                >
                    {compact
                        ? (playing ? <PauseOutlineIcon aria-hidden="true" className="w-5 h-5" /> : <PlayOutlineIcon aria-hidden="true" className="w-5 h-5 ml-0.5" />)
                        : (playing ? <PauseIcon className="w-5 h-5" /> : <PlayIcon className="w-5 h-5 ml-0.5" />)}
                </button>
            </div>
            {songs.length > 1 && (
                <div className="flex items-center justify-center gap-4 pb-2.5 -mt-1">
                    <button
                        onClick={() => { if (active) music.prev(); else music.play(queueKey, songs, Math.max(0, songs.length - 1), label); }}
                        aria-label={locale === "en" ? "Previous song" : "前の曲"}
                        className="px-3 py-0.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 active:scale-95 transition text-sm"
                    >
                        ‹
                    </button>
                    <div className="flex items-center gap-1.5">
                        {songs.map((_, d) => (
                            <span key={d} className={`w-1.5 h-1.5 rounded-full transition-colors ${d === index ? "bg-white/80" : "bg-white/25"}`} />
                        ))}
                    </div>
                    <button
                        onClick={() => { if (active) music.next(); else music.play(queueKey, songs, Math.min(1, songs.length - 1), label); }}
                        aria-label={locale === "en" ? "Next song" : "次の曲"}
                        className="px-3 py-0.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 active:scale-95 transition text-sm"
                    >
                        ›
                    </button>
                </div>
            )}
        </div>
    );
}

/** 札の行 64 のマイ BGM（上の `row`）。払う判定は横 40px 以上・縦の 1.5 倍より横 */
function MusicRow({ title, trackUrl, artist, artwork, eyebrow, many, playing, locale, onPlay, onPrev, onNext, fullLength }: {
    title: string; trackUrl?: string; artist: string; artwork?: string; eyebrow: string; many: boolean; playing: boolean;
    locale: string; onPlay: () => void; onPrev: () => void; onNext: () => void;
    /** フル尺（YouTube）を持つ曲だけ。押すと行の下に動画を開く */
    fullLength?: { open: boolean; start?: number; onToggle: () => void };
}) {
    const en = locale === "en";
    const start = React.useRef<{ x: number; y: number } | null>(null);
    const step = "inline-flex items-center justify-center flex-shrink-0 w-[28px] min-h-[44px] text-text-3 hover:text-white transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded-sm";
    return (
        <div
            className="flex items-center gap-3 min-h-[64px] px-3.5 py-2 rounded-xl bg-surface ring-1 ring-inset ring-line"
            data-testid="music-row"
            onPointerDown={many ? (e) => { start.current = { x: e.clientX, y: e.clientY }; } : undefined}
            onPointerUp={many ? (e) => {
                const s0 = start.current; start.current = null;
                if (!s0) return;
                const dx = e.clientX - s0.x; const dy = e.clientY - s0.y;
                if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? onNext : onPrev)();
            } : undefined}
            style={many ? { touchAction: "pan-y" } : undefined}
        >
            <span className="relative w-11 h-11 rounded-md overflow-hidden bg-white/10 flex-shrink-0">
                {artwork ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={artwork} alt="" className="w-full h-full object-cover" />
                ) : (
                    <span className="w-full h-full flex items-center justify-center">
                        <MusicalNoteIcon aria-hidden="true" className="w-5 h-5 text-text-3" />
                    </span>
                )}
            </span>
            <span className="min-w-0 flex-1 flex flex-col gap-0.5">
                <span className="eyebrow text-accent truncate">{eyebrow}</span>
                {trackUrl
                    ? <a href={trackUrl} target="_blank" rel={UGC_LINK_REL} className="block truncate text-white font-semibold hover:underline" style={{ fontSize: "15px", lineHeight: "20px" }}>{title}</a>
                    : <span className="block truncate text-white font-semibold" style={{ fontSize: "15px", lineHeight: "20px" }}>{title}</span>}
                <span className="block truncate text-text-2" style={{ fontSize: "12px", lineHeight: "16px" }}>{artist}</span>
            </span>
            {fullLength && (
                <button
                    type="button"
                    onClick={fullLength.onToggle}
                    aria-expanded={fullLength.open}
                    aria-label={en
                        ? (fullLength.open ? "Close full song" : `Play full song${fullLength.start ? ` from ${youtubeTimeLabel(fullLength.start)}` : ""}`)
                        : (fullLength.open ? "フル尺を閉じる" : `フル尺で聴く${fullLength.start ? `（${youtubeTimeLabel(fullLength.start)} から）` : ""}`)}
                    className="flex-shrink-0 min-h-[44px] px-1 text-[12px] font-semibold text-accent hover:brightness-110 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded-sm"
                    data-testid="music-full-length-toggle"
                >
                    {fullLength.open ? (en ? "Close" : "閉じる") : (en ? "Full" : "フル尺")}
                </button>
            )}
            {many && (
                <button type="button" onClick={onPrev} aria-label={en ? "Previous song" : "前の曲"} className={step}>
                    <span aria-hidden="true" style={{ fontSize: "18px" }}>‹</span>
                </button>
            )}
            <button
                type="button"
                onClick={onPlay}
                aria-label={playing ? (en ? "Pause" : "一時停止") : (en ? "Play" : "再生")}
                className="w-11 h-11 rounded-full bg-accent-fill text-ink flex items-center justify-center hover:brightness-110 active:scale-95 transition flex-shrink-0"
            >
                {playing ? <PauseIcon aria-hidden="true" className="w-4 h-4" /> : <PlayIcon aria-hidden="true" className="w-4 h-4 ml-0.5" />}
            </button>
            {many && (
                <button type="button" onClick={onNext} aria-label={en ? "Next song" : "次の曲"} className={step}>
                    <span aria-hidden="true" style={{ fontSize: "18px" }}>›</span>
                </button>
            )}
        </div>
    );
}
