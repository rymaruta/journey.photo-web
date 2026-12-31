"use client";

import React, { useEffect, useRef, useState } from "react";
import {
    ArrowTopRightOnSquareIcon, ArrowUpOnSquareIcon, ChatBubbleOvalLeftIcon, LinkIcon, PaperAirplaneIcon,
} from "@heroicons/react/24/outline";
import { useEscapeKey } from "@/lib/hooks/useEscapeKey";
import { useToast } from "@/lib/hooks/useToast";
import { track, type ShareContentType } from "@/lib/utils/analytics";
import { copyToClipboard, shareToLine, shareToTwitter, shareUrl } from "@/lib/utils/share";
import { BTN_LINE } from "./buttonStyles";
import SheetFrame from "./SheetFrame";

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";
/** `lg`（64rem）から上は小さい窓、それより狭ければ下から出るシート */
const WIDE = "(min-width: 64rem)";

/**
 * **「共有する」ボタンと、いつも同じ4つの行き先**（2026-12-26 の板・撮影地の頁）。
 *
 *     共有する（端末の共有の窓。使えない端末では行ごと出さない）
 *     リンクをコピーする / X で共有する / LINE で共有する（外へ出る印）
 *
 * スマホは下から出るシート、PC はボタンの下の小さい窓。LINE は日本語の表示だけ。
 * `compact` は字の無い丸い印だけのボタン（集約の頁の右上）。`dialogLabel` は窓の名前（既定は撮影地）
 */
export default function ShareMenu({ url, title, text, contentType, locale, className = "", compact = false, dialogLabel }: {
    url: string; title: string; text: string; contentType: ShareContentType; locale: "ja" | "en"; className?: string; compact?: boolean; dialogLabel?: string;
}) {
    const en = locale === "en";
    const { showToast } = useToast();
    const [open, setOpen] = useState<null | "sheet" | "popover">(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const close = () => setOpen(null);

    useEscapeKey(open === "popover", () => { setOpen(null); buttonRef.current?.focus(); });
    useEffect(() => {
        if (open !== "popover") return;
        rootRef.current?.querySelector<HTMLElement>("[data-share-row]")?.focus();
        const onDown = (e: PointerEvent) => {
            if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(null);
        };
        document.addEventListener("pointerdown", onDown);
        return () => document.removeEventListener("pointerdown", onDown);
    }, [open]);

    const failed = (message: string) =>
        showToast(message, "error", undefined, undefined, undefined, en ? "Please try again." : "もう一度お試しください。");
    const copied = () => showToast(en ? "Link copied" : "リンクをコピーしました");

    const native = async () => {
        const result = await shareUrl(url, title, text, contentType);
        // shared と cancelled（利用者が閉じた）は何も出さない
        if (result === "copied") copied();
        else if (result === "failed") failed(en ? "Couldn't share" : "共有できませんでした");
    };
    const copy = async () => {
        if (await copyToClipboard(url)) {
            track("share", { method: "copy", content_type: contentType });
            copied();
        } else {
            failed(en ? "Couldn't copy the link" : "リンクをコピーできませんでした");
        }
    };

    const canShare = open !== null && typeof navigator !== "undefined" && typeof navigator.share === "function";
    const rows: Array<{ key: string; label: string; icon: typeof LinkIcon; run: () => void; external?: boolean }> = [
        ...(canShare ? [{ key: "share", label: en ? "Share" : "共有する", icon: ArrowUpOnSquareIcon, run: () => void native() }] : []),
        { key: "copy", label: en ? "Copy link" : "リンクをコピーする", icon: LinkIcon, run: () => void copy() },
        { key: "x", label: en ? "Share on X" : "X で共有する", icon: PaperAirplaneIcon, run: () => shareToTwitter(url, title, contentType), external: true },
        ...(en ? [] : [{ key: "line", label: "LINE で共有する", icon: ChatBubbleOvalLeftIcon, run: () => shareToLine(url, title, contentType), external: true }]),
    ];
    const list = (
        <ul className="m-0 p-0 divide-y divide-line" style={{ listStyle: "none" }}>
            {rows.map(({ key, label, icon: Icon, run, external }) => (
                <li key={key} className="m-0 p-0">
                    <button type="button" data-share-row onClick={() => { close(); buttonRef.current?.focus(); run(); }}
                            className={`flex w-full min-h-[52px] items-center gap-3 rounded text-left text-base text-white hover:text-white/80 transition-colors ${FOCUS}`}
                            style={{ touchAction: "manipulation" }}>
                        <Icon className="h-5 w-5 flex-shrink-0 text-text-2" aria-hidden />
                        <span className="min-w-0 flex-1">{label}</span>
                        {external && (
                            <>
                                <span className="sr-only">{en ? "(opens another site)" : "（別のサイトを開きます）"}</span>
                                <ArrowTopRightOnSquareIcon className="h-4 w-4 flex-shrink-0 text-text-3" aria-hidden />
                            </>
                        )}
                    </button>
                </li>
            ))}
        </ul>
    );
    const label = dialogLabel ?? (en ? "Share this place" : "この撮影地を共有する");

    return (
        <div ref={rootRef} className={`relative ${className}`}
             // Tab で窓の外へ出たら閉じる（開いたまま下の中身に被さらない）。別の窓へ移っただけ（行き先なし）では閉じない
             onBlur={(e) => { if (open === "popover" && e.relatedTarget && !rootRef.current?.contains(e.relatedTarget)) close(); }}>
            <button ref={buttonRef} type="button" aria-haspopup="dialog" aria-expanded={open !== null}
                    aria-label={compact ? label : undefined}
                    onClick={() => setOpen((v) => (v ? null : window.matchMedia?.(WIDE)?.matches ? "popover" : "sheet"))}
                    className={compact
                        ? "inline-flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                        : `${BTN_LINE} inline-flex w-full items-center justify-center gap-2 whitespace-nowrap hover:bg-white/5 active:scale-[0.98] transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg`}
                    style={{ touchAction: "manipulation" }}>
                <ArrowUpOnSquareIcon className="h-5 w-5 flex-shrink-0" aria-hidden />
                {!compact && (en ? "Share" : "共有する")}
            </button>
            {open === "popover" && (
                <div role="dialog" aria-label={label} data-testid="share-popover"
                     className="absolute right-0 top-full z-30 mt-2 w-72 rounded-2xl bg-surface-5 px-4 py-1 ring-1 ring-inset ring-line shadow-[0_24px_64px_rgb(0_0_0/0.6)]">
                    {list}
                </div>
            )}
            {open === "sheet" && (
                <SheetFrame label={label} onClose={close} openerRef={buttonRef} testId="share-sheet">
                    {list}
                    <button type="button" onClick={close} className={`${BTN_LINE} mt-3 inline-flex w-full items-center justify-center ${FOCUS}`} style={{ minHeight: 50, touchAction: "manipulation" }}>
                        {en ? "Close" : "閉じる"}
                    </button>
                </SheetFrame>
            )}
        </div>
    );
}
