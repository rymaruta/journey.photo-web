"use client";

import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { useLocale } from "../i18n/context";

/**
 * 曲検索が失敗したときの一行。
 *
 * **`role="alert"` を付ける。** これは「探す」を押した直後に出る
 * 一時的な手応えで、読み上げ環境では**押しても何も起きなかったように
 * 見えて**いた（WCAG 4.1.3 状態メッセージ）。ストーリーの
 * `StoryViewer.tsx` の `keepError` は `role="alert"` を持っており、
 * **同じ機能の中で扱いが割れていた**（曲検索の失敗は `StoriesBar.tsx` 側）。
 *
 * **見た目は変えていない**（`role` は描画に出ない属性）。
 *
 * **3か所に同じ文面・同じマークアップで書かれていた**ので1つにまとめる
 * ——ストーリーの曲・写真ページのBGM・プロフィールのBGM。探す仕組み自体は
 * 既に `lib/hooks/useSongSearch.ts` に1本化してあり、**文言だけが
 * 複製のまま**だった。
 */
export default function SongSearchError({ mark = false }: {
    /** 頁の中（プロフィールの編集）の形。印を前に置き、13 の字で2行に分ける */
    mark?: boolean;
}) {
    const { locale } = useLocale();
    if (mark) {
        return (
            <p className="m-0 flex items-start gap-2 text-sm text-danger" role="alert">
                <ExclamationTriangleIcon aria-hidden="true" className="mt-px h-4 w-4 flex-shrink-0" />
                <span>{locale === "en" ? "Couldn't search for songs." : "曲を検索できませんでした。"}<br />{locale === "en" ? "Search again." : "もう一度検索してください。"}</span>
            </p>
        );
    }
    return (
        <p className="text-xs text-danger" role="alert">
            {locale === "en" ? "Search failed. Try again." : "検索に失敗しました。もう一度お試しください。"}
        </p>
    );
}
