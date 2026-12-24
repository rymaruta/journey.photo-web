import { useEffect } from "react";

/** 上の帯の行き先と「投稿する」に付ける印（`HeaderLinks`・`HeaderNav`） */
export const HEADER_PRESS_ATTR = { "data-header-press": "" } as const;

/**
 * **PC の上の帯を押したら、開いている ☰ とお知らせを閉じる**（2026-12-24）。
 *
 * どちらの覆いも上の帯の後ろにあるので、開いたまま行き先や「投稿する」を押せる。☰ は「パスが変わったら閉じる」を
 * 持つが、今いる頁と同じ行き先ではパスが変わらず、お知らせは移った先でも開いたまま残っていた。
 */
export function useCloseOnHeaderPress(open: boolean, close: () => void): void {
    useEffect(() => {
        if (!open) return;
        const onClick = (e: MouseEvent) => {
            if (e.target instanceof Element && e.target.closest("[data-header-press]")) close();
        };
        document.addEventListener("click", onClick, true);
        return () => document.removeEventListener("click", onClick, true);
    }, [open, close]);
}
