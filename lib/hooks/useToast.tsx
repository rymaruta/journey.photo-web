// lib/hooks/useToast.tsx
// トースト通知機能用のカスタムフック

import { createContext, useContext, useState, useCallback, useEffect, useRef, useMemo, ReactNode } from "react";

export type ToastType = "success" | "error" | "info";

export type Toast = {
    id: string;
    message: string;
    type: ToastType;
    duration?: number;
    /** 案内の次の一手（「ログイン」など）。内部の頁への遷移だけ（`href` はサイト内の絶対パス） */
    action?: ToastAction | ToastUndo;
    /** 2つ目の一手（未ログインの案内の「ログイン」。主の `action` は「新規登録」・札 journey.photo-ios#630） */
    secondaryAction?: ToastAction;
    /** 主の文の下に置く小さな説明（2026-12-16・板 27d）。あるときは一手を文の下の段に並べる */
    detail?: string;
};

export type ToastAction = { label: string; href: string };
/** その場でやり直す一手（「元に戻す」）。頁は移らない */
export type ToastUndo = { label: string; onSelect: () => void };

type ToastContextType = {
    toasts: Toast[];
    showToast: (message: string, type?: ToastType, duration?: number, action?: ToastAction | ToastUndo, secondaryAction?: ToastAction, detail?: string) => void;
    removeToast: (id: string) => void;
};

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

    // アンマウント時に全タイマーをクリア
    useEffect(() => {
        const timers = timersRef.current;
        return () => { timers.forEach(clearTimeout); };
    }, []);

    const showToast = useCallback((message: string, type: ToastType = "success", duration: number = 3000, action?: ToastAction | ToastUndo, secondaryAction?: ToastAction, detail?: string) => {
        const id = Math.random().toString(36).substring(2, 9);
        const newToast: Toast = { id, message, type, duration, ...(action ? { action } : {}), ...(secondaryAction ? { secondaryAction } : {}), ...(detail ? { detail } : {}) };

        setToasts((prev) => [...prev, newToast]);

        if (duration > 0) {
            const timer = setTimeout(() => {
                setToasts((prev) => prev.filter((t) => t.id !== id));
                timersRef.current.delete(id);
            }, duration);
            timersRef.current.set(id, timer);
        }
    }, []);

    // 手動クローズ時はタイマーもキャンセル
    const removeToast = useCallback((id: string) => {
        const timer = timersRef.current.get(id);
        if (timer !== undefined) {
            clearTimeout(timer);
            timersRef.current.delete(id);
        }
        setToasts((prev) => prev.filter((t) => t.id !== id));
    }, []);

    const value = useMemo(() => ({ toasts, showToast, removeToast }), [toasts, showToast, removeToast]);

    return (
        <ToastContext.Provider value={value}>
            {children}
        </ToastContext.Provider>
    );
}

export function useToast() {
    const context = useContext(ToastContext);
    if (!context) {
        throw new Error("useToast must be used within a ToastProvider");
    }
    return context;
}
