"use client";

/**
 * パスワードを変える（iOS `ChangePasswordView`・板 Settings 20）。
 *
 * **すべての端末からログアウト**は Web だけの口（iOS に無い）。パスワードを変えても他の端末は
 * ログインしたまま（Cognito は変更で既存のトークンを失効させない）なので、同じ画面の下に置く
 * ——「誰かに入られたかも」と思った人が来るのはここ。消す操作ではないので危ない色にしない。
 */

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowPathIcon } from "@heroicons/react/24/outline";
import { useLocale } from "../../../i18n/context";
import { useToast } from "../../../../lib/hooks/useToast";
import { ROUTES } from "../../../../lib/routes";
import { changePassword, getCurrentEmail, signOutEverywhere } from "../../../../lib/auth/cognito";
import { passwordProblem } from "../../../../lib/auth/passwordRule";
import { BTN_LINE } from "../../../components/buttonStyles";
import { FORM_INPUT, FORM_LABEL, SubmitButton } from "../../../components/formParts";
import PasswordRules from "../../../components/PasswordRules";
import SectionHead from "../../../components/SectionHead";
import SendError from "../../../components/SendError";
import { actionProblem, ReloginButton, type Problem } from "../accountProblem";
import { SettingsShell } from "../SettingsParts";

export default function ChangePasswordPage() {
    const { locale } = useLocale();
    const en = locale === "en";
    return (
        <SettingsShell title={en ? "Change password" : "パスワードを変える"} section="account"
                       lead={en ? "Set a new password for logging in." : "ログインに使うパスワードを、新しい物に変えます。"}
                       guest={en ? "Log in to change your password." : "パスワードを変えるには、ログインが要ります。"}>
            <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-x-12">
                <PasswordForm en={en} />
                <SignOutAll en={en} />
            </div>
        </SettingsShell>
    );
}

function PasswordForm({ en }: { en: boolean }) {
    const { showToast } = useToast();
    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [busy, setBusy] = useState(false);
    /** 欄の下に出す誤り。`rule` は決まりに足りない（足りない物は下の一覧の印で分かる） */
    const [wrong, setWrong] = useState<"current" | "rule" | "same" | null>(null);
    const [problem, setProblem] = useState<Problem | null>(null);
    // パスワード管理（キーチェーン）がどのアカウントのパスワードかを知る手がかり（下の <form> の注記）
    const [email, setEmail] = useState<string | null>(null);
    const currentRef = useRef<HTMLInputElement | null>(null);
    const nextRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
        let aborted = false;
        void getCurrentEmail().then((e) => { if (!aborted) setEmail(e); });
        return () => { aborted = true; };
    }, []);

    const fail = (w: "current" | "rule" | "same") => { setWrong(w); (w === "current" ? currentRef : nextRef).current?.focus(); };

    const submit = async () => {
        if (busy || !current || !next) return;
        setWrong(null);
        setProblem(null);
        if (passwordProblem(next)) { fail("rule"); return; }
        if (next === current) { fail("same"); return; }
        setBusy(true);
        const r = await changePassword(current, next);
        setBusy(false);
        if (r.success) {
            // **打った中身を画面に残さない。** 次に誰かがこの端末を触ったとき、
            // 入力欄に残っていると読める（`type="password"` でも devtools で見える）
            setCurrent("");
            setNext("");
            showToast(en ? "Password changed" : "パスワードを変えました", "success");
        } else if (r.failure === "password") fail("current");
        else if (r.failure === "input") fail("rule");
        else setProblem(actionProblem(r.failure, en, en ? { message: "Couldn't change your password.", note: "Press again." } : { message: "パスワードを変えられませんでした。", note: "もう一度押してください。" }));
    };

    const nextWrong = wrong === "rule" ? (en ? "This password doesn't meet the rules below." : passwordProblem(next) ?? "このパスワードは使えません。決まりを見て、入れ直してください。") : wrong === "same" ? (en ? "That's your current password. Enter a different one." : "いまのパスワードと同じです。別のパスワードを入れてください。") : null;
    return (
        <section aria-labelledby="password-new">
            <SectionHead id="password-new" eyebrow={en ? "Password" : "パスワード"} title={en ? "Set a new password" : "新しいパスワードを決める"} />
            {/* **<form> で送り、ユーザー名の欄も置く。**
                iOS のパスワード管理（キーチェーン）は、フォームの送信と
                `autocomplete="username"` の欄を手がかりに「パスワードを
                更新しますか」と聞く。ボタンの onClick だけで送っていた頃は
                新しいパスワードを覚えず、次のログインで古い方が入って失敗した。
                ユーザー名の欄は見せない（`hidden` で支援技術からも外れる。読み取り専用）。 */}
            <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
                <input type="text" name="username" autoComplete="username" value={email ?? ""} readOnly hidden aria-label={en ? "Username" : "ユーザー名"} tabIndex={-1} />
                <label className={FORM_LABEL} htmlFor="settings-current-password">{en ? "Current password" : "いまのパスワード"}</label>
                {/* 「いまのもの」と伝える。付けないと新しい方を保存候補にされる */}
                <input ref={currentRef} id="settings-current-password" type="password" autoComplete="current-password"
                       aria-invalid={wrong === "current"} aria-describedby={wrong === "current" ? "settings-current-error" : undefined}
                       value={current} onChange={(e) => { setCurrent(e.target.value); if (wrong === "current") setWrong(null); }} readOnly={busy} className={FORM_INPUT} />
                {wrong === "current" && <SendError id="settings-current-error" className="mt-2" message={en ? "That isn't your current password.\nEnter it again." : "いまのパスワードが違います。\nもう一度入れてください。"} />}
                <label className={`${FORM_LABEL} mt-5`} htmlFor="settings-new-password">{en ? "New password" : "新しいパスワード"}</label>
                {/* **満たせないと進めない条件は、読み上げにも渡す** */}
                <input ref={nextRef} id="settings-new-password" type="password" autoComplete="new-password" aria-invalid={!!nextWrong} aria-describedby={`${nextWrong ? "settings-password-error " : ""}settings-password-rule`}
                       value={next} onChange={(e) => { setNext(e.target.value); if (wrong !== "current") setWrong(null); }} readOnly={busy} className={FORM_INPUT} />
                {nextWrong && <SendError id="settings-password-error" className="mt-2" message={nextWrong} />}
                <PasswordRules id="settings-password-rule" password={next} en={en} className="mt-2" />
                {problem && <SendError message={problem.message} note={problem.note} className="mt-5" />}
                {problem?.relogin
                    ? <ReloginButton en={en} className="mt-3 lg:w-[240px]" />
                    // **押せるのに必ず失敗する形にしない。** 空欄のうちは押しても往復するだけ
                    : <SubmitButton busy={busy} disabled={!current || !next} className={`${problem ? "mt-3" : "mt-6"} lg:w-[240px]`}>{en ? "Change password" : "パスワードを変える"}</SubmitButton>}
            </form>
        </section>
    );
}

/**
 * **パスワードを変えても他の端末は生きたまま**——Cognito はパスワードの
 * 変更で既存のトークンを失効させない。漏れたかもしれない端末を止める口
 */
function SignOutAll({ en }: { en: boolean }) {
    const router = useRouter();
    const { showToast } = useToast();
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<Problem | null>(null);

    const signOutAll = async () => {
        if (busy) return;
        setBusy(true);
        setProblem(null);
        const r = await signOutEverywhere();
        setBusy(false);
        if (r.success) {
            showToast(en ? "Logged out on all devices" : "すべての端末からログアウトしました", "success");
            // **ここもログアウトしている**ので、ログイン画面へ送る。
            // 残すと「ログイン中の顔のまま、押すたびに失敗する」状態になる
            router.replace(ROUTES.LOGIN);
            return;
        }
        // 欄は無いので、「入れた内容は残っています」の要る失敗（通信）も1つの文で言う
        setProblem(r.failure === "session" || r.failure === "limit"
            ? actionProblem(r.failure, en, { message: "" })
            : { message: en ? "Couldn't log out.\nPress again." : "ログアウトできませんでした。\nもう一度押してください。" });
    };

    return (
        <section aria-labelledby="password-devices" className="mt-12 lg:mt-0">
            <SectionHead id="password-devices" eyebrow={en ? "Logged-in devices" : "ログイン中の端末"} title={en ? "Log out everywhere" : "まとめてログアウト"} />
            <p className="m-0 text-sm text-text-2 whitespace-pre-line [word-break:auto-phrase]">
                {en
                    ? "This logs you out on every device, including this one.\nChanging your password alone doesn't log other devices out.\nUse this if someone else may have used your account."
                    : "この端末も含めて、すべての端末からログアウトします。\nパスワードを変えただけでは、ほかの端末はログインしたままです。\n誰かに使われたかもしれないときに押してください。"}
            </p>
            {problem && <SendError message={problem.message} note={problem.note} className="mt-4" />}
            {problem?.relogin
                ? <ReloginButton en={en} line className="mt-3 lg:w-auto" />
                : (
                    <button type="button" onClick={() => void signOutAll()} disabled={busy} aria-busy={busy || undefined} style={{ touchAction: "manipulation" }}
                            className={`${BTN_LINE} ${problem ? "mt-3" : "mt-4"} w-full lg:w-auto inline-flex items-center justify-center gap-2 transition hover:bg-white/5 disabled:opacity-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`}>
                        {busy && <ArrowPathIcon aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />}
                        {en ? "Log out on all devices" : "すべての端末からログアウトする"}
                    </button>
                )}
        </section>
    );
}
