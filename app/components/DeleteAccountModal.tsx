"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowPathIcon, ChatBubbleLeftIcon, StarIcon, UserIcon, UsersIcon, XMarkIcon } from "@heroicons/react/24/outline";
import type { DeleteAccountFailure } from "@/app/auth/context";
import type { Locale } from "@/lib/data/photos";
import { ROUTES } from "@/lib/routes";
import { BTN_FILL, BTN_LINE } from "./buttonStyles";
import { FORM_INPUT } from "./formParts";
import SendError from "./SendError";
import SheetFrame from "./SheetFrame";

type Props = {
    isOpen: boolean;
    /**
     * 閉じたときにフォーカスを戻す先（「アカウントの削除」の行）。
     * **省略可能にしない。** 省くと、閉じたときにフォーカスが頁の頭に落ちる
     */
    openerRef: React.RefObject<HTMLButtonElement | null>;
    onClose: () => void;
    onConfirm: () => void;
    /** ログインし直す（`failure` が `session` か `accountOnly` のとき） */
    onRelogin: () => void;
    locale: Locale;
    deleting: boolean;
    /** 前の失敗の訳。あっても窓は閉じず、打った字も残す */
    failure: DeleteAccountFailure | null;
    /** Pro の人。定期購入は削除しても止まらないと言う */
    pro: boolean;
};

const BTN = "w-full lg:w-auto inline-flex items-center justify-center gap-2 transition aria-disabled:opacity-50 aria-disabled:cursor-default focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const LINE = `${BTN} ${BTN_LINE} hover:bg-white/5`;
/** 主が上（PC は右端）、やめるが下（左） */
const BUTTONS = "flex flex-col gap-3 lg:flex-row-reverse";
const FILL = `${BTN} ${BTN_FILL} lg:min-h-[44px] lg:px-[20px] lg:text-[15px]`;
const touch = { touchAction: "manipulation" } as const;

/**
 * **消えるものと残るもの。** `api-user/src/account.ts` が実際に消す物から、使う人がいちばん気にする物を抜き出した
 * （全部の一覧はプライバシーポリシーの11章）。サーバーの消す物を変えたら、ここと11章も見直す
 */
const GONE: ReadonlyArray<{ ja: string; en: string }> = [
    { ja: "投稿した写真とストーリー、付いたコメント", en: "Your photos and stories, and the comments on them" },
    { ja: "プロフィール、フォロー中といいねの一覧", en: "Your profile, who you follow, and your likes" },
    { ja: "行きたい場所、自分だけの旅行プラン", en: "Your wishlist places and trip plans only you are in" },
    { ja: "作った共同アルバム、自分の側のメッセージ", en: "Shared albums you made, and your side of messages" },
];
const KEPT: ReadonlyArray<{ icon: typeof UserIcon; ja: string; en: string }> = [
    { icon: UserIcon, ja: "ほかの人の写真に書いたコメント。\n名前は「退会したユーザー」と出ます", en: "Comments you wrote on other people's photos.\nYour name shows as a deleted account" },
    { icon: ChatBubbleLeftIcon, ja: "相手の側に残るメッセージ。\n名前は「退会したユーザー」と出ます", en: "Messages on the other person's side.\nYour name shows as a deleted account" },
    { icon: UsersIcon, ja: "仲間がいる旅行プラン。仲間に引き継がれます", en: "Trip plans with companions. They're passed on to them" },
];
const KEPT_PRO = {
    ja: "Pro の定期購入。支払いは止まりません。\nApp Store の設定で解約してください",
    en: "Your Pro subscription. Payments don't stop.\nCancel it in your App Store settings",
};

/** もう一度押せば続けられる失敗。アカウントが残っているかを必ず言う */
const RETRY_COPY = {
    offline: { ja: "電波が届いていません。アカウントはまだ残っています。\n電波が戻ったら、もう一度お試しください。", en: "You're offline. Your account is still here.\nTry again when you're back online." },
    unreachable: { ja: "通信できませんでした。アカウントはまだ残っています。\n通信を確かめて、もう一度お試しください。", en: "Couldn't connect. Your account is still here.\nCheck your connection and try again." },
    stopped: { ja: "削除が途中で止まりました。\nアカウントはまだ残っています。\n写真の一部は消えていることがあります。\n時間をおいて、もう一度お試しください。", en: "Deletion stopped partway.\nYour account is still here.\nSome of your photos may already be gone.\nPlease try again later." },
} as const;
/** もう一度押しても失敗する物。欄を外し、ログインし直す道だけを出す */
const RELOGIN_COPY = {
    accountOnly: { title: { ja: "アカウントの削除だけが残っています", en: "Only the account itself is left" }, text: { ja: "写真とプロフィールは削除しました。\nログインし直して、もう一度削除してください。", en: "Your photos and profile were deleted.\nLog in again, then delete your account once more." } },
    session: { title: { ja: "ログインが切れました", en: "You've been logged out" }, text: { ja: "アカウントはまだ残っています。\nログインし直して、もう一度削除してください。", en: "Your account is still here.\nLog in again, then delete it once more." } },
} as const;

/**
 * アカウントの削除の確認（板 Settings_delete・2026-12-26）。スマホは下からのシート、PC は幅 400 の中央の窓。
 * 取り消せないので、決めた語を打つまで押せない。開くたびに入力を空から始めたいので、中身は開閉で作り直す
 */
export default function DeleteAccountModal({ isOpen, ...rest }: Props) {
    return isOpen ? <Inner {...rest} /> : null;
}

function Inner({ onClose, onConfirm, onRelogin, locale, deleting, failure, pro, openerRef }: Omit<Props, "isOpen">) {
    const lang = locale === "en" ? "en" : "ja";
    const en = lang === "en";
    const word = en ? "DELETE" : "削除";
    const [typed, setTyped] = useState("");
    // 欄に当てるとスマホではキーボードが説明を隠すので、最初は題に当てる
    const titleRef = useRef<HTMLHeadingElement | null>(null);
    const relogin = failure === "accountOnly" || failure === "session" ? RELOGIN_COPY[failure] : null;
    // 窓は開いたまま中身だけが替わり、押したボタンが消える（`SheetFrame` が当てるのは開いた時だけ）
    const swapped = !!relogin;
    useEffect(() => { if (swapped) titleRef.current?.focus({ preventScroll: true }); }, [swapped]);
    const title = relogin ? relogin.title[lang] : en ? "Delete your account?" : "アカウントを削除しますか";
    const ready = typed.trim() === word && !deleting;
    const heading = <h2 ref={titleRef} tabIndex={-1} className="m-0 mt-3 lg:mt-0 text-lg font-semibold text-white focus:outline-hidden">{title}</h2>;

    if (relogin) {
        return (
            <SheetFrame label={title} onClose={onClose} openerRef={openerRef} initialFocusRef={titleRef}>
                {heading}
                <SendError message={relogin.text[lang]} className="mt-3" />
                <div className={`${BUTTONS} mt-5`}>
                    <button type="button" onClick={onRelogin} className={`${FILL} bg-accent-fill text-ink hover:brightness-110`} style={touch}>
                        {en ? "Log in again" : "ログインし直す"}
                    </button>
                    <button type="button" onClick={onClose} className={LINE} style={touch}>{en ? "Close" : "閉じる"}</button>
                </div>
            </SheetFrame>
        );
    }

    const kept = pro ? [{ icon: StarIcon, ...KEPT_PRO, strong: true }, ...KEPT] : KEPT;
    const item = "flex items-start gap-2.5 text-sm leading-5";
    return (
        // 消している間は閉じさせない（閉じても続くので、「やめた」つもりの削除がそのまま通る）
        <SheetFrame label={title} onClose={onClose} closable={!deleting} openerRef={openerRef} initialFocusRef={titleRef}>
            {heading}
            <p className="m-0 mt-2 text-base font-semibold text-white">{en ? "You can't undo this." : "削除すると、元に戻せません。"}</p>
            <p className="m-0 mt-4 text-xs font-semibold text-text-3">{en ? "What's deleted" : "消えるもの"}</p>
            <ul className="m-0 mt-1.5 p-0 list-none flex flex-col gap-1.5">
                {GONE.map((g) => <li key={g.ja} className={`${item} text-white`}><XMarkIcon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-text-3" /><span>{g[lang]}</span></li>)}
            </ul>
            <p className="m-0 mt-3.5 text-xs font-semibold text-text-3">{en ? "What stays" : "残るもの"}</p>
            <ul className="m-0 mt-1.5 p-0 list-none flex flex-col gap-1.5">
                {kept.map((k) => (
                    <li key={k.ja} className={`${item} ${"strong" in k ? "text-white" : "text-text-2"}`}>
                        <k.icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-text-3" /><span className="whitespace-pre-line">{k[lang]}</span>
                    </li>
                ))}
            </ul>
            {/* 別のタブで開く。ここで移ると、確認の途中の窓が消える */}
            <Link href={`${ROUTES.PRIVACY}#section-11`} prefetch={false} target="_blank" rel="noopener"
                  className="mt-1 inline-flex items-center min-h-[44px] rounded text-sm font-semibold text-accent no-underline hover:text-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent" style={touch}>
                {en ? "See what else stays in the Privacy Policy" : "ほかに残る記録をプライバシーポリシーで見る"}
            </Link>
            {/* 低い画面では説明の所だけが送れて、欄とボタンは見えたまま */}
            <div className="sticky -bottom-8 lg:-bottom-6 -mx-5 lg:-mx-6 -mb-8 lg:-mb-6 px-5 lg:px-6 pt-2 pb-8 lg:pb-6 bg-surface-5">
                {/* 打つ語を言う文そのものを欄の名前にする（別の aria-label を付けると、何を打つかが読み上げられない） */}
                <label className="block mb-1.5 text-sm font-semibold text-white" htmlFor="delete-account-confirm">
                    {en ? `Type ${word} to confirm` : `確認のため、「${word}」と入力してください`}
                </label>
                <input id="delete-account-confirm" type="text" value={typed} onChange={(e) => setTyped(e.target.value)} disabled={deleting}
                       autoComplete="off" autoCapitalize={en ? "characters" : undefined} placeholder={word} className={FORM_INPUT} />
                {failure && !deleting && <SendError message={RETRY_COPY[failure as keyof typeof RETRY_COPY][lang]} className="mt-4" />}
                <div className={`${BUTTONS} mt-4`}>
                    <button type="button" onClick={ready ? onConfirm : undefined} aria-disabled={!ready || undefined} aria-busy={deleting || undefined}
                            className={`${FILL} bg-danger-fill text-white hover:brightness-110 aria-disabled:hover:brightness-100`} style={touch}>
                        {deleting && <ArrowPathIcon aria-hidden="true" className="h-5 w-5 motion-safe:animate-spin" />}
                        {en ? "Delete account" : "アカウントを削除する"}
                    </button>
                    <button type="button" onClick={deleting ? undefined : onClose} aria-disabled={deleting || undefined} className={LINE} style={touch}>
                        {en ? "Cancel" : "やめる"}
                    </button>
                </div>
            </div>
        </SheetFrame>
    );
}
