import { useEffect, type RefObject } from "react";

/**
 * 出たら `ref` へフォーカスを移し、消えたら元の所へ戻す（地図のシートの閉じるボタン）。
 * 移さないと読み上げは出たことを知らせず、閉じるとフォーカスが body に落ちて次の Tab が頁の先頭からになる
 */
export function useReturnFocus(ref: RefObject<HTMLElement | null>): void {
    useEffect(() => {
        const before = document.activeElement as HTMLElement | null;
        ref.current?.focus({ preventScroll: true });
        return () => {
            if (before && before.isConnected && typeof before.focus === "function") before.focus({ preventScroll: true });
        };
    }, [ref]);
}
