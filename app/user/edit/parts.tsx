"use client";

import React from "react";
import Link from "next/link";
import { ChevronLeftIcon, ExclamationTriangleIcon, PencilIcon, PhotoIcon } from "@heroicons/react/24/outline";
import { ROUTES } from "../../../lib/routes";
import { BACK_BTN, FOCUS_RING, POST_H1, STICKY_ROW } from "../../components/postShape";
import { PAGE_BOX } from "../../components/spotListShape";
import { ErrorState, STATE_ACTION_CLASS, STATE_LAYOUT, StateMark, StateMessage, StateTitle } from "../../components/StateViews";

/** 写真を読んでいる間。静的な HTML に焼かれるのもこれ（題と写真と欄の骨組み） */
export function EditBones({ locale = "ja" }: { locale?: string }) {
    return (
        <main className="min-h-screen bg-bg text-white" aria-busy="true">
            <div className="h-14 lg:h-16" />
            <div className={`${PAGE_BOX} pt-5 lg:pt-0`}><h1 className={POST_H1}>{locale === "en" ? "Edit photo" : "写真を編集"}</h1></div>
            <div aria-hidden="true" className="mt-5 lg:mx-auto lg:mt-10 lg:grid lg:max-w-[1184px] lg:grid-cols-[minmax(0,1fr)_480px] lg:gap-16 lg:px-8">
                <div className="mx-4 h-[140px] w-[112px] rounded-field bg-surface-4 sm:mx-6 lg:mx-0 lg:aspect-[4/3] lg:h-auto lg:w-auto lg:rounded-xl" />
                <div className="mt-4 px-4 sm:px-6 lg:mt-0 lg:px-0 flex flex-col gap-4">
                    <div className="h-6 w-2/5 rounded-sm bg-surface-4" />
                    <div className="h-12 rounded-field bg-surface-4" />
                    <div className="h-28 rounded-field bg-surface-4" />
                </div>
            </div>
        </main>
    );
}

/** 開けないとき。失敗は読み直し、「無い」と「指定が無い」は写真を選び直す（板 Mypage_edit_sp_notfound） */
export function CannotOpen({ why, locale, mypageHref, onRetry }: {
    why: "failed" | "missing" | "unspecified";
    locale: "ja" | "en";
    mypageHref: string;
    onRetry: () => void;
}) {
    const en = locale === "en";
    const missing = why === "missing";
    return (
        <main className="min-h-screen bg-bg text-white">
            <div className={`${STICKY_ROW} relative border-b border-line lg:border-0`}>
                <div className={`${PAGE_BOX} flex items-center h-14 lg:h-16`}>
                    <Link href={mypageHref} prefetch={false} className={`${BACK_BTN} -ml-2`}>
                        <ChevronLeftIcon aria-hidden="true" className="w-4 h-4" />
                        {en ? "Back to my page" : "マイページに戻る"}
                    </Link>
                </div>
            </div>
            <div className="pt-6 lg:pt-10">
                {why === "failed" ? (
                    <ErrorState headingLevel={1} locale={locale} onRetry={onRetry}
                                title={en ? "Couldn't load the photo" : "写真を読み込めませんでした"}
                                safe={en ? "Your photo hasn't been deleted." : "写真は消えていません。"} />
                ) : (
                    <div className={STATE_LAYOUT} data-testid="state-empty">
                        <StateMark icon={missing ? PhotoIcon : PencilIcon} tone="accent" />
                        <StateTitle level={1} text={missing
                            ? (en ? "This photo wasn't found" : "この写真は見つかりませんでした")
                            : (en ? "Choose a photo to edit" : "編集する写真を選んでください")} />
                        <StateMessage>{missing
                            ? (en ? "It may have been deleted,\nor it may belong to another account." : "すでに削除したか、\n別のアカウントの写真かもしれません。")
                            : (en ? "Open one of your photos and press Edit\nto come to this screen." : "自分の写真のページで「編集する」を押すと、\nこの画面が開きます。")}</StateMessage>
                        <Link href={mypageHref} prefetch={false} className={`mt-2 ${STATE_ACTION_CLASS}`} style={{ touchAction: "manipulation" }}>
                            {en ? "Choose a photo on my page" : "マイページで写真を選ぶ"}
                        </Link>
                        <Link href={ROUTES.DRAFTS} prefetch={false}
                              className={`inline-flex items-center justify-center min-h-[44px] px-4 rounded-full text-[15px] font-semibold text-accent hover:text-accent-strong ${FOCUS_RING}`}>
                            {en ? "View drafts" : "下書きを見る"}
                        </Link>
                    </div>
                )}
            </div>
        </main>
    );
}

/** 英語しか無い題や説明を、この欄で直すと日本語として残ることの断り */
export function EnglishOnlyNote({ children }: { children: React.ReactNode }) {
    return (
        <p className="m-0 mb-2 flex items-start gap-1.5 text-xs leading-4 text-text-2">
            <ExclamationTriangleIcon aria-hidden="true" className="flex-none w-4 h-4 text-accent" />
            <span className="[word-break:auto-phrase]">{children}</span>
        </p>
    );
}
