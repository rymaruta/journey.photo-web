"use client";

/**
 * メールアドレスを変える（Web だけの口・板 Settings 19）。
 *
 * **メールがログインID**（プールの `AliasAttributes` が email）なので、変える手段が無いと
 * 「メールを変えた人はアカウントごと失う」。iOS の設定には無いが、Web では外さない。
 *
 * **2段**——新しいアドレスにコードを送り、そのコードで確定する。確定するまで古いアドレスで
 * ログインできる（プールの `AttributesRequireVerificationBeforeUpdate` が効いている。
 * 本番に入っていることは `diagnose` で実測した）。
 */

import React, { useEffect, useRef, useState } from "react";
import { EnvelopeIcon } from "@heroicons/react/24/outline";
import { useLocale } from "../../../i18n/context";
import { useToast } from "../../../../lib/hooks/useToast";
import { getCurrentEmail, startEmailChange, confirmEmailChange } from "../../../../lib/auth/cognito";
import { FORM_HELP, FORM_INPUT, FORM_LABEL, SubmitButton } from "../../../components/formParts";
import SectionHead from "../../../components/SectionHead";
import SendError from "../../../components/SendError";
import { CARD } from "../../../components/rowStyles";
import { actionProblem, ReloginButton, type Problem } from "../accountProblem";
import { SettingsShell } from "../SettingsParts";

/** コードを送った後、送り直せるまでの秒 */
const RESEND_WAIT = 60;
const TEXT_BTN = "min-h-[44px] rounded text-sm transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";

export default function ChangeEmailPage() {
    const { locale } = useLocale();
    const en = locale === "en";
    return (
        <SettingsShell
            title={en ? "Change email address" : "メールアドレスを変える"}
            section="account"
            lead={en ? "Change the email address you log in with." : "ログインに使うメールアドレスを変えます。"}
            guest={en ? "Log in to change your email address." : "メールアドレスを変えるには、ログインが要ります。"}
        >
            <EmailForm en={en} />
        </SettingsShell>
    );
}

function EmailForm({ en }: { en: boolean }) {
    const { showToast } = useToast();
    // **「まだ」と「読めなかった」を分ける。** `getCurrentEmail()` は失敗しても
    // `null` を返すので、初期値と同じにすると**「読み込み中」のまま永久に止まる**
    const [current, setCurrent] = useState<string | null | undefined>(undefined);
    const [address, setAddress] = useState("");
    const [code, setCode] = useState("");
    // コードを送った先。**送ったアドレスを覚えておく**（「どこに届いたか」を言い続けるため）。あれば手順2
    const [pending, setPending] = useState<string | null>(null);
    const [busy, setBusy] = useState<"send" | "confirm" | "resend" | null>(null);
    const [wait, setWait] = useState(0);
    /** 欄の下に出す誤り */
    const [fieldError, setFieldError] = useState<string | null>(null);
    /** ボタンの上に出す失敗 */
    const [problem, setProblem] = useState<Problem | null>(null);
    /** 「コードを送り直す」の下に出す失敗 */
    const [resendProblem, setResendProblem] = useState<Problem | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);

    // **変えたあとは読み直さない**——ID トークンは作られた時点の写しで、
    // 次に更新されるまで古い値のまま（`getCurrentEmail` のコメントを見よ）
    useEffect(() => {
        let aborted = false;
        void getCurrentEmail().then((e) => { if (!aborted) setCurrent(e); });
        return () => { aborted = true; };
    }, []);

    const waiting = wait > 0;
    useEffect(() => {
        if (!waiting) return;
        const t = setInterval(() => setWait((n) => Math.max(0, n - 1)), 1000);
        return () => clearInterval(t);
    }, [waiting]);

    // 手順が替わったら、次に入れる欄へ（最初に開いたときは当てない）
    const step = pending ? 2 : 1;
    const seenStep = useRef(1);
    useEffect(() => {
        if (seenStep.current === step) return;
        seenStep.current = step;
        inputRef.current?.focus();
    }, [step]);

    const clear = () => { setFieldError(null); setProblem(null); setResendProblem(null); };
    const wrongField = (message: string) => { setFieldError(message); inputRef.current?.focus(); };

    const send = async () => {
        const next = address.trim();
        if (busy || !next) return;
        clear();
        // いまのアドレスを読めていないときは比べずに進む（読めない事と変えられない事は別）
        if (next === current) {
            wrongField(en ? "That's your current address.\nEnter a different one." : "いまのアドレスと同じです。\n別のアドレスを入れてください。");
            return;
        }
        setBusy("send");
        const r = await startEmailChange(next);
        setBusy(null);
        if (r.success) {
            setPending(next);
            setCode("");
            setWait(RESEND_WAIT);
        } else if (r.failure === "input") {
            wrongField(en ? "That email address isn't valid." : "メールアドレスの形が正しくありません。");
        } else if (r.failure === "taken") {
            // **「登録済み」とは言わない。** 当てずっぽうに打った人に、他人の登録の有無を教えることになる
            wrongField(en ? "You can't use this address.\nEnter a different one." : "このアドレスは使えません。\n別のアドレスを入れてください。");
        } else {
            setProblem(actionProblem(r.failure, en, en
                ? { message: "Couldn't send the code.", note: "Press \"Send confirmation code\" again." }
                : { message: "確認コードを送れませんでした。", note: "もう一度「確認コードを送る」を押してください。" }));
        }
    };

    const confirm = async () => {
        if (busy) return;
        clear();
        if (!/^\d{6}$/.test(code.trim())) {
            wrongField(en ? "Enter the 6-digit code." : "6桁の数字を入れてください。");
            return;
        }
        setBusy("confirm");
        const r = await confirmEmailChange(code.trim());
        setBusy(null);
        if (r.success) {
            // **自分が知っている新しい値を出す**（トークンはまだ古い）
            setCurrent(pending);
            setPending(null);
            setAddress("");
            setCode("");
            showToast(en ? "Email address changed" : "メールアドレスを変えました", "success");
        } else if (r.failure === "code" || r.failure === "input") {
            wrongField(en ? "That code is wrong.\nCheck the number in the email." : "確認コードが違います。\nメールの数字と見比べてください。");
        } else if (r.failure === "expired") {
            wrongField(en ? "This code has expired. Press \"Resend code\"." : "確認コードの期限が切れています。「コードを送り直す」を押してください。");
        } else if (r.failure === "taken") {
            setProblem(en
                ? { message: "You can't use this address.", note: "Press \"Use a different address\" and enter another one." }
                : { message: "このアドレスは使えません。", note: "「別のアドレスにする」を押して、ほかのアドレスを入れてください。" });
        } else {
            setProblem(actionProblem(r.failure, en, en
                ? { message: "Couldn't change your email address.", note: "Press again." }
                : { message: "メールアドレスを変えられませんでした。", note: "もう一度押してください。" }));
        }
    };

    const resend = async () => {
        if (busy || waiting || !pending) return;
        clear();
        setBusy("resend");
        const r = await startEmailChange(pending);
        setBusy(null);
        if (r.success) {
            setCode("");
            setWait(RESEND_WAIT);
            // 押したボタンは待つ秒の字に替わる
            inputRef.current?.focus();
            showToast(en ? "Code sent again" : "確認コードを送り直しました", "success");
        } else if (r.failure === "session") {
            setProblem(actionProblem(r.failure, en, { message: "" }));
        } else if (r.failure === "limit") {
            setResendProblem(en
                ? { message: "You've reached the limit for resending.", note: "Wait a while, then press \"Resend code\" again." }
                : { message: "送り直しの回数の上限に達しました。", note: "時間をおいてから、もう一度\n「コードを送り直す」を押してください。" });
        } else {
            setResendProblem(actionProblem(r.failure, en, en
                ? { message: "Couldn't resend the code.", note: "Wait a moment, then press \"Resend code\" again." }
                : { message: "確認コードを送り直せませんでした。", note: "しばらくしてから、もう一度\n「コードを送り直す」を押してください。" }));
        }
    };

    const above = problem && <SendError message={problem.message} note={problem.note} className="mt-5" />;
    const gap = problem ? "mt-3" : "mt-5";
    return (
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_280px] lg:grid-rows-[auto_1fr] lg:gap-x-12">
            {/* 手順2のスマホでは、送った先のアドレスと紛れるので出さない */}
            <div className={`${CARD} ${pending ? "hidden lg:flex" : "flex"} items-center gap-3 min-h-[72px] px-4 py-3 mb-8 lg:mb-0 lg:col-start-2 lg:row-start-1 lg:self-start`}>
                <EnvelopeIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-accent" />
                <span className="min-w-0 flex-1">
                    <span className="block text-xs text-text-3">{en ? "Current email address" : "いまのメールアドレス"}</span>
                    {current === undefined
                        ? <span className="block mt-1.5 h-3.5 w-3/5 rounded bg-white/6"><span className="sr-only">{en ? "Loading" : "読み込み中"}</span></span>
                        : <span className={`block break-all text-base ${current ? "text-white" : "text-text-2"}`}>{current ?? (en ? "Couldn't load it" : "読み込めませんでした")}</span>}
                </span>
            </div>

            <form noValidate className="lg:col-start-1 lg:row-start-1 lg:row-span-2" onSubmit={(e) => { e.preventDefault(); void (pending ? confirm() : send()); }}>
                <SectionHead id="email-step" eyebrow={en ? `Step ${step} of 2` : `手順 ${step} / 2`}
                             title={pending ? (en ? "Enter the code" : "確認コードを入れる") : (en ? "Enter your new address" : "新しいアドレスを入れる")} />
                {!pending ? (
                    <>
                        <label className={FORM_LABEL} htmlFor="settings-new-email">{en ? "New email address" : "新しいメールアドレス"}</label>
                        {/* **本人の連絡先**なので `email`（パスワード管理を汚さない） */}
                        <input ref={inputRef} id="settings-new-email" type="email" autoComplete="email" inputMode="email"
                               aria-invalid={!!fieldError} aria-describedby={fieldError ? "settings-email-error" : "settings-email-note"}
                               value={address} onChange={(e) => { setAddress(e.target.value); setFieldError(null); }} readOnly={busy === "send"} className={FORM_INPUT} />
                        {fieldError
                            ? <SendError id="settings-email-error" message={fieldError} className="mt-2" />
                            : (
                                <p id="settings-email-note" className={`${FORM_HELP} [word-break:auto-phrase]`}>
                                    {en ? "We'll send a confirmation code to the new address." : "新しいアドレスに確認コードを送ります。"}<br className="hidden lg:block" />
                                    {en ? " Your current address keeps working until you enter the code." : "コードを入れ終わるまでは、いまのアドレスでログインできます。"}
                                </p>
                            )}
                        {above}
                        {problem?.relogin
                            ? <ReloginButton en={en} className="mt-3 lg:w-[240px]" />
                            : <SubmitButton busy={busy === "send"} disabled={!address.trim()} className={`${gap} lg:w-[240px]`}>{en ? "Send confirmation code" : "確認コードを送る"}</SubmitButton>}
                    </>
                ) : (
                    <>
                        <p className="m-0 text-sm text-text-2">{en ? "Code sent to" : "コードを送った先"}</p>
                        <p className="m-0 mb-4 break-all text-base font-semibold text-white">{pending}</p>
                        <label className={FORM_LABEL} htmlFor="settings-email-code">{en ? "Confirmation code (6 digits)" : "確認コード（6桁）"}</label>
                        <input ref={inputRef} id="settings-email-code" type="text" autoComplete="one-time-code" inputMode="numeric"
                               aria-invalid={!!fieldError} aria-describedby={fieldError ? "settings-code-error" : "settings-code-note"}
                               value={code} onChange={(e) => { setCode(e.target.value); setFieldError(null); }} readOnly={busy === "confirm"} className={`${FORM_INPUT} tracking-[0.15em]`} />
                        {fieldError
                            ? <SendError id="settings-code-error" message={fieldError} className="mt-2" />
                            : <p id="settings-code-note" className={FORM_HELP}>{en ? "The code works for 24 hours." : "届いたコードは24時間使えます。"}</p>}
                        {above}
                        {problem?.relogin
                            ? <ReloginButton en={en} className="mt-3 lg:w-[240px]" />
                            : <SubmitButton busy={busy === "confirm"} className={`${gap} lg:w-[240px]`}>{en ? "Change email address" : "メールアドレスを変える"}</SubmitButton>}
                        <div className="mt-1 flex items-center justify-between gap-4">
                            {/* **やめる道を残す。** コードが届かない人、打ち間違えた人がここで詰まらないように */}
                            <button type="button" onClick={() => { clear(); setPending(null); setCode(""); }} disabled={!!busy} className={`${TEXT_BTN} text-text-2 hover:text-white`} style={{ touchAction: "manipulation" }}>
                                {en ? "Use a different address" : "別のアドレスにする"}
                            </button>
                            {waiting
                                ? <p className="m-0 text-sm text-text-3 tabular-nums">{en ? `Resend in ${wait}s` : `送り直しは${wait}秒後から`}</p>
                                : (
                                    <button type="button" onClick={() => void resend()} disabled={!!busy} className={`${TEXT_BTN} font-semibold text-accent hover:text-accent-strong`} style={{ touchAction: "manipulation" }}>
                                        {en ? "Resend code" : "コードを送り直す"}
                                    </button>
                                )}
                        </div>
                        {resendProblem && <SendError message={resendProblem.message} note={resendProblem.note} className="mt-1" />}
                        <p className="m-0 mt-4 text-sm text-text-2 [word-break:auto-phrase] [overflow-wrap:anywhere]">
                            {en ? `Until you enter the code, log in with ${current ?? "your current address"}.` : `コードを入れ終わるまでは、${current ?? "いまのアドレス"} でログインできます。`}
                        </p>
                        <p className="m-0 mt-1 text-sm text-text-2">{en ? "If it doesn't arrive, check your spam folder." : "届かないときは、迷惑メールも見てください。"}</p>
                    </>
                )}
            </form>

            {!pending && (
                <p className="m-0 mt-6 lg:mt-4 text-sm text-text-2 [word-break:auto-phrase] lg:col-start-2 lg:row-start-2">
                    {en ? "It changes once you enter the code. From then on, log in with the new address." : "コードを入れると変わり、次から新しいアドレスでログインします。"}
                </p>
            )}
        </div>
    );
}
