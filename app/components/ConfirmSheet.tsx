"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useEscapeKey } from "../../lib/hooks/useEscapeKey";
import { useFocusTrap } from "../../lib/hooks/useFocusTrap";
import { lockBodyScroll, unlockBodyScroll } from "../../lib/utils/scrollLock";

type Props = {
    open: boolean;
    /** 読み上げの名前。`showTitle` を付けると、画面にも1行目として出す */
    title: string;
    showTitle?: boolean;
    message: ReactNode;
    /** 戻せない側（赤い文字） */
    confirmLabel: string;
    /** 安全な側。開いたときの最初のフォーカスはこちら */
    cancelLabel: string;
    onConfirm: () => void;
    onCancel: () => void;
};

/**
 * **進む前に一度だけ聞くシート**（下から出る。PC は真ん中）。
 *
 * 写真の編集の「保存していない変更があります」の形をそのまま部品にした（2026-12-21）。
 * コメントを消すとき、プロフィールの編集から戻るとき、旅行プランの日程を離れるときも同じ形で聞く。
 *
 * - 地を押す、Escape、安全な側のボタンは、どれも `onCancel`
 * - Tab は中に閉じ込める。裏のボタンは見えないまま Enter で押せてしまう
 * - `body` の直下に出す。置いた所の重なりの順や `transform` に左右されない
 */
export default function ConfirmSheet(props: Props) {
    if (!props.open || typeof document === "undefined") return null;
    return createPortal(<Sheet {...props} />, document.body);
}

function Sheet({ title, showTitle, message, confirmLabel, cancelLabel, onConfirm, onCancel }: Props) {
    const sheetRef = useRef<HTMLDivElement | null>(null);
    const cancelRef = useRef<HTMLButtonElement | null>(null);
    useEscapeKey(true, onCancel);
    useFocusTrap(true, sheetRef, undefined, cancelRef);
    useEffect(() => {
        lockBodyScroll();
        return () => unlockBodyScroll();
    }, []);

    return (
        <div
            ref={sheetRef}
            // safe-area は**クラスで**足す（インライン style だと `sm:pb-0` が効かなくなる）
            className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 px-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] sm:pb-0"
            // ポータルの中のクリックも React の親へ伝わるので、置いた所の操作に触れさせない
            onClick={(e) => { e.stopPropagation(); onCancel(); }}
            role="dialog"
            aria-modal="true"
            aria-label={title}
        >
            <div className="w-full max-w-[340px] space-y-2" onClick={(e) => e.stopPropagation()}>
                <div className="rounded-2xl bg-surface-2/95 backdrop-blur-xl overflow-hidden">
                    <div className="px-4 py-3.5 text-center text-[13px] leading-snug">
                        {showTitle && <p className="mb-1 font-semibold text-white/90">{title}</p>}
                        <p className="text-white/55 break-words">{message}</p>
                    </div>
                    <button
                        type="button"
                        onClick={onConfirm}
                        className="w-full py-3.5 border-t border-line text-danger text-[17px] font-semibold hover:bg-white/5 active:bg-white/10 transition"
                        style={{ touchAction: "manipulation" }}
                    >
                        {confirmLabel}
                    </button>
                </div>
                <button
                    ref={cancelRef}
                    type="button"
                    onClick={onCancel}
                    className="w-full py-3.5 rounded-2xl bg-surface-2/95 backdrop-blur-xl text-white text-[17px] font-semibold hover:bg-white/5 active:bg-white/10 transition"
                    style={{ touchAction: "manipulation" }}
                >
                    {cancelLabel}
                </button>
            </div>
        </div>
    );
}
