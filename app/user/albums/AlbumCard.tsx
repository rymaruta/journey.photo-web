"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowPathIcon, CheckIcon, LinkIcon, PencilIcon, TrashIcon } from "@heroicons/react/24/outline";
import { BTN_LINE } from "../../components/buttonStyles";
import { FORM_INPUT, FORM_LABEL } from "../../components/formParts";
import { CARD } from "../../components/rowStyles";
import SendError from "../../components/SendError";
import { useIsWide } from "../../../lib/hooks/useIsWide";
import { useToast } from "../../../lib/hooks/useToast";
import { copyToClipboard } from "../../../lib/utils/share";

export type Album = {
    id: string;
    title: string;
    memberCount: number;
    inviteToken?: string;
    inviteExpiresAt?: string;
};
/** 札の中で待っている操作 */
export type CardBusy = "rename" | "issue" | "revoke" | null;

/** 招待リンクの絶対URL。**この形（`/j?t=`）はサーバーと画面で対** */
const inviteUrl = (token: string) =>
    `${typeof window !== "undefined" ? window.location.origin : ""}/j?t=${encodeURIComponent(token)}`;

const DAY = 86_400_000;
/** 期限まであと何日か（切り上げ。過ぎていれば 0。読めなければ null） */
function daysLeft(expiresAt: string | undefined, now: number): number | null {
    const t = expiresAt ? Date.parse(expiresAt) : NaN;
    return Number.isNaN(t) ? null : Math.max(0, Math.ceil((t - now) / DAY));
}

const LINE = `${BTN_LINE} inline-flex items-center justify-center gap-2 transition hover:bg-white/5 aria-disabled:opacity-50 aria-disabled:cursor-default focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`;
const TEXT = "min-h-[44px] inline-flex items-center gap-1.5 rounded text-sm text-text-2 hover:text-white transition aria-disabled:opacity-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const ICON = "inline-flex items-center justify-center w-11 h-11 rounded-full text-white hover:bg-white/10 transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
const touch = { touchAction: "manipulation" } as const;
const Spin = () => <ArrowPathIcon aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />;

/** 作ったアルバムの1枚（板 Social_albums・2026-12-26）。上に名前、下に招待リンク */
export default function AlbumCard({ album: a, now, en, busy, error, renaming, renameError, onRename, onRenameSave, onDelete, onIssue, onRevoke }: {
    album: Album;
    now: number;
    en: boolean;
    busy: CardBusy;
    /** 招待リンクを作れなかった、取り消せなかった理由 */
    error: string | null;
    /** 名前を変えている間の、欄の中身 */
    renaming: string | null;
    renameError: string | null;
    onRename: (title: string | null) => void;
    onRenameSave: () => void;
    onDelete: () => void;
    onIssue: () => void;
    onRevoke: () => void;
}) {
    const { showToast } = useToast();
    const wide = useIsWide();
    const [copy, setCopy] = useState<"idle" | "done" | "failed">("idle");
    useEffect(() => {
        if (copy !== "done") return;
        const t = setTimeout(() => setCopy("idle"), 3000);
        return () => clearTimeout(t);
    }, [copy]);

    // 欄を閉じたら、鉛筆へ戻す（欄と一緒に消えて、頁の頭に落ちないように）
    const pencil = useRef<HTMLButtonElement | null>(null);
    const wasRenaming = useRef(false);
    useEffect(() => {
        if (wasRenaming.current && renaming === null) pencil.current?.focus();
        wasRenaming.current = renaming !== null;
    }, [renaming]);

    const copyLink = async () => {
        if (!a.inviteToken) return;
        const ok = await copyToClipboard(inviteUrl(a.inviteToken));
        setCopy(ok ? "done" : "failed");
        if (ok) showToast(en ? "Link copied" : "リンクをコピーしました", "success");
    };

    const left = daysLeft(a.inviteExpiresAt, now);
    const live = !!a.inviteToken && left !== 0;
    const members = en ? `${a.memberCount} ${a.memberCount === 1 ? "member" : "members"}` : `${a.memberCount}人が参加`;
    const id = `album-${a.id}`;

    /** 札のボタンのすぐ下に残す失敗。写せなかったときだけ、リンクの字を選べる欄で見せる */
    const failures = (
        <>
            {copy === "failed" && a.inviteToken && (
                <>
                    <SendError className="mt-3" message={en
                        ? `Couldn't copy.\n${wide ? "Select" : "Press and hold"} the link below to copy it.`
                        : `コピーできませんでした。\n下のリンクを${wide ? "選んで" : "長押しして"}写してください。`} />
                    <p className="m-0 mt-2 rounded-field border border-line-strong bg-surface-2 px-[14px] py-3 text-sm leading-5 text-white break-all select-text">{inviteUrl(a.inviteToken)}</p>
                </>
            )}
            {error && <SendError message={error} className="mt-3" />}
        </>
    );

    return (
        <li className={`${CARD} p-4 lg:p-5`}>
            {renaming !== null ? (
                <form noValidate onSubmit={(e) => { e.preventDefault(); onRenameSave(); }}>
                    <label htmlFor={`rename-${a.id}`} className={FORM_LABEL}>{en ? "Album name" : "アルバムの名前"}</label>
                    <input id={`rename-${a.id}`} value={renaming} onChange={(e) => onRename(e.target.value)} maxLength={60} autoFocus
                           aria-invalid={!!renameError} aria-describedby={renameError ? `${id}-rename-error` : undefined} className={FORM_INPUT} />
                    {renameError && <SendError id={`${id}-rename-error`} message={renameError} className="mt-2" />}
                    <div className="mt-3 flex gap-2">
                        <button type="submit" aria-disabled={busy === "rename" || undefined} className={`${LINE} flex-1 lg:flex-none lg:min-w-[120px]`} style={touch}>
                            {busy === "rename" && <Spin />}{en ? "Save" : "保存する"}
                        </button>
                        <button type="button" onClick={() => onRename(null)} className={`${TEXT} flex-1 lg:flex-none lg:px-5 justify-center text-base!`} style={touch}>{en ? "Cancel" : "やめる"}</button>
                    </div>
                </form>
            ) : (
                <div className="flex items-start gap-1">
                    <div className="min-w-0 flex-1 pt-0.5">
                        <h3 id={id} className="m-0 font-serif font-bold text-lg text-white [overflow-wrap:anywhere]">{a.title}</h3>
                        <p className="m-0 mt-1 text-xs text-text-3 tabular-nums">{members}</p>
                    </div>
                    <div className="flex shrink-0 -mt-1 -mr-3">
                        <button ref={pencil} type="button" onClick={() => onRename(a.title)} aria-label={en ? `Rename "${a.title}"` : `「${a.title}」の名前を変える`} className={ICON} style={touch}>
                            <PencilIcon aria-hidden="true" className="h-[18px] w-[18px]" />
                        </button>
                        <button type="button" onClick={onDelete} aria-label={en ? `Delete "${a.title}"` : `「${a.title}」を削除する`} className={ICON} style={touch}>
                            <TrashIcon aria-hidden="true" className="h-[18px] w-[18px]" />
                        </button>
                    </div>
                </div>
            )}

            <div className="mt-4 pt-4 border-t border-line">
                {live ? (
                    <>
                        <div className="lg:flex lg:items-center lg:gap-5">
                            <div className="min-w-0 flex-1">
                                <p className="m-0 text-sm text-text-2">
                                    {en ? "Invite link" : "招待リンク"}
                                    {left !== null && <span className="ml-3 font-semibold text-white tabular-nums">{en ? `${left} ${left === 1 ? "day" : "days"} left` : `あと${left}日使えます`}</span>}
                                </p>
                                <p className="hidden lg:block m-0 mt-1 text-xs text-text-3">{en ? "Making a new one stops the old link." : "作り直すと、前のリンクは使えなくなります。"}</p>
                            </div>
                            {/* 読む順はコピーが先。PC では右端に置く */}
                            <div className="lg:flex lg:flex-row-reverse lg:items-center lg:gap-5">
                                <button type="button" onClick={() => void copyLink()} className={`${LINE} mt-3 lg:mt-0 w-full lg:w-auto`} style={touch}>
                                    {copy === "done" ? <CheckIcon aria-hidden="true" className="h-[18px] w-[18px] text-success" /> : <LinkIcon aria-hidden="true" className="h-[18px] w-[18px]" />}
                                    {copy === "done" ? (en ? "Copied" : "コピーしました") : (en ? "Copy link" : "リンクをコピーする")}
                                </button>
                                {!wide && failures}
                                <div className="mt-1 lg:mt-0 flex gap-6 lg:gap-3">
                                    <button type="button" onClick={onIssue} aria-disabled={!!busy || undefined} className={TEXT} style={touch}>{busy === "issue" && <Spin />}{en ? "New link" : "作り直す"}</button>
                                    <button type="button" onClick={onRevoke} aria-disabled={!!busy || undefined} className={TEXT} style={touch}>{busy === "revoke" && <Spin />}{en ? "Cancel link" : "取り消す"}</button>
                                </div>
                            </div>
                        </div>
                        {/* **前のリンクが死ぬことを書く。** 書かないと、配ったリンクが黙って切れる */}
                        <p className="lg:hidden m-0 text-xs text-text-3">{en ? "Making a new one stops the old link." : "作り直すと、前のリンクは使えなくなります。"}</p>
                        {wide && failures}
                    </>
                ) : (
                    <div className="lg:flex lg:flex-wrap lg:items-center lg:gap-x-5">
                        <div className="min-w-0 flex-1">
                            <p className="m-0 text-sm text-text-2">{a.inviteToken ? (en ? "The invite link has expired" : "招待リンクの期限が切れています") : (en ? "No invite link yet" : "まだ招待リンクがありません")}</p>
                            <p className="m-0 mt-1 text-xs text-text-3">{a.inviteToken ? (en ? "Make a new one and send it again." : "作り直して、もう一度送ってください。") : (en ? "People who join with the link can add photos." : "リンクから参加した人が、写真を追加できます。")}</p>
                        </div>
                        <button type="button" onClick={onIssue} aria-disabled={!!busy || undefined} className={`${LINE} mt-3 lg:mt-0 w-full lg:w-auto`} style={touch}>
                            {busy === "issue" && <Spin />}
                            {a.inviteToken ? (en ? "Make a new invite link" : "招待リンクを作り直す") : (en ? "Make an invite link" : "招待リンクを作る")}
                        </button>
                        {error && <SendError message={error} className="mt-3 lg:basis-full" />}
                    </div>
                )}
            </div>
        </li>
    );
}
