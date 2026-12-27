"use client";

import React, { useEffect, useRef } from "react";
import type { AccountFailure } from "../../../lib/auth/cognito";
import { useRelogin } from "../../../lib/hooks/useRelogin";
import { isOffline } from "../../../lib/utils/networkCopy";
import { BTN_FILL, BTN_LINE } from "../../components/buttonStyles";

/** メールとパスワードの頁で共通の、欄のせいではない失敗の文（板 Settings 19、20）。ボタンのすぐ上に出す */
export type Problem = { message: string; note?: string; relogin?: boolean };

export function actionProblem(failure: AccountFailure, en: boolean, failed: Problem): Problem {
    if (failure === "session") {
        return { message: en ? "You've been logged out.\nPlease log in again." : "ログインが切れました。\nログインし直してください。", relogin: true };
    }
    if (failure === "limit") {
        return en ? { message: "Too many attempts.", note: "Wait a while, then press again." }
            : { message: "回数が多すぎます。", note: "しばらく待ってから、もう一度押してください。" };
    }
    if (failure === "network") {
        const kept = en ? "What you entered is still here.\n" : "入れた内容は残っています。\n";
        return isOffline()
            ? { message: en ? "You're offline." : "電波が届いていません。", note: kept + (en ? "Press again when you're back online." : "電波が戻ったら、もう一度押してください。") }
            : { message: en ? "Couldn't connect." : "通信できませんでした。", note: kept + (en ? "Check your connection, then press again." : "通信を確かめて、もう一度押してください。") };
    }
    return failed;
}

/** ログインが切れていたときに、押しても失敗するボタンと入れ替える */
export function ReloginButton({ en, line, className = "" }: { en: boolean; line?: boolean; className?: string }) {
    const relogin = useRelogin();
    const ref = useRef<HTMLButtonElement | null>(null);
    // 押したボタンが消えるとフォーカスが頁の頭に落ちるので、受け取る（ほかの欄に居る人からは奪わない）
    useEffect(() => { if (document.activeElement === document.body) ref.current?.focus(); }, []);
    return (
        <button ref={ref} type="button" onClick={() => void relogin()} style={{ touchAction: "manipulation" }}
                className={`w-full inline-flex items-center justify-center transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent ${line ? `${BTN_LINE} hover:bg-white/5` : `${BTN_FILL} bg-accent-fill text-ink hover:brightness-110`} ${className}`}>
            {en ? "Log in again" : "ログインし直す"}
        </button>
    );
}
