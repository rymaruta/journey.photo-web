/**
 * **「投稿」の入口を1つにまとめる口**（2026-12-24）。投稿の2択（`PostSheet`）は、全頁に常駐する `BottomNav` が持つ。
 * PC（1024px 以上）では下のタブを出さず、投稿の入口は上の帯とメニューにあるので、そこからはこの口で開いてもらう。
 * シートの状態（画面が変わったら閉じる・ストーリーのバーの在る画面か）を2か所に持たないため。
 *
 * `page` は頁の中の「ストーリーを投稿する」（アーカイブ、ハイライトの0件）。
 * `el` は押したボタン（閉じたときにフォーカスを戻す先）
 */
export type PostEntryArea = "tab" | "header" | "menu" | "page";
type Opener = (area: PostEntryArea, el: HTMLElement | null) => void;

let opener: Opener | null = null;

/** `BottomNav` が載っている間だけ登録する。戻り値で外す */
export function registerPostEntry(fn: Opener): () => void {
    opener = fn;
    return () => { if (opener === fn) opener = null; };
}

export function openPostEntry(area: PostEntryArea, el: HTMLElement | null): void {
    opener?.(area, el);
}
