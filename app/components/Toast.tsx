// app/components/Toast.tsx
// トースト通知コンポーネント

"use client";

import React, { useEffect, useRef } from "react";
import { XMarkIcon, CheckCircleIcon, ExclamationCircleIcon, InformationCircleIcon } from "@heroicons/react/24/outline";
import Link from "next/link";
import { useToast, type Toast as ToastType, type ToastUndo } from "../../lib/hooks/useToast";

const ACTION_CLASS = "inline-flex items-center justify-center min-h-[44px] px-2 -my-2 text-sm font-semibold text-link whitespace-nowrap rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 flex-shrink-0";

function ToastItem({ toast }: { toast: ToastType }) {
    const { removeToast } = useToast();
    const [isVisible, setIsVisible] = React.useState(false);
    const [isRemoving, setIsRemoving] = React.useState(false);
    const removeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        const timer = setTimeout(() => setIsVisible(true), 10);
        return () => clearTimeout(timer);
    }, []);

    // アンマウント時に削除タイマーをクリア
    useEffect(() => {
        return () => {
            if (removeTimerRef.current !== null) clearTimeout(removeTimerRef.current);
        };
    }, []);

    const handleClose = () => {
        setIsRemoving(true);
        removeTimerRef.current = setTimeout(() => {
            removeToast(toast.id);
        }, 300);
    };

    // アイコンを色付きの円バッジに包む（アプリ共通の質感）
    const getIcon = () => {
        switch (toast.type) {
            case "success":
                return <span className="w-7 h-7 rounded-full bg-success/15 flex items-center justify-center flex-shrink-0"><CheckCircleIcon className="w-[18px] h-[18px] text-success" /></span>;
            case "error":
                return <span className="w-7 h-7 rounded-full bg-danger/15 flex items-center justify-center flex-shrink-0"><ExclamationCircleIcon className="w-[18px] h-[18px] text-danger" /></span>;
            case "info":
                return <span className="w-7 h-7 rounded-full bg-accent/15 flex items-center justify-center flex-shrink-0"><InformationCircleIcon className="w-[18px] h-[18px] text-link" /></span>;
            default:
                return <span className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center flex-shrink-0"><InformationCircleIcon className="w-[18px] h-[18px] text-white/60" /></span>;
        }
    };

    const actions = (
        <>
            {/* 次の一手（未ログインの案内の「ログイン」など）。当たりは 44pt、色は黒い地の上の真鍮（`text-link`） */}
            {toast.action && ("onSelect" in toast.action ? (
                <button type="button" onClick={() => { removeToast(toast.id); (toast.action as ToastUndo).onSelect(); }}
                        data-testid="toast-undo" className={ACTION_CLASS} style={{ touchAction: "manipulation" }}>
                    {toast.action.label}
                </button>
            ) : (
                <Link
                    href={toast.action.href}
                    prefetch={false}
                    onClick={() => removeToast(toast.id)}
                    data-testid="toast-action"
                    className={ACTION_CLASS}
                    style={{ touchAction: "manipulation" }}
                >
                    {toast.action.label}
                </Link>
            ))}
            {/* 2つ目の一手（未ログインの案内の「ログイン」）。主の「新規登録」より控えめに text-2 の字。当たりは 44pt */}
            {toast.secondaryAction && (
                <Link
                    href={toast.secondaryAction.href}
                    prefetch={false}
                    onClick={() => removeToast(toast.id)}
                    data-testid="toast-secondary-action"
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-2 -my-2 text-sm text-text-2 hover:text-white whitespace-nowrap rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 flex-shrink-0"
                    style={{ touchAction: "manipulation" }}
                >
                    {toast.secondaryAction.label}
                </Link>
            )}
        </>
    );

    return (
        <div
            className={`
                bg-surface-2/90 ring-1 ring-line rounded-2xl pl-2.5 pr-3 py-2.5 min-w-[280px] max-w-[400px]
                ${toast.detail ? "items-start" : "items-center"} flex gap-2.5 shadow-2xl backdrop-blur-md
                transition-all duration-300 ease-out
                ${isVisible && !isRemoving ? "opacity-100 translate-y-0 scale-100" : "opacity-0 translate-y-3 scale-95"}
            `}
            role="alert"
            aria-live="polite"
        >
            {getIcon()}
            {toast.detail ? (
                // 説明つき（板 27d）: 文を2段にして、一手は文の下の段へ（1段に押し込むと文が細い列で何段にも折れる）
                <div className="flex-1 min-w-0">
                    <p className="text-sm text-white/90 leading-snug font-semibold">{toast.message}</p>
                    <p className="mt-0.5 text-xs text-text-2 leading-snug">{toast.detail}</p>
                    {(toast.action || toast.secondaryAction) && (
                        <div className="mt-1 -ml-2 flex flex-wrap items-center *:my-0">{actions}</div>
                    )}
                </div>
            ) : (
                <>
                    <p className="flex-1 text-sm text-white/90 leading-snug">{toast.message}</p>
                    {actions}
                </>
            )}
            <button
                onClick={handleClose}
                className="p-1.5 rounded-full hover:bg-white/10 active:scale-90 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 flex-shrink-0"
                aria-label="通知を閉じる"
            >
                <XMarkIcon className="w-4 h-4 text-white/50 hover:text-white/90" />
            </button>
        </div>
    );
}

export default function ToastContainer() {
    const { toasts } = useToast();

    if (toasts.length === 0) return null;

    return (
        <div
            className="fixed inset-x-0 z-[100] flex flex-col items-center gap-2 px-4 pointer-events-none"
            // **下部タブバー（と画面ごとの下の帯）の上に出す。** 以前は
            // ホームへ戻る帯のぶんしか空けておらず、タブバーの上に重なって、
            // 出ている間はタブが押せなかった（前面・`pointer-events-auto`）。
            // タブバーの高さは安全領域込みでバー自身が `--bottom-bar-h` に出す。
            // 出る前（と出ない画面）は同じ見積もり（`globals.css` の body と同じ式）
            style={{ bottom: "calc(var(--bottom-bar-h, calc(max(22px, env(safe-area-inset-bottom, 0px)) + 62px)) + var(--page-bar-h, 0px) + 16px)" }}
            aria-live="assertive"
        >
            {toasts.map((toast) => (
                <div key={toast.id} className="pointer-events-auto">
                    <ToastItem toast={toast} />
                </div>
            ))}
        </div>
    );
}
