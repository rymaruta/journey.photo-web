"use client";
import React from "react";
import type { Locale } from "@/lib/data/photos";
import { BTN_LINE } from "../buttonStyles";

const SHORTCUTS = [
    { keys: ["←", "→"], ja: "前の写真、次の写真", en: "Previous and next photo" },
    { keys: ["Esc"], ja: "閉じる", en: "Close" },
    { keys: ["H"], ja: "いいねする、取り消す", en: "Like or remove your like" },
    { keys: ["?"], ja: "この手引きを出す", en: "Show this guide" },
];

type Props = { locale: Locale; onClose: () => void };

/** 「?」で出る操作の手引き。札の外、Esc、「閉じる」のどれでも消える（Esc は `GalleryModal` 側） */
export default function ModalKeyboardHelp({ locale, onClose }: Props) {
    const en = locale === "en";
    return (
        <div
            className="absolute inset-0 z-30 flex items-center justify-center bg-black/65 px-4"
            onClick={(e) => { e.stopPropagation(); onClose(); }}
        >
            <div
                className="bg-surface-2 ring-1 ring-inset ring-line-strong rounded-3xl p-6 w-full max-w-[320px] shadow-2xl story-media-in"
                onClick={(e) => e.stopPropagation()}
                data-testid="modal-keyboard-help"
            >
                <h3 className="m-0 font-serif font-bold text-white" style={{ fontSize: "17px", lineHeight: "24px" }}>
                    {en ? "Keyboard controls" : "キーボードの操作"}
                </h3>
                <ul className="m-0 p-0 mt-3 list-none divide-y divide-line">
                    {SHORTCUTS.map(({ keys, ja, en: label }) => (
                        <li key={keys.join()} className="flex items-center justify-between gap-4 min-h-[44px]">
                            <span className="flex gap-1">
                                {keys.map((k) => (
                                    <kbd key={k} className="inline-flex items-center justify-center min-w-[28px] h-[28px] px-2 rounded-md bg-chip ring-1 ring-inset ring-line-strong text-white font-sans"
                                         style={{ fontSize: "13px", lineHeight: "18px" }}>{k}</kbd>
                                ))}
                            </span>
                            <span className="text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>{en ? label : ja}</span>
                        </li>
                    ))}
                </ul>
                <p className="m-0 mt-3 text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>
                    {en ? "On a phone, swipe down to close." : "スマホでは、下へなぞると閉じます。"}
                </p>
                <button type="button" onClick={onClose}
                        className={`${BTN_LINE} w-full mt-4 hover:bg-white/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}>
                    {en ? "Close" : "閉じる"}
                </button>
            </div>
        </div>
    );
}
