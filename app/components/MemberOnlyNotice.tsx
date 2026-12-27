"use client";

import React from "react";
import Link from "next/link";
import { EnvelopeIcon, LockClosedIcon } from "@heroicons/react/24/outline";
import { ROUTES } from "../../lib/routes";
import { siteConfig } from "../../lib/utils/seo";
import { EmptyState, STATE_ACTION_CLASS, STATE_LAYOUT, StateMark, StateMessage, StateTitle } from "./StateViews";

/** 何の画面で出しているか。題だけが変わる */
export type MemberOnlyKind = "post" | "edit" | "album";
const TITLE: Record<MemberOnlyKind, { ja: string; en: string }> = {
    post: { ja: "まだ投稿できる状態に\nなっていません", en: "This account can't post yet" },
    edit: { ja: "まだ編集できる状態に\nなっていません", en: "This account can't edit photos yet" },
    album: { ja: "まだアルバムを使える状態に\nなっていません", en: "This account can't use albums yet" },
};

/**
 * ログイン済みなのに投稿の権限が無い人に出す（板 Upload_post_sp_noperm）。
 *
 * ログイン画面へは送り返さない——`/login` はログイン済みだと元のページへ押し返すので、**無限に往復**する。
 * 直す手段は連絡しか無いので、それを主のボタンにする。**宛先が未設定のときは出さない**
 * （プライバシーポリシーも同じ環境変数を見ていて「準備中です」と出す＝行き止まりが増えるだけ）
 */
export default function MemberOnlyNotice({ locale = "ja", kind = "post" }: { locale?: string; kind?: MemberOnlyKind }) {
    const en = locale === "en";
    const mail = siteConfig.contactEmail;
    const title = TITLE[kind][en ? "en" : "ja"];
    const message = en
        ? `Sign-up sometimes doesn't finish setting up the account.\nSigning in again won't fix it.\n${mail ? "Get in touch and we'll set it up for you." : "The site owner has to set it up."}`
        : `登録の最後の処理が終わらなかったときに起きます。\nログインし直しても直りません。\n${mail ? "ご連絡いただければ、こちらで設定します。" : "運営側での設定が必要です。"}`;
    const home = en ? "Back to home" : "ホームに戻る";
    return (
        <main className="min-h-screen bg-bg text-white pt-10 lg:pt-16">
            {mail ? (
                <div className={STATE_LAYOUT}>
                    <StateMark icon={LockClosedIcon} tone="accent" />
                    <StateTitle text={title} level={1} />
                    <StateMessage>{message}</StateMessage>
                    <a href={`mailto:${mail}`} className={`mt-2 gap-2 ${STATE_ACTION_CLASS}`}>
                        <EnvelopeIcon aria-hidden="true" style={{ width: 20, height: 20 }} />
                        {en ? "Contact us" : "問い合わせる"}
                    </a>
                    <Link href={ROUTES.HOME} prefetch={false}
                          className="inline-flex items-center justify-center min-h-[44px] px-4 text-[15px] font-semibold text-accent hover:text-accent-strong focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded-full">
                        {home}
                    </Link>
                </div>
            ) : (
                <EmptyState icon={LockClosedIcon} title={title} headingLevel={1} message={message} action={{ label: home, href: ROUTES.HOME }} />
            )}
        </main>
    );
}
