"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ChevronDownIcon, MusicalNoteIcon } from "@heroicons/react/24/outline";
import type { Photo } from "@/lib/data/photos";
import { type SongEntry } from "../../music/MusicContext";
import MusicCard from "../../components/MusicCard";
import SongArtwork from "../../components/SongArtwork";
import SongSearchError from "../../components/SongSearchError";
import { CARD } from "../../components/rowStyles";
import { BTN_LINE, INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "../../components/buttonStyles";
import { FIELD } from "../../components/fieldStyles";
import { useToast } from "../../../lib/hooks/useToast";
import { useSongSearch } from "../../../lib/hooks/useSongSearch";
import { parseMusicEmbed, isYouTubeMvUrl } from "../../../lib/utils/music";
import { isImeKey } from "../../../lib/utils/ime";
import { sessionErrorMessage } from "../../../lib/utils/api";

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const LINE_BLOCK = `flex w-full items-center justify-center gap-2 ${BTN_LINE} hover:bg-white/5 disabled:opacity-50 ${FOCUS}`;
/** 字だけのボタン（15・当たり 44） */
const TEXT_BTN = `inline-flex min-h-[44px] min-w-[44px] items-center text-base rounded-sm ${FOCUS}`;
const FIELD_BOX = `min-h-[48px] px-[14px] ${FIELD}`;

/**
 * 写真の頁の「**この写真の曲**」の節（板 Photo_detail の12・Photo_detail_sp_owner の5・2026-12-26 に頁から切り出した）。
 *
 * 曲とミュージックビデオは誰でも再生できる。付ける・変える・外すは本人にだけ出す。
 * 写真のある画面の塗りのボタンは「いいねする」1つだけなので、ここのボタンは全部線か字
 */
export default function PhotoSongSection({ photo, isOwnPhoto, locale }: { photo: Photo; isOwnPhoto: boolean; locale: string }) {
    const en = locale === "en";
    const photoId = photo.id;
    const { showToast } = useToast();
    const fail = (title: string) => showToast(title, "error", undefined, undefined, undefined, en ? "Please try again." : "もう一度お試しください。");

    const [photoSong, setPhotoSong] = useState<SongEntry | null>((photo.song as SongEntry | undefined) ?? null);
    useEffect(() => { setPhotoSong((photo.song as SongEntry | undefined) ?? null); }, [photo.id, photo.song]);

    // ミュージックビデオ（YouTube のリンク）。30秒の試聴とは別枠で、両方付けられる
    const [photoYtUrl, setPhotoYtUrl] = useState<string | null>((photo.songYoutubeUrl as string | undefined) ?? null);
    useEffect(() => { setPhotoYtUrl((photo.songYoutubeUrl as string | undefined) ?? null); }, [photo.id, photo.songYoutubeUrl]);
    const [mvOpen, setMvOpen] = useState(false);
    const [ytInput, setYtInput] = useState("");
    const [ytSaving, setYtSaving] = useState(false);
    const mvEmbed = useMemo(() => (photoYtUrl ? parseMusicEmbed(photoYtUrl) : null), [photoYtUrl]);
    const savePhotoYoutube = async (url: string | null) => {
        // **送る前に断る。** Vimeo のリンクや `abc` を貼ると、必ず往復1回ぶん無駄にしてからサーバーの同じ文言が出る。
        // **文言はサーバーと同じものを使う**（利用者から見た結果を変えない）
        if (url !== null && !isYouTubeMvUrl(url)) {
            showToast(en ? "Not a valid YouTube URL" : "不正なYouTube URLです", "error");
            return;
        }
        setYtSaving(true);
        try {
            const { userFetch, readApiError } = await import("../../../lib/utils/api");
            const res = await userFetch(`/photos/${encodeURIComponent(photoId)}`, {
                method: "PUT",
                body: JSON.stringify({ songYoutubeUrl: url ?? "" }),
            });
            if (!res.ok) {
                // 失敗の理由はサーバーの文言をそのまま出す（400 なら「不正なYouTube URLです」が返る）。
                // 一律の文に潰すと、通信断や認証切れでも正しいリンクを何度も貼り直させる
                showToast(await readApiError(res, en ? "Couldn't save the music video" : "ミュージックビデオを保存できませんでした"), "error");
                return;
            }
            setPhotoYtUrl(url);
            setYtInput("");
            showToast(
                url ? (en ? "Music video set" : "ミュージックビデオを設定しました") : (en ? "Music video removed" : "ミュージックビデオを外しました"),
                "success",
            );
        } catch (e) {
            // fetch 自体の失敗。トークン不在（userFetch が投げる）は待っても直らないので、そのまま伝える。
            // **catch の中で動的 import しない。** 通信が切れている今こそ、そこで落ちてトーストが1つも出ない
            const session = sessionErrorMessage(e);
            if (session) showToast(session, "error");
            else fail(en ? "Couldn't connect" : "通信できませんでした");
        } finally {
            setYtSaving(false);
        }
    };

    const [songPickerOpen, setSongPickerOpen] = useState(false);
    const [songQuery, setSongQuery] = useState("");
    // 検索そのものは共有のフック（3画面で同じものを書いていた）
    const {
        results: songResults, searching: songSearching, error: songSearchError,
        search: runSongSearch, clear: clearSongSearch,
    } = useSongSearch();
    const searchPhotoSongs = async () => { await runSongSearch(songQuery); };
    const closePicker = () => { setSongPickerOpen(false); clearSongSearch(); setSongQuery(""); };
    const savePhotoSong = async (song: SongEntry | null) => {
        try {
            const { userFetch, readApiError } = await import("../../../lib/utils/api");
            const res = await userFetch(`/photos/${encodeURIComponent(photoId)}`, {
                method: "PUT",
                body: JSON.stringify({ song }),
            });
            if (!res.ok) {
                // 隣の savePhotoYoutube と同じ形。認証切れ（押し直しても直らない）と一時障害を区別して伝える
                showToast(await readApiError(res, en ? "Couldn't save the song" : "曲を保存できませんでした"), "error");
                return;
            }
            setPhotoSong(song);
            closePicker();
            showToast(song ? (en ? "Song added to this photo" : "この写真に曲を付けました") : (en ? "Song removed" : "曲を外しました"), "success");
        } catch (e) {
            const session = sessionErrorMessage(e);
            if (session) showToast(session, "error");
            else fail(en ? "Couldn't connect" : "通信できませんでした");
        }
    };

    if (!photoSong && !photoYtUrl && !isOwnPhoto) return null;
    const mv = en ? "music video" : "ミュージックビデオ";

    return (
        <section aria-label={en ? "Song for this photo" : "この写真の曲"} data-testid="photo-song">
            <p className="m-0 mb-3 eyebrow eyebrow-line text-accent" aria-hidden="true">{en ? "Song for this photo" : "この写真の曲"}</p>
            {photoSong && (
                <MusicCard
                    key={photoSong.previewUrl}
                    queueKey={`photo:${photoId}`}
                    songs={[photoSong]}
                    label={en ? "Song for this photo" : "この写真の曲"}
                    locale={locale}
                    compact
                />
            )}
            {isOwnPhoto && !songPickerOpen && (photoSong ? (
                <div className="mt-1 flex items-center gap-6">
                    <button type="button" onClick={() => setSongPickerOpen(true)} className={`${TEXT_BTN} text-accent hover:text-accent-strong`}>
                        {en ? "Change song" : "曲を変える"}
                    </button>
                    <button type="button" onClick={() => void savePhotoSong(null)} aria-label={en ? "Remove song" : "曲を外す"} className={`${TEXT_BTN} text-white hover:text-white/80`}>
                        {en ? "Remove" : "外す"}
                    </button>
                </div>
            ) : (
                <button type="button" onClick={() => setSongPickerOpen(true)} className={LINE_BLOCK}>
                    <MusicalNoteIcon aria-hidden="true" className="h-5 w-5" />
                    {en ? "Add a song to this photo" : "この写真に曲を付ける"}
                </button>
            ))}
            {isOwnPhoto && songPickerOpen && (
                <div className={`${photoSong ? "mt-3" : ""} ${CARD} p-3`}>
                    <div className="flex items-center gap-2">
                        <input
                            type="text"
                            value={songQuery}
                            onChange={(e) => setSongQuery(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter" && !isImeKey(e.nativeEvent)) { e.preventDefault(); void searchPhotoSongs(); } }}
                            placeholder={en ? "Song or artist" : "曲名、アーティスト名"}
                            aria-label={en ? "Song or artist" : "曲名、アーティスト名"}
                            autoFocus
                            className={`min-w-0 flex-1 ${FIELD_BOX}`}
                            style={{ fontSize: "16px" }}
                        />
                        <button type="button" onClick={() => void searchPhotoSongs()} disabled={songSearching || !songQuery.trim()}
                                className={`${INLINE_BTN} ${INLINE_LINE} flex-shrink-0`} style={{ ...INLINE_BTN_STYLE, minHeight: "48px" }}>
                            {en ? "Search" : "探す"}
                        </button>
                    </div>
                    {songSearchError && <SongSearchError />}
                    {songResults.length > 0 && (
                        <ul className="m-0 mt-1 p-0 max-h-[300px] divide-y divide-line overflow-y-auto" style={{ listStyle: "none" }}>
                            {songResults.map((r) => (
                                <li key={r.id}>
                                    <button
                                        type="button"
                                        onClick={() => void savePhotoSong({ title: r.title, artist: r.artist, artwork: r.artwork, previewUrl: r.previewUrl, trackUrl: r.trackUrl })}
                                        aria-label={en ? `Add "${r.title}" by ${r.artist}` : `「${r.title}」（${r.artist}）を付ける`}
                                        className={`flex min-h-[60px] w-full items-center gap-3 py-2 text-left hover:bg-white/5 ${FOCUS} focus-visible:ring-inset`}
                                    >
                                        <SongArtwork src={r.artwork} className="h-11 w-11 flex-shrink-0 rounded-lg bg-surface-2 object-cover" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-base font-semibold text-white">{r.title}</span>
                                            <span className="block truncate text-xs text-text-3">{r.artist}</span>
                                        </span>
                                        <span className="flex-shrink-0 px-1 text-sm font-semibold text-accent">{en ? "Add" : "付ける"}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <div className="flex justify-center">
                        <button type="button" onClick={closePicker} className={`${TEXT_BTN} justify-center px-4 text-white hover:text-white/80`}>
                            {en ? "Close" : "閉じる"}
                        </button>
                    </div>
                </div>
            )}

            {/* ミュージックビデオ。大きいので押すまで開かない */}
            {mvEmbed && (
                <div className={`${photoSong || isOwnPhoto ? "mt-3" : ""} ${CARD}`}>
                    <div className="flex items-center justify-between gap-3 py-1 pl-4 pr-4">
                        <span className="text-base text-white">{en ? "Music video" : mv}</span>
                        <button type="button" onClick={() => setMvOpen((v) => !v)} aria-expanded={mvOpen}
                                aria-label={mvOpen ? (en ? `Close the ${mv}` : `${mv}を閉じる`) : (en ? `Open the ${mv}` : `${mv}を開く`)}
                                className={`${TEXT_BTN} justify-end gap-1 text-accent hover:text-accent-strong`}>
                            {mvOpen ? (en ? "Close" : "閉じる") : (en ? "Open" : "開く")}
                            <ChevronDownIcon aria-hidden="true" className={`h-4 w-4 transition-transform ${mvOpen ? "rotate-180" : ""}`} />
                        </button>
                    </div>
                    {mvOpen && (
                        <div className="relative w-full" style={{ aspectRatio: "16 / 9" }}>
                            <iframe
                                src={mvEmbed.embedUrl}
                                title={en ? "Music video for this photo" : "この写真のミュージックビデオ"}
                                className="absolute inset-0 h-full w-full"
                                allow="encrypted-media; picture-in-picture; web-share"
                                referrerPolicy="strict-origin-when-cross-origin"
                                loading="lazy"
                            />
                        </div>
                    )}
                </div>
            )}
            {isOwnPhoto && !songPickerOpen && (
                <div className="mt-5">
                    <label htmlFor="photo-mv-url" className="block text-sm font-semibold text-white">
                        {photoYtUrl ? (en ? "Change the music video" : `${mv}を変える`) : (en ? "Music video" : mv)}
                    </label>
                    <input
                        id="photo-mv-url"
                        type="url"
                        value={ytInput}
                        onChange={(e) => setYtInput(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter" && !isImeKey(e.nativeEvent) && ytInput.trim()) { e.preventDefault(); void savePhotoYoutube(ytInput.trim()); } }}
                        placeholder={en ? "Paste a YouTube link" : "YouTube のリンクを貼る"}
                        // **サーバーは 500 文字で切る**（`isValidYouTubeUrl` の `raw.trim().slice(0, 500)`）。
                        // 上限が無いと、500 をまたぐ長さで画面とサーバーの答えが割れる
                        maxLength={500}
                        className={`mt-2 w-full ${FIELD_BOX}`}
                        style={{ fontSize: "16px" }}
                    />
                    {!photoYtUrl && (
                        <p className="m-0 mt-2 text-xs text-text-3">
                            {en ? "Visitors can play the full song as a video on this page." : "貼ると、曲を最後まで聴ける動画をこのページに出せます。"}
                        </p>
                    )}
                    <button type="button" onClick={() => void savePhotoYoutube(ytInput.trim())} disabled={ytSaving || !ytInput.trim()} className={`mt-3 ${LINE_BLOCK}`}>
                        {en ? "Set the music video" : `${mv}を設定する`}
                    </button>
                    {photoYtUrl && (
                        <div className="mt-1 flex justify-center">
                            <button type="button" onClick={() => void savePhotoYoutube(null)} disabled={ytSaving} className={`${TEXT_BTN} justify-center px-4 text-white hover:text-white/80`}>
                                {en ? "Remove the music video" : `${mv}を外す`}
                            </button>
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}
