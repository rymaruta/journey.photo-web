"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import UserAvatar from "./UserAvatar";
import { BTN_FILL, BTN_LINE } from "./buttonStyles";
import SheetFrame from "./SheetFrame";
import { SIGN_IN_ASK_LOGIN, SIGN_IN_ASK_SIGNUP, signupBenefitsLoginHref, signupBenefitsSignupHref } from "../../lib/auth/signupBenefits";
import { newFollowNonce, rememberFollowAfterLogin, clearFollowAfterLogin, withFollowMark } from "../../lib/utils/followAfterLogin";

type Props = {
    targetUserId: string;
    /** 表示名。無ければ見出しは「フォローするにはログイン」 */
    targetName?: string;
    /** @名（@ は付けずに渡す） */
    targetHandle?: string;
    locale: "ja" | "en";
    onClose: () => void;
    /** 閉じたときのフォーカスの戻り先＝押したフォローのボタン */
    restoreRef: React.RefObject<HTMLElement | null>;
};

/**
 * **ログインしていない人がフォローを押したときの案内の板**（札 journey.photo-ios#664、2026-11-20 判断）。
 *
 * owner「qr読み込んだあとにプロフィール遷移してフォローするボタン押すとログインしてくださいみたいな
 * ポップアップ出てくると思うけど、それのサイズが小さい気がして気付きにくいかも。ユーザビリティとか
 * 考えてブラッシュアップしてもいいよ」。以前は小さな info のトースト「フォローするにはログインしてください」
 * が出て消えるだけで、ログインしたあともフォローされていなかった。
 *
 * - 入れ物は `SheetFrame`（スマホは下から、PC は中央の札・板 Common_follow_login・2026-12-26）
 * - 中身は「誰を」（顔と名前）→ 見出し → 済むとどうなるか → 主「新規登録する」→ 副「ログインする」。閉じるは左上。
 *   登録が主なのは、押した人の多くがまだ登録していないため（ログインの案内のトーストと同じ並び）
 *   （デザインの板 03: シートは左上の「閉じる」、2026-11-13 owner 承認）
 * - 主ボタンは写真の無い黒地なので accent-fill（真鍮の塗りに墨）。高さは板の 50（主）と 44（副）
 * - 押した先はログイン・登録の頁のまま。戻り先（`next`）に合言葉を載せ、押した瞬間にこのタブへ印を書く。
 *   戻ってきた頁の `FollowAction` が両方を突き合わせて1回だけフォローする（`lib/utils/followAfterLogin.ts`）
 * - 閉じた人には印を書かない（書いてあれば消す）＝勝手にフォローしない
 *
 * フォローのボタンの全部の形（人の頁・写真の詳細・お知らせ・人を探す）が `FollowAction` の1本なので、
 * この板も1つだけ。
 */
export default function FollowLoginSheet({ targetUserId, targetName, targetHandle, locale, onClose, restoreRef }: Props) {
    const isJa = locale !== "en";
    /** 開いたとき最初に当てる先＝主の操作（閉じるから読み上げを始めない） */
    const primaryRef = useRef<HTMLAnchorElement | null>(null);
    const titleId = useId();
    // 合言葉は開くたびに作る。リンク先（`next`）に載せるので、押す前から決まっている必要がある。
    // **書くのは押したときだけ**（開いただけ・閉じた人の端末には残さない）
    const [nonce] = useState(newFollowNonce);
    const [here, setHere] = useState<string | null>(null);

    useEffect(() => {
        window.addEventListener("popstate", onClose);
        return () => window.removeEventListener("popstate", onClose);
    }, [onClose]);
    useEffect(() => {
        setHere(withFollowMark(window.location.pathname + window.location.search + window.location.hash, nonce));
    }, [nonce]);

    const close = () => {
        clearFollowAfterLogin();
        onClose();
    };
    const remember = () => rememberFollowAfterLogin(targetUserId, nonce);

    const name = targetName?.trim();
    const title = isJa
        ? (name ? `${name}さんをフォローするには\nログインしてください` : "フォローするには\nログインしてください")
        : (name ? `Log in to follow ${name}` : "Log in to follow");

    const button = "w-full inline-flex items-center justify-center no-underline active:scale-[0.98] transition focus:outline-none focus-visible:ring-2";
    return (
        <SheetFrame labelledBy={titleId} onClose={close} openerRef={restoreRef} initialFocusRef={primaryRef} testId="follow-login">
            <button
                type="button"
                onClick={close}
                data-testid="follow-login-close"
                className="-ml-1 lg:-mt-3 px-1 min-h-[44px] min-w-[44px] text-lg lg:text-base text-white hover:text-text-2 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                style={{ touchAction: "manipulation" }}
            >
                {isJa ? "閉じる" : "Close"}
            </button>
            <div className="mt-1 flex flex-col items-center text-center">
                <UserAvatar userId={targetUserId} name={targetName} username={targetHandle} className="w-16 h-16 ring-1 ring-line" iconClassName="w-8 h-8" />
                <h2 id={titleId} className="m-0 mt-3 max-w-full font-serif font-bold text-white text-xl break-words whitespace-pre-line text-balance">
                    {title}
                </h2>
                {targetHandle && <p className="m-0 mt-1 text-xs text-text-3 break-all">@{targetHandle}</p>}
                <p className="m-0 mt-3 text-sm text-text-2">
                    {isJa ? "登録かログインが済むと、そのままフォローします。" : "You'll follow them as soon as you sign up or log in."}
                </p>
            </div>
            <Link
                ref={primaryRef}
                href={signupBenefitsSignupHref(here, "follow")}
                prefetch={false}
                onClick={remember}
                data-testid="follow-login-signup"
                className={`mt-6 ${button} ${BTN_FILL} bg-accent-fill text-ink hover:brightness-110 focus-visible:ring-white`}
                style={{ touchAction: "manipulation" }}
            >
                {SIGN_IN_ASK_SIGNUP[locale]}
            </Link>
            <Link
                href={signupBenefitsLoginHref(here, "follow")}
                prefetch={false}
                onClick={remember}
                data-testid="follow-login-login"
                className={`mt-3 ${button} ${BTN_LINE} hover:bg-white/5 focus-visible:ring-accent`}
                style={{ touchAction: "manipulation" }}
            >
                {SIGN_IN_ASK_LOGIN[locale]}
            </Link>
        </SheetFrame>
    );
}
