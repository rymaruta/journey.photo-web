"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowPathIcon, ChevronLeftIcon, ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { useIsWide } from "../../lib/hooks/useIsWide";
import { AUTH_REQUIRED_MESSAGE, SESSION_EXPIRED_MESSAGE } from "../../lib/utils/api";
import { BTN_FILL } from "./buttonStyles";

/** 行の中の塗り（副ボタンと同じ 44。行の高さ 56 に収める） */
const BAR = "min-h-[44px] px-[20px] text-[15px] font-semibold rounded-full lg:min-w-[120px]";

/**
 * **編集の頁の「保存する」**（板 Mypage_profile・Mypage_highlights）。写真のある画面なので白の塗り。
 * 保存している間は言葉を替えず、前に印を足す。押せない間も消さずに薄くする（`aria-disabled`。押した人のフォーカスを失わせない）
 */
export function SaveButton({ locale, onSave, busy = false, disabled = false, size = "bar", className = "" }: {
    locale: string;
    onSave: () => void;
    busy?: boolean;
    disabled?: boolean;
    /** `bar` 帯の中の 44 ／ `page` 頁の中の 50 */
    size?: "bar" | "page";
    className?: string;
}) {
    const off = busy || disabled;
    return (
        <button
            type="button"
            onClick={() => { if (!off) onSave(); }}
            aria-disabled={off || undefined}
            className={`inline-flex flex-shrink-0 items-center justify-center gap-2 bg-primary text-ink hover:brightness-110 active:scale-[0.98] transition aria-disabled:opacity-40 aria-disabled:cursor-default focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${size === "bar" ? BAR : BTN_FILL} ${className}`}
            style={{ touchAction: "manipulation" }}
        >
            {busy && <ArrowPathIcon aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />}
            {locale === "en" ? "Save" : "保存する"}
        </button>
    );
}

export type SaveProblemText = { title: string; message: string };

/**
 * 保存できなかったときの言葉。理由があれば先に、書いた物が残っていることを後に。
 * `retry` は押し直せば通りうる失敗（通信、サーバー）。入れ方の間違いは理由だけを言う
 */
export function saveProblemOf(reason: string, locale: string, retry: boolean): SaveProblemText {
    const en = locale === "en";
    const kept = en ? "Nothing you entered is lost. Press Save again." : "書いた内容は残っています。もう一度「保存する」を押してください。";
    const head = reason && !/[。．.!！?？]$/.test(reason) ? `${reason}${en ? "." : "。"}` : reason;
    return {
        title: reason === AUTH_REQUIRED_MESSAGE || reason === SESSION_EXPIRED_MESSAGE
            ? (en ? "You are signed out" : "ログインが切れました")
            : (en ? "Couldn't save" : "保存できませんでした"),
        message: retry ? [head, kept].filter(Boolean).join(en ? " " : "") : head,
    };
}

/** 書きかけがある間にログインが切れたとき（別のタブでログアウトした、など） */
export function signedOutProblem(locale: string): SaveProblemText {
    return locale === "en"
        ? { title: "You are signed out", message: "This can't be saved yet. Sign in again in another tab, then save." }
        : { title: "ログインが切れました", message: "この内容はまだ保存できません。別のタブでログインし直してから、もう一度「保存する」を押してください。" };
}

/** 保存できなかった知らせ。「保存する」のすぐ下に、消えずに出る（下から出る知らせは数秒で消える） */
export function SaveProblem({ title, message, className = "" }: SaveProblemText & { className?: string }) {
    return (
        <div role="alert" data-testid="save-problem"
             className={`flex items-start gap-3 rounded-xl bg-bg px-4 py-3.5 ring-1 ring-inset ring-danger ${className}`}>
            <ExclamationTriangleIcon aria-hidden="true" className="mt-px h-5 w-5 flex-shrink-0 text-danger" />
            <div className="min-w-0 flex-1">
                <p className="m-0 text-sm font-semibold text-danger">{title}</p>
                <p className="m-0 mt-1 text-sm text-text-2 [word-break:auto-phrase]">{message}</p>
            </div>
        </div>
    );
}

/**
 * **編集の頁の上の行**。スマホは「戻る」と `action` が、上の帯のすぐ下に貼り付く（高さ 56）。
 * PC は「戻る」だけの行（64）で、`stuckTitle` を渡した頁は題が見えなくなると低い1行（戻る、題、`action`）になって貼り付く。
 * PC で頁が動いていない間の `action` は、頁の側（題の右、左の列）に置く——`onStuckChange` で受け取って描き分ける。
 * `below` は行のすぐ下に出す物（保存できなかった知らせ）。行と一緒に貼り付くので、下まで送っていても見える
 */
export default function EditBar({ href, label, onClick, action, below, stuckTitle, stuck = false }: {
    href: string;
    label: string;
    onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
    action?: React.ReactNode;
    below?: React.ReactNode;
    stuckTitle?: string;
    /** 題が見えなくなったか（`useHeadOutOfView`）。PC だけで使う */
    stuck?: boolean;
}) {
    return (
        <div className={`${action || stuckTitle ? "sticky top-[var(--header-h)] z-30" : ""} -mx-4 sm:-mx-6 lg:-mx-8 bg-bg px-4 sm:px-6 lg:px-8 border-b border-line ${stuck ? "" : "lg:border-transparent"}`}
             data-testid="edit-bar">
            <div className="flex h-14 items-center justify-between gap-4 lg:h-16">
                <Link
                    href={href}
                    prefetch={false}
                    onClick={onClick}
                    className="-ml-1 lg:-ml-[5px] inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-md pr-2 text-base text-white no-underline hover:text-white/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                    style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                >
                    <ChevronLeftIcon aria-hidden="true" className="-ml-1 h-5 w-5 flex-shrink-0 lg:ml-0" />
                    {label}
                </Link>
                {stuck && stuckTitle && (
                    <p aria-hidden="true" className="m-0 hidden min-w-0 flex-1 truncate text-center font-serif text-lg font-bold lg:block">{stuckTitle}</p>
                )}
                {action}
            </div>
            {below && <div className="pb-3 lg:ml-auto lg:max-w-[560px]">{below}</div>}
        </div>
    );
}

/** 題の箱（`ref`）が、上の帯と `EditBar` の下へ隠れたか。PC の幅だけ（スマホはいつも行の中に `action` がある） */
export function useHeadOutOfView<T extends HTMLElement>(): { ref: React.RefObject<T | null>; wide: boolean; stuck: boolean } {
    const ref = useRef<T>(null);
    const wide = useIsWide();
    const [out, setOut] = useState(false);
    useEffect(() => {
        const el = ref.current;
        if (!wide || !el || typeof IntersectionObserver !== "function") return;
        // 72（上の帯）＋ 64（この行）
        const io = new IntersectionObserver(([e]) => setOut(!e.isIntersecting), { rootMargin: "-136px 0px 0px 0px" });
        io.observe(el);
        return () => io.disconnect();
    }, [wide]);
    return { ref, wide, stuck: wide && out };
}
