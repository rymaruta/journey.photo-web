"use client";

import React from "react";
import Link from "next/link";
import {
    ArrowPathIcon, ArrowTopRightOnSquareIcon, CameraIcon, ChevronRightIcon, EyeIcon, ExclamationTriangleIcon,
    InformationCircleIcon, LockClosedIcon, MapPinIcon, PencilSquareIcon, PhotoIcon, PlusIcon,
} from "@heroicons/react/24/outline";
import type { PhotoKind } from "../../../lib/utils/photoKind";
import { ROUTES } from "../../../lib/routes";
import { signInAskActions } from "../../../lib/auth/signupBenefits";
import { PHOTO_LIMIT_PER_USER } from "../../../lib/utils/uploadLimits";
import { BTN_FILL, BTN_LINE, INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "../../components/buttonStyles";
import { PAGE_BOX } from "../../components/spotListShape";
import { EmptyState, StateMark } from "../../components/StateViews";
import NoticeBand from "../../components/NoticeBand";

/** 写真がどう入ったか（`count` は画面に入った枚数） */
export type Arrival = { kind: "draft" | "shared"; count: number } | { kind: "shareFailed" };

export const UPLOAD_TITLE = { ja: "新規投稿", en: "New post" } as const;
/** スマホは上の行の真ん中（17）、PC は大きい題 */
export const UPLOAD_H1 = "m-0 font-serif font-bold text-white text-[17px] leading-6 lg:text-[32px] lg:leading-[38px]";

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const NOTICE_LINK = `inline-flex items-center gap-1 min-h-[44px] font-semibold text-accent hover:text-accent-strong rounded ${FOCUS}`;
/** `<label>` の中の見えない file 入力へ焦点が来たときの輪 */
const LABEL_FOCUS = "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-bg";

/** ログインと権限を確かめている間。静的な HTML に焼かれるのもこれ（題と札の骨組み） */
export function UploadBones({ locale = "ja" }: { locale?: string }) {
    return (
        <main className="min-h-screen bg-bg text-white" aria-busy="true">
            <div className="hidden h-16 lg:block" />
            <div className={PAGE_BOX}>
                <h1 className={`${UPLOAD_H1} flex h-14 items-center justify-center lg:block lg:h-auto`}>{UPLOAD_TITLE[locale === "en" ? "en" : "ja"]}</h1>
                <div aria-hidden="true" className="mt-4 lg:mx-auto lg:mt-10 lg:max-w-[560px]">
                    <div className="h-[280px] rounded-2xl bg-surface-4" />
                    <div className="mt-4 h-3.5 w-[60%] rounded-sm bg-surface-4" />
                </div>
            </div>
        </main>
    );
}

/** ログインしていない人へ。自動では送らず、理由と2つの道を出す（戻り先は今の URL＝観光スポットの引き継ぎも残る） */
export function UploadGuest({ locale }: { locale: string }) {
    const en = locale === "en";
    const path = typeof window === "undefined" ? ROUTES.UPLOAD : window.location.pathname + window.location.search;
    return (
        <main className="min-h-screen bg-bg text-white pt-10 lg:pt-16">
            <EmptyState
                icon={LockClosedIcon}
                headingLevel={1}
                title={en ? "Log in to post" : "投稿にはログインが要ります"}
                message={en
                    ? "Once you sign up or log in,\nyou can publish your photos.\nWe'll bring you back here."
                    : "新規登録かログインのあと、\nあなたの写真を公開できます。\n終わると、この画面に戻ります。"}
                {...signInAskActions(locale, path, "upload")}
                testId="upload-guest"
            />
        </main>
    );
}

type PickProps = { onPick: (e: React.ChangeEvent<HTMLInputElement>) => void; disabled?: boolean; isJa: boolean };

/**
 * 「写真を撮る」（背面カメラを直に開く）。選ぶ方とは別の入力にする。
 * 入力は `hidden` にしない——`display:none` だとフォーカスできず、キーボードの人が写真を選べない
 */
export function CameraButton({ onPick, disabled, isJa, block }: PickProps & { block?: boolean }) {
    return (
        <label htmlFor="camera-input" aria-disabled={disabled || undefined}
               className={`${block ? "w-full" : "flex-none"} whitespace-nowrap inline-flex items-center justify-center gap-2 ${BTN_LINE} hover:bg-white/10 transition-colors cursor-pointer aria-disabled:opacity-40 aria-disabled:cursor-default ${LABEL_FOCUS}`}
               style={{ touchAction: "manipulation" }}>
            <CameraIcon aria-hidden="true" className="w-5 h-5" />
            {isJa ? "写真を撮る" : "Take a photo"}
            <input id="camera-input" type="file" accept="image/*" capture="environment" className="sr-only" onChange={onPick} disabled={disabled} />
        </label>
    );
}

/** 小さい写真の列の終わりの「追加する」 */
export function AddPhotosTile({ onPick, disabled, isJa }: PickProps) {
    return (
        <label htmlFor="files-input" aria-disabled={disabled || undefined}
               className={`flex-none flex flex-col items-center justify-center gap-1 w-[64px] h-[80px] rounded-md border border-dashed border-[#666] text-text-2 hover:border-accent transition-colors cursor-pointer aria-disabled:opacity-40 aria-disabled:cursor-default ${LABEL_FOCUS}`}
               style={{ touchAction: "manipulation" }}>
            <PlusIcon aria-hidden="true" className="w-5 h-5" />
            <span className="text-xs leading-4">{isJa ? "追加する" : "Add"}</span>
            <input id="files-input" type="file" multiple accept="image/*" className="sr-only" onChange={onPick} disabled={disabled} />
        </label>
    );
}

/** 写真を選ぶ前の札。上限に届いている人には、選ぶボタンの代わりに理由と次の一手 */
export function PickCard({ onPick, disabled, isJa, full, mypageHref }: PickProps & { full: boolean; mypageHref: string }) {
    const limit = PHOTO_LIMIT_PER_USER.toLocaleString("en-US");
    return (
        <div className="flex flex-col items-center text-center rounded-2xl border border-dashed border-[#666] px-5 pt-8 pb-6">
            <StateMark icon={PhotoIcon} tone="accent" />
            <p className="m-0 mt-3 font-serif font-bold text-white text-[20px] leading-[26px] tabular-nums [word-break:auto-phrase]">
                {full ? (isJa ? `上限の${limit}枚に届きました` : `You've reached the ${limit}-photo limit`)
                    : (isJa ? "投稿する写真を選んでください" : "Choose photos to post")}
            </p>
            <p className="m-0 mt-2 text-sm text-text-2">
                {full ? (isJa ? "写真を削除すると、また投稿できます。" : "Delete a photo to make room.")
                    : (isJa ? "何枚でも一度に選べます。1枚50MBまで。" : "Pick as many as you like. Up to 50MB each.")}
            </p>
            {full ? (
                <Link href={mypageHref} prefetch={false} className={`mt-5 w-full inline-flex items-center justify-center ${BTN_FILL} bg-accent-fill text-ink hover:brightness-110 transition ${FOCUS}`}>
                    {isJa ? "マイページで写真を選ぶ" : "Choose from your profile"}
                </Link>
            ) : (
                <>
                    <label htmlFor="files-input" className={`mt-5 w-full inline-flex items-center justify-center gap-2 ${BTN_FILL} bg-accent-fill text-ink hover:brightness-110 transition cursor-pointer ${LABEL_FOCUS}`}
                           style={{ touchAction: "manipulation" }}>
                        <PlusIcon aria-hidden="true" className="w-5 h-5" />
                        {isJa ? "写真を選ぶ" : "Choose photos"}
                        <input id="files-input" type="file" multiple accept="image/*" className="sr-only" onChange={onPick} disabled={disabled} />
                    </label>
                    <div className="mt-3 w-full"><CameraButton onPick={onPick} disabled={disabled} isJa={isJa} block /></div>
                </>
            )}
        </div>
    );
}

/** 書きかけの置き場への入口。件数は通信が増えるので出さない */
export function DraftsRow({ isJa }: { isJa: boolean }) {
    return (
        <Link href={ROUTES.DRAFTS} prefetch={false}
              className={`mt-3 flex min-h-[52px] items-center gap-2.5 rounded-2xl bg-surface px-4 text-white no-underline ring-1 ring-inset ring-line hover:bg-white/5 transition-colors ${FOCUS}`}
              style={{ touchAction: "manipulation" }}>
            <PencilSquareIcon aria-hidden="true" className="flex-none w-5 h-5 text-text-2" />
            <span className="flex-1 text-[15px] leading-5">{isJa ? "下書き" : "Drafts"}</span>
            <ChevronRightIcon aria-hidden="true" className="flex-none w-4 h-4 text-text-3" />
        </Link>
    );
}

/** 写真を選んだあとに何を書くかを、選ぶ前に見せる */
export function WhatComesNext({ isJa, daily }: { isJa: boolean; daily: boolean }) {
    const rows = [
        daily ? { icon: PencilSquareIcon, title: isJa ? "ひとこと" : "Caption", note: isJa ? "書かなくても投稿できます。" : "Optional." }
            : { icon: MapPinIcon, title: isJa ? "撮影地、題、説明、カテゴリ、タグ" : "Place, title, description, category, tags", note: isJa ? "書かなくても投稿できます。" : "All optional." },
        { icon: EyeIcon, title: isJa ? "公開範囲" : "Who can see it", note: isJa ? "全体、フォロワー、親しい友達から選べます。" : "Everyone, your followers, or your close friends." },
    ];
    return (
        <div className="mt-4">
            <h2 className="m-0 text-sm font-semibold text-text-2">{isJa ? "写真を選んだあとに決めること" : "What you'll decide next"}</h2>
            <ul className="list-none m-0 mt-1 p-0 divide-y divide-line">
                {rows.map(({ icon: Icon, title, note }) => (
                    <li key={title} className="flex items-center gap-3 min-h-14 py-2">
                        <Icon aria-hidden="true" className="flex-none w-5 h-5 text-accent" />
                        <div className="min-w-0">
                            <p className="m-0 text-sm leading-[18px] font-semibold">{title}</p>
                            <p className="m-0 text-xs leading-4 text-text-3">{note}</p>
                        </div>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** 旅か日常か（ラジオの組。矢印キーでも選べる）。選んだ側の地が滑る */
export function KindSwitch({ value, onChange, isJa, disabled }: { value: PhotoKind; onChange: (k: PhotoKind) => void; isJa: boolean; disabled: boolean }) {
    return (
        <fieldset disabled={disabled} className="relative m-0 flex min-w-0 border-0 p-0 disabled:opacity-50" data-testid="upload-kind">
            <legend className="sr-only">{isJa ? "旅か日常か" : "Trips or Daily"}</legend>
            <span aria-hidden="true" className="absolute inset-0 rounded-xl bg-surface ring-1 ring-inset ring-line" />
            <span aria-hidden="true" className={`absolute left-1 inset-y-1 w-[calc(50%-4px)] rounded-lg bg-surface-3 transition-transform duration-300 motion-reduce:transition-none ${value === "daily" ? "translate-x-full" : ""}`} />
            {([["trip", isJa ? "旅" : "Trips"], ["daily", isJa ? "日常" : "Daily"]] as const).map(([k, label]) => (
                <label key={k} className={`relative flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-xl text-[15px] leading-5 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${value === k ? "text-accent font-semibold" : "text-text-2"}`}
                       style={{ touchAction: "manipulation" }}>
                    <input type="radio" name="post-kind" value={k} checked={value === k} onChange={() => onChange(k)} className="sr-only" />
                    {label}
                </label>
            ))}
        </fieldset>
    );
}

/** 観光スポット・元の写真の札（題の下）。右の小さいボタンで外す */
export function OriginCard({ lead, eyebrow, title, note, action, actionLabel, onAction, disabled, testId }: {
    lead: React.ReactNode; eyebrow?: string; title?: string; note?: React.ReactNode;
    action: string; actionLabel?: string; onAction: () => void; disabled?: boolean; testId: string;
}) {
    return (
        <div className="flex items-center gap-3 rounded-2xl bg-surface ring-1 ring-inset ring-line px-4 py-3" data-testid={testId}>
            {lead}
            <div className="min-w-0 flex-1">
                {eyebrow && <p className="m-0 text-xs leading-4 text-text-3">{eyebrow}</p>}
                {title && <p className="m-0 text-[15px] leading-[22px] font-semibold truncate">{title}</p>}
                {note && <p className="m-0 text-xs leading-4 text-text-2 [word-break:auto-phrase] [text-wrap:pretty]">{note}</p>}
            </div>
            <button type="button" onClick={onAction} disabled={disabled} aria-label={actionLabel}
                    className={`flex-none ${INLINE_BTN} ${INLINE_LINE}`} style={{ ...INLINE_BTN_STYLE, minWidth: "72px", touchAction: "manipulation" }}>
                {action}
            </button>
        </div>
    );
}

/** 写真がどう入ったかの帯 */
export function ArrivalBand({ arrival, isJa }: { arrival: Arrival; isJa: boolean }) {
    if (arrival.kind === "shareFailed") {
        return (
            <NoticeBand icon={ExclamationTriangleIcon} role="alert" testId="upload-arrival">
                <p className="m-0 whitespace-pre-line">{isJa ? "共有された写真を読み取れませんでした。\n下のボタンから選んでください。" : "Couldn't read the shared photos.\nPlease choose them with the button below."}</p>
            </NoticeBand>
        );
    }
    const n = arrival.count;
    const draft = arrival.kind === "draft";
    return (
        <NoticeBand icon={draft ? ArrowPathIcon : PhotoIcon} role="status" testId="upload-arrival">
            <p className="m-0">{draft
                ? (isJa ? `書きかけを戻しました（${n}枚）。` : `Restored what you were writing (${n} photo(s)).`)
                : (isJa ? `共有された写真を${n}枚取り込みました。` : `Added ${n} shared photo(s).`)}</p>
        </NoticeBand>
    );
}

/** 書いている途中でログインが切れた。写真は残したまま、別のタブで入り直してもらう */
export function SignedOutBand({ isJa }: { isJa: boolean }) {
    return (
        <NoticeBand icon={LockClosedIcon} role="alert" testId="upload-signed-out">
            <p className="m-0">
                <span className="font-semibold">{isJa ? "ログインが切れました。" : "You've been logged out."}</span>
                {isJa ? "写真と書いた内容は残っています。ログインし直してから、もう一度「投稿する」を押してください。"
                    : " Your photos and text are still here. Log in again, then press Post."}
            </p>
            {/* 戻り先は付けない。投稿の頁を2つ開くと、同じ書きかけが向こうにも戻る */}
            <a href={ROUTES.LOGIN} target="_blank" rel="noopener" className={NOTICE_LINK}>
                {isJa ? "別のタブでログインする" : "Log in in a new tab"}
                <ArrowTopRightOnSquareIcon aria-hidden="true" className="w-4 h-4" />
            </a>
        </NoticeBand>
    );
}

/** 保存の途中でやめた。同じ投稿が2つできないよう、先に確かめてもらう */
export function SaveInDoubtBand({ isJa, mypageHref }: { isJa: boolean; mypageHref: string }) {
    return (
        <NoticeBand icon={InformationCircleIcon} role="alert" testId="upload-save-in-doubt">
            <p className="m-0">{isJa ? "保存の途中でやめました。投稿がすでに保存されていることがあります。押し直す前に確かめてください。"
                : "Stopped while saving. The post may already have been saved, so check before posting again."}</p>
            {/* この頁を離れると書いた内容が閉じるので、別のタブで開く */}
            <a href={mypageHref} target="_blank" rel="noopener" className={NOTICE_LINK}>
                {isJa ? "マイページで確かめる" : "Check your profile"}
                <ArrowTopRightOnSquareIcon aria-hidden="true" className="w-4 h-4" />
            </a>
        </NoticeBand>
    );
}
