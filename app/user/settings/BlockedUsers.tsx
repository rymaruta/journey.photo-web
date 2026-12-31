"use client";

/**
 * ブロックした人の一覧と解除。
 *
 * **押せる場所が無かった。** `DELETE /users/{id}/block` と
 * `GET /user/blocks` はサーバー側に前からあるのに、呼ぶ画面が1つも
 * 無かった（grep で0件）。ストーリーの返信からブロックできるように
 * したぶん、**誤って押すと元に戻せない**状態を新しく作っていた
 * ——しかもブロックは相手とのフォローを両向きに切るので、実害がある。
 *
 * 置き場所は設定の下の画面「ブロックした人」（`/user/settings/blocked`・2026-11-04 に iOS と同じく
 * 設定の行 → 画面にした）。以前は設定の中に一覧ごと開き、1人も居なければ何も描かなかった。
 *
 * 2026-09-21 にプロフィール編集から設定へ移した。プロフィール編集は
 * 「他人に見える自分」を作る画面で、ブロックは**他人を見えなくする**
 * 設定＝別の話。owner のモックも「プライバシー」の側に置いている。
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AUTH_REQUIRED_MESSAGE, userFetch } from "../../../lib/utils/api";
import { usableUserRows, type UserRow } from "../../../lib/utils/userRows";
import UserAvatar from "../../components/UserAvatar";
import { ArrowPathIcon, UserIcon } from "@heroicons/react/24/outline";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import { BTN_FILL, INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "../../components/buttonStyles";
import SendError from "../../components/SendError";
import { useRelogin } from "../../../lib/hooks/useRelogin";
import { useToast } from "../../../lib/hooks/useToast";
import { ROUTES } from "../../../lib/routes";
import { offlineMessage } from "../../../lib/utils/networkCopy";
import { PEOPLE_LIST, PeopleBones, PersonLines } from "./SettingsParts";

export default function BlockedUsers({ locale }: { locale: "ja" | "en" }) {
    const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
    const [users, setUsers] = useState<UserRow[]>([]);
    const [busy, setBusy] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    /** 解除が効かなかった人と理由。その人の行のすぐ下に出す。`session` はログイン切れ */
    const [failed, setFailed] = useState<{ id: string; session: boolean; offline: string | null } | null>(null);
    const en = locale === "en";
    const { showToast } = useToast();
    const relogin = useRelogin();
    /** 解除すると押したボタンが消える。キーボードと読み上げの居場所を、残った一覧（または「いません」）に移す */
    const listRef = useRef<HTMLDivElement>(null);
    const [unblocked, setUnblocked] = useState(0);
    useEffect(() => { if (unblocked) listRef.current?.focus({ preventScroll: true }); }, [unblocked]);

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const res = await userFetch("/user/blocks");
                if (!res.ok) throw new Error(String(res.status));
                const data = await res.json() as { users?: unknown; blockedIds?: unknown };
                if (cancelled) return;
                // **古い応答の形（ID だけ）でも出す。** API を先に出す運用なので
                // ふつうは起きないが、順序に依存させる理由が無い（2行で消せる）
                const raw = data.users ?? (Array.isArray(data.blockedIds)
                    ? (data.blockedIds as unknown[]).map((id) => ({ id })) : undefined);
                const list = usableUserRows(raw, "blocks");
                if (!list) { setState("failed"); return; }
                setUsers(list);
                setState("ready");
            } catch {
                if (!cancelled) setState("failed");
            }
        })();
        return () => { cancelled = true; };
    }, [attempt]);

    const unblock = useCallback(async (id: string) => {
        if (busy) return;
        setBusy(id);
        setFailed(null);
        try {
            const res = await userFetch(`/users/${encodeURIComponent(id)}/block`, { method: "DELETE" });
            // **効いたときだけ画面から消す。** 失敗を成功に見せると
            // 「解除したのにまだ届かない」で二度目の落胆になる
            if (res.ok) {
                setUsers((prev) => prev.filter((u) => u.id !== id));
                setUnblocked((n) => n + 1);
                showToast(en ? "Unblocked" : "ブロックを解除しました", "success");
            } else setFailed({ id, session: res.status === 401, offline: null });
        } catch (e) {
            setFailed({ id, session: e instanceof Error && e.message === AUTH_REQUIRED_MESSAGE, offline: offlineMessage(undefined, en) });
        } finally {
            setBusy(null);
        }
    }, [busy, en, showToast]);

    // **取得に失敗したら、そう言う。** 黙って消すと、ストーリーの返信欄が
    // 「解除は設定の『ブロックした人』からできます」と案内している先が
    // **何も無い行き止まり**になる（解除の口はここしかない）。
    if (state === "failed") {
        return (
            <div role="alert">
                <ErrorState
                    testId="blocked-failed"
                    locale={locale}
                    title={locale === "en" ? "Couldn't load your blocked list" : "ブロックした人を読み込めませんでした"}
                    safe={locale === "en" ? "Your blocks are still in effect." : "ブロックは、そのまま効いています。"}
                    onRetry={() => { setState("loading"); setAttempt((n) => n + 1); }}
                />
            </div>
        );
    }
    if (state === "loading") return <LoadingState bones={<PeopleBones right="h-9 w-20" />} locale={locale} />;
    if (users.length === 0) {
        return (
            <div ref={listRef} tabIndex={-1} className="outline-hidden">
            <EmptyState
                testId="blocked-empty"
                icon={UserIcon}
                title={locale === "en" ? "No one is blocked" : "ブロックしている人はいません"}
                message={locale === "en" ? "You can block someone from the menu on their profile." : "相手のプロフィールの「…」から、ブロックできます。"}
                action={{ label: en ? "Back to Settings" : "設定に戻る", href: ROUTES.SETTINGS }}
                lineAction
            />
            </div>
        );
    }

    const nameOf = (u: UserRow) => u.deleted
        // サーバーが返す `name` は日本語固定なので、画面で出し分ける
        ? (en ? "Deleted user" : "退会したユーザー")
        : (u.name ?? (en ? "User" : "ユーザー"));
    return (
        <div ref={listRef} tabIndex={-1} className="outline-hidden">
            <ul className={`${PEOPLE_LIST} lg:-mt-2`}>
                {users.map((u) => {
                    const name = nameOf(u);
                    const bad = failed?.id === u.id ? failed : null;
                    return (
                        <li key={u.id} className="border-b border-line py-2">
                            {/* **プロフィールへは飛ばさない**（iOS と同じ。プロフィールはブロック中を見ておらず、
                                「フォローする」が出て押すとサーバーに断られる） */}
                            <div className="flex items-center gap-3 min-h-[48px]">
                                <UserAvatar userId={u.deleted ? "" : u.id} name={u.deleted ? null : u.name} username={u.deleted ? null : u.username}
                                            className="w-11 h-11 flex-shrink-0" iconClassName="w-6 h-6" />
                                <PersonLines name={name} sub={!u.deleted && u.username ? `@${u.username}` : undefined} quiet={u.deleted} />
                                {/* 退会した人も押せるままにする（押せないと外せなくなる） */}
                                {!bad?.session && (
                                    <button type="button" onClick={() => void unblock(u.id)} disabled={busy === u.id} aria-busy={busy === u.id || undefined}
                                            aria-label={en ? `Unblock ${name}` : `${name}のブロックを解除する`}
                                            className={`${INLINE_BTN} ${INLINE_LINE} flex-shrink-0 gap-1.5`} style={{ ...INLINE_BTN_STYLE, touchAction: "manipulation" }}>
                                        {busy === u.id && <ArrowPathIcon aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />}
                                        {en ? "Unblock" : "解除する"}
                                    </button>
                                )}
                            </div>
                            {bad && (
                                <SendError className="mt-1 mb-2" message={bad.session
                                    ? (en ? "You've been logged out.\nPlease log in again." : "ログインが切れました。\nログインし直してください。")
                                    : bad.offline ?? (en ? `Couldn't unblock ${name}.\nPress "Unblock" again.` : `${name}さんのブロックを解除できませんでした。\nもう一度「解除する」を押してください。`)} />
                            )}
                            {bad?.session && (
                                <button type="button" onClick={() => void relogin()} className={`${BTN_FILL} mb-2 w-full bg-accent-fill text-ink hover:brightness-110 transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white`} style={{ touchAction: "manipulation" }}>
                                    {en ? "Log in again" : "ログインし直す"}
                                </button>
                            )}
                        </li>
                    );
                })}
            </ul>
            <p className="m-0 mt-4 text-sm text-text-3 [word-break:auto-phrase]">
                {en ? "When you unblock someone, you'll see each other's posts again. Follows aren't restored." : "解除すると、お互いの投稿がまた見えるようになります。フォローは元に戻りません。"}
            </p>
        </div>
    );
}
