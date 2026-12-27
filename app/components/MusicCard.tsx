"use client";

// グローバル音楽（MusicContext）で再生する "Now Playing" カード。
// プロフィールのマイBGMプレイリストと旅アルバムBGMで使う。
// ここから再生した曲は、ページを移動してもミニプレイヤーで流れ続ける。

import React, { useEffect } from "react";
import { safeSongArtworkUrl, safeSongTrackUrl } from "../../lib/utils/mediaHosts";
import { PlayIcon, PauseIcon } from "@heroicons/react/24/solid";
import { PlayIcon as PlayOutlineIcon, PauseIcon as PauseOutlineIcon } from "@heroicons/react/24/outline";
import { ArrowTopRightOnSquareIcon, MusicalNoteIcon } from "@heroicons/react/24/outline";
import { useMusic, type SongEntry } from "../music/MusicContext";
import SmoothProgress from "./SmoothProgress";
import { UGC_LINK_REL } from "@/lib/utils/linkRel";
import { youtubeWatchUrl } from "../../lib/utils/songFullLength";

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
     * 人の頁のマイBGM の札（板 People_profile・Mypage_own・2026-12-26）。左に 44 のジャケット、眉、曲名と歌い手、
     * 右に前・再生・次の 44 の印。曲が2つ以上なら左右に払って送る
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
        // 1曲まるごとの動画が付いた曲は YouTube（流し始めつき）、無い曲は曲の頁へ
        const fullUrl = cur.youtubeId ? youtubeWatchUrl(cur.youtubeId, cur.youtubeStart) : null;
        return (
            <MusicRow
                title={cur.title}
                href={fullUrl ?? (cur.trackUrl ? safeSongTrackUrl(cur.trackUrl) : undefined)}
                full={!!fullUrl}
                artist={cur.artist ?? ""}
                artwork={artwork}
                label={label}
                count={songs.length > 1 ? `${index + 1}/${songs.length}` : ""}
                playing={playing}
                locale={locale}
                onPlay={() => music.play(queueKey, songs, index, label)}
                onPrev={prev}
                onNext={next}
                // 試聴と動画を同時に鳴らさない
                onOpenFull={() => { if (playing) music.stop(); }}
            />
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

/** 塗りの印（板の形・真ん中の再生だけ少し右） */
function Glyph({ d, size }: { d: string; size: number }) {
    return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="currentColor"><path d={d} /></svg>;
}
const GLYPHS = {
    prev: "M6 5.5a1 1 0 0 1 2 0v5.3l9.5-5.7A1 1 0 0 1 19 6v12a1 1 0 0 1-1.5.9L8 13.2v5.3a1 1 0 0 1-2 0z",
    next: "M18 5.5a1 1 0 0 0-2 0v5.3L6.5 5.1A1 1 0 0 0 5 6v12a1 1 0 0 0 1.5.9L16 13.2v5.3a1 1 0 0 0 2 0z",
    play: "M7 5.2a1 1 0 0 1 1.5-.9l11 6.8a1 1 0 0 1 0 1.7l-11 6.8A1 1 0 0 1 7 18.8z",
    pause: "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z",
};

/** 人の頁のマイBGM（上の `row`）。払う判定は横 40px 以上・縦の 1.5 倍より横 */
function MusicRow({ title, href, full, artist, artwork, label, count, playing, locale, onPlay, onPrev, onNext, onOpenFull }: {
    title: string; href?: string;
    /** 行き先が1曲まるごとの動画か（読み上げの言葉が変わる） */
    full: boolean;
    artist: string; artwork?: string; label: string; count: string; playing: boolean;
    locale: string; onPlay: () => void; onPrev: () => void; onNext: () => void; onOpenFull: () => void;
}) {
    const en = locale === "en";
    const many = count !== "";
    const start = React.useRef<{ x: number; y: number } | null>(null);
    const icon = "inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-text-2 hover:text-white active:scale-95 transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
    const words = "min-w-0 flex-1 min-h-[44px] flex flex-col justify-center whitespace-nowrap text-white no-underline";
    const text = (
        <>
            <span className="flex items-center gap-1.5 text-xs font-semibold text-accent">
                <span>{label}</span>
                {many && <span className="tabular-nums">{count}</span>}
                {href && <ArrowTopRightOnSquareIcon aria-hidden="true" className="h-3.5 w-3.5 flex-shrink-0 text-text-2" />}
            </span>
            {/* スマホは曲名と歌い手を1行、PC は2行 */}
            <span className="mt-1 block truncate text-sm font-semibold lg:mt-0.5">
                {title}
                {artist && <span className="ml-1.5 text-xs font-normal text-text-3 lg:hidden">{artist}</span>}
            </span>
            {artist && <span className="hidden truncate text-xs text-text-3 lg:block">{artist}</span>}
        </>
    );
    const song = [title, artist].filter(Boolean).join(en ? " by " : "　");
    return (
        <div
            role="group"
            aria-label={label}
            className="flex items-center gap-3 rounded-2xl bg-surface py-2 pl-3 pr-1 ring-1 ring-inset ring-line"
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
            <span className="relative h-11 w-11 flex-shrink-0 overflow-hidden rounded-lg bg-surface-2">
                {artwork ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={artwork} alt="" draggable={false} className="h-full w-full object-cover" />
                ) : (
                    <span className="flex h-full w-full items-center justify-center">
                        <MusicalNoteIcon aria-hidden="true" className="h-5 w-5 text-text-3" />
                    </span>
                )}
            </span>
            {href ? (
                <a href={href} target="_blank" rel={UGC_LINK_REL} onClick={onOpenFull} draggable={false}
                   aria-label={en
                       ? `${song}. ${full ? "Play the full song (opens YouTube)" : "Open the song page (new tab)"}`
                       : `${song}。${full ? "この曲を最後まで聴く（YouTube を開く）" : "曲の頁を開く（新しいタブ）"}`}
                   className={`${words} rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}>
                    {text}
                </a>
            ) : <span className={words}>{text}</span>}
            <span className="flex flex-shrink-0 items-center">
                {many && <button type="button" onClick={onPrev} aria-label={en ? "Previous song" : "前の曲"} className={icon}><Glyph d={GLYPHS.prev} size={16} /></button>}
                <button type="button" onClick={onPlay} aria-label={playing ? (en ? "Pause" : "一時停止する") : (en ? "Play" : "再生する")}
                        className={`${icon.replace("text-text-2 ", "text-white ")} ring-1 ring-inset ring-line-strong`}>
                    <Glyph d={playing ? GLYPHS.pause : GLYPHS.play} size={18} />
                </button>
                {many && <button type="button" onClick={onNext} aria-label={en ? "Next song" : "次の曲"} className={icon}><Glyph d={GLYPHS.next} size={16} /></button>}
            </span>
        </div>
    );
}
