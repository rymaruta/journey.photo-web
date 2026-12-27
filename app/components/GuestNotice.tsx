"use client";

import React from "react";
import Link from "next/link";
import { LockClosedIcon } from "@heroicons/react/24/outline";
import { STATE_ACTION_CLASS, STATE_LAYOUT, StateMark, StateMessage, StateTitle } from "./StateViews";
import { signInAskActions } from "../../lib/auth/signupBenefits";

/**
 * **ログインした人だけの画面を、ログインしないで開いた人への案内**（板 Settings_top_sp_guest・2026-12-26）。
 * 何も言わずにログインの頁へ移さず、何の画面かと次の一手を出す。登録やログインの後は、開こうとした頁へ戻る（`next`）。
 * まだ登録していない人が多いので、登録が主
 */
export default function GuestNotice({ title, message, note, locale = "ja" }: {
    /** 見えない h1（頁の題のまま） */
    title: string;
    message: string;
    /** ボタンの下の、灰の1文 */
    note?: string;
    locale?: string;
}) {
    const en = locale === "en";
    // ログインの確かめが終わってから描く（＝ブラウザの中）ので、今の URL をそのまま読める
    const { action, secondaryAction } = signInAskActions(locale, typeof window === "undefined" ? null : window.location.pathname + window.location.search);
    return (
        <>
            <h1 className="sr-only">{title}</h1>
            <div className={`${STATE_LAYOUT} pt-24`} data-testid="guest-notice">
                <StateMark icon={LockClosedIcon} tone="accent" />
                <StateTitle text={en ? "Log in to see this" : "ログインすると見られます"} level={2} />
                <StateMessage>
                    {`${message}\n${en ? "You'll come back to this page after you sign up or log in." : "登録やログインの後は、この画面に戻ります。"}`}
                </StateMessage>
                <Link href={action.href} prefetch={false} className={`mt-2 ${STATE_ACTION_CLASS}`} style={{ touchAction: "manipulation" }}>{action.label}</Link>
                <Link href={secondaryAction.href} prefetch={false}
                      className="inline-flex items-center justify-center min-h-[44px] px-3 rounded text-[15px] leading-5 text-text-2 no-underline hover:text-white transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                      style={{ touchAction: "manipulation" }}>
                    {secondaryAction.label}
                </Link>
                {note && <p className="m-0 mt-3 text-sm leading-5 text-text-3 whitespace-pre-line">{note}</p>}
            </div>
        </>
    );
}
