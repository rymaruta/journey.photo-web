"use client";
import React, { useEffect, useRef } from "react";
import type { Locale } from "@/lib/data/photos";
import { BTN_LINE } from "../buttonStyles";

const SHORTCUTS = [
    { keys: ["←", "→"], ja: "前の写真、次の写真", en: "Previous or next photo" },
    { keys: ["Esc"], ja: "閉じる", en: "Close" },
    { keys: ["H"], ja: "いいねする、取り消す", en: "Like or unlike" },
    { keys: ["?"], ja: "この手引きを出す", en: "Show this help" },
];

type Props = { locale: Locale; onClose: () => void };

/**
 * キーボードの手引き（板 Home_modal_pc の「別の形」）。Escape はモーダルの側が受けて、手引きだけを閉じる。
 * モーダルの中に置く（外へ出すと、モーダルの Tab の閉じ込めの外になる）
 */
export default function ModalKeyboardHelp({ locale, onClose }: Props) {
    const en = locale === "en";
    const closeRef = useRef<HTMLButtonElement | null>(null);
    useEffect(() => {
        const back = document.activeElement as HTMLElement | null;
        closeRef.current?.focus({ preventScroll: true });
        return () => back?.focus?.({ preventScroll: true });
    }, []);
    return (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 p-4" onClick={(e) => { e.stopPropagation(); onClose(); }}>
            <div role="dialog" aria-labelledby="modal-keys-title"
                 className="max-h-full w-[320px] max-w-full overflow-y-auto rounded-3xl bg-surface-5 p-6 text-white ring-1 ring-inset ring-line shadow-[0_24px_64px_rgb(0_0_0/0.6)] story-media-in"
                 onClick={(e) => e.stopPropagation()}>
                <h2 id="modal-keys-title" className="m-0 text-lg font-semibold">{en ? "Keyboard controls" : "キーボードの操作"}</h2>
                <ul className="m-0 mt-2 list-none divide-y divide-line p-0">
                    {SHORTCUTS.map(({ keys, ja, en: enText }) => (
                        <li key={ja} className="flex min-h-[44px] items-center justify-between gap-4 text-sm">
                            <span className="flex gap-1.5">
                                {keys.map((k) => (
                                    <kbd key={k} className="inline-flex h-7 min-w-9 items-center justify-center rounded-md bg-chip px-2 font-sans ring-1 ring-inset ring-line-strong">{k}</kbd>
                                ))}
                            </span>
                            <span className="text-text-2">{en ? enText : ja}</span>
                        </li>
                    ))}
                </ul>
                <p className="m-0 mt-3 text-xs text-text-3">{en ? "On a phone, swipe down to close." : "スマホでは、下へなぞると閉じます。"}</p>
                <button ref={closeRef} type="button" onClick={onClose}
                        className={`mt-4 w-full ${BTN_LINE} hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}>
                    {en ? "Close" : "閉じる"}
                </button>
            </div>
        </div>
    );
}
