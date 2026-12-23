import { useEffect } from "react";

/**
 * **いまの画面に書きかけがあるか**を、画面の外の部品（下のタブの「投稿」のシート）へ伝える。
 *
 * 書きかけの判定は画面ごとに違い、画面の中にしか無い。下のタブは `app/layout.tsx` に居て
 * それを知らないので、ストーリーの写真を選ぶと、書きかけを黙って消してホームへ移っていた（2026-12-23）。
 *
 * - `edits`: 保存していない変更がある。離れると失われる
 * - `post`: 上げていない写真がある（投稿の画面）
 * - `uploading`: 写真を上げている最中。離れさせない（投稿の画面の ✕ と同じ）
 */
export type UnsavedWork = "edits" | "post" | "uploading";

/** 上げている最中に離れようとしたときの文（投稿の画面の ✕ と、下のタブの「投稿」のシート） */
export function uploadingAlert(locale: string): string {
    return locale === "en"
        ? "An upload is in progress. Stop the upload before leaving."
        : "アップロード中です。先に「やめる」で中断してから閉じてください。";
}

const held = new Map<object, UnsavedWork>();

/** いまの画面の書きかけ。無ければ null */
export function currentUnsavedWork(): UnsavedWork | null {
    return [...held.values()].at(-1) ?? null;
}

/** 画面の側が、書きかけがある間だけ知らせる。画面を離れたら消える */
export function useUnsavedWork(work: UnsavedWork | null): void {
    useEffect(() => {
        if (!work) return;
        const token = {};
        held.set(token, work);
        return () => { held.delete(token); };
    }, [work]);
}
