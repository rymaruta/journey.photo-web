"use client";

/**
 * **親しい友達**（iOS の `CloseFriendsView` と同じ）。
 *
 * 公開範囲を「親しい友達」にした写真を見られる人を選ぶ。選ぶのはフォロー中の
 * 人の中から。**相手には知らせない**（サーバーも知らせない・`closeFriends.ts`）。
 *
 * API は前から在った（`GET /user/close-friends`・`PUT|DELETE /user/close-friends/{id}`）。
 * Web には呼ぶ画面が無く、iOS で選んだ人を Web で確かめることもできなかった。
 *
 * **保存は押したときにまとめて**（iOS と同じ）。星を押すたびに撃つと、
 * 迷いながら押した分がそのまま相手の見える範囲になる。
 * 送るのは差分だけで、1人ずつ（サーバーが1人ずつしか受けない）。
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ROUTES } from "../../../lib/routes";
import { CheckIcon, MagnifyingGlassIcon, UsersIcon } from "@heroicons/react/24/outline";
import { AUTH_REQUIRED_MESSAGE, userFetch, userPublicFetch } from "../../../lib/utils/api";
import { usableUserRows, type UserRow } from "../../../lib/utils/userRows";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import UserAvatar from "../../components/UserAvatar";
import { FORM_INPUT } from "../../components/formParts";
import SectionHead from "../../components/SectionHead";
import SendError from "../../components/SendError";
import { useRelogin } from "../../../lib/hooks/useRelogin";
import { useToast } from "../../../lib/hooks/useToast";
import { offlineMessage } from "../../../lib/utils/networkCopy";
import { PEOPLE_LIST, PeopleBones, PersonLines, SettingsShell } from "./SettingsParts";

/** サーバーの `CLOSE_FRIENDS_MAX` と同じ */
export const CLOSE_FRIENDS_MAX = 200;

/**
 * 一覧に出ない人の名前を引くときに同時に送る数（iOS の `lookupWidth` と同じ）。
 * 最大200人を一度に引くと、アカウント全体で10本しかない Lambda の同時実行枠を埋める
 */
const LOOKUP_WIDTH = 8;

type Looked = { name?: string; username?: string; deleted?: boolean };

/**
 * 一覧が切れる人数（`follow.ts` の `FOLLOWING_PAGE`）。**これに届いたときだけ**
 * 「新しい何人を表示」と言う——`total` は退会した人やブロック関係の人も
 * 数えるので、`total` との差で判断すると切れていないのに言ってしまう
 */
const FOLLOWING_PAGE = 50;

/**
 * 公開プロフィールから名前を引く。**引けなくても行は出す**（名前より外せることが先）。
 *
 * ⚠️ **退会したかどうかはここでは分からない。** 公開プロフィールは、退会した人にも
 * 名前を一度も決めていない人にも同じ 200 `{ userId }` を返す（`userProfile.ts`
 * の `getPublicProfile`。墓石を未設定と同じ見え方にするため）。
 * 退会の印はフォロー一覧の `deleted: true` だけから取る
 */
async function lookupNames(ids: string[], signal: AbortSignal): Promise<Map<string, Looked>> {
    const out = new Map<string, Looked>();
    let next = 0;
    const worker = async () => {
        while (next < ids.length && !signal.aborted) {
            const id = ids[next++];
            try {
                const res = await userPublicFetch(`/profile/${encodeURIComponent(id)}`, { signal });
                if (!res.ok) continue;
                const p = await res.json() as { displayName?: unknown; username?: unknown };
                out.set(id, {
                    ...(typeof p.displayName === "string" && p.displayName.trim() ? { name: p.displayName.trim() } : {}),
                    ...(typeof p.username === "string" && p.username.trim() ? { username: p.username.trim() } : {}),
                });
            } catch { /* 名前なしのまま出す */ }
        }
    };
    await Promise.all(Array.from({ length: Math.min(LOOKUP_WIDTH, ids.length) }, worker));
    return out;
}

/** 「選んだ人」に顔を並べる数。残りは「ほか 3人」 */
const FACES = 5;

/** `userId` は、ログインを確かめ終わるまで無い */
type Props = { locale: "ja" | "en"; userId: string | null };

export default function CloseFriends({ locale, userId }: Props) {
    const isJa = locale !== "en";
    const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
    const [following, setFollowing] = useState<UserRow[]>([]);
    /**
     * フォロー中の**総数**。一覧は新しい順に50人までしか返らない
     * （`follow.ts` の `FOLLOWING_PAGE`）ので、超えていたらそう言う
     */
    const [followingTotal, setFollowingTotal] = useState(0);
    /** 一覧が `FOLLOWING_PAGE` で実際に切れたか */
    const [listCut, setListCut] = useState(false);
    /** 一覧に出ない人の名前（公開プロフィールから引いたもの） */
    const [looked, setLooked] = useState<Map<string, Looked>>(new Map());
    /** サーバーに入っている人（保存が効いたぶんだけ進める） */
    const [saved, setSaved] = useState<Set<string>>(new Set());
    /** 画面で選んでいる人 */
    const [chosen, setChosen] = useState<Set<string>>(new Set());
    const [attempt, setAttempt] = useState(0);
    const [query, setQuery] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<"failed" | "session" | { offline: string } | null>(null);
    const { showToast } = useToast();
    const relogin = useRelogin();

    useEffect(() => {
        if (!userId) return;
        let cancelled = false;
        // 閉じたら名前の問い合わせも止める（最大200件を最後まで引かない）
        const abort = new AbortController();
        void (async () => {
            try {
                const [cf, fl] = await Promise.all([
                    userFetch("/user/close-friends"),
                    userFetch(`/users/${encodeURIComponent(userId)}/following`),
                ]);
                if (!cf.ok || !fl.ok) throw new Error(`${cf.status}/${fl.status}`);
                const cfData = await cf.json() as { userIds?: unknown };
                const flData = await fl.json() as { users?: unknown; total?: unknown; listed?: unknown };
                const rows = usableUserRows(flData.users, "following");
                // **配列でなければ「取れなかった」**（0人と壊れた応答を混ぜない）
                if (!rows || !Array.isArray(cfData.userIds)) throw new Error("shape");
                const ids = (cfData.userIds as unknown[]).filter((x): x is string => typeof x === "string" && !!x);
                if (cancelled) return;
                const live = rows.filter((r) => !r.deleted);
                setFollowing(live);
                // **切れたかは `listed`（隠す人を落としたあと・切る前の人数）で見る。**
                // 見える人がちょうど50人でも切れてはいない。古いサーバーで `listed` が
                // 無ければ、50人に届いたかで見る
                setListCut(typeof flData.listed === "number" ? flData.listed > rows.length : rows.length >= FOLLOWING_PAGE);
                setFollowingTotal(typeof flData.total === "number" ? flData.total : live.length);
                // **退会した人の印はフォロー一覧だけが持つ**（公開プロフィールでは分からない）
                const gone = new Map<string, Looked>(rows.filter((r) => r.deleted).map((r) => [r.id, { deleted: true }]));
                setLooked(gone);
                setSaved(new Set(ids));
                setChosen(new Set(ids));
                setState("ready");
                // 一覧に出ない人の名前を引く（出してから埋める——待たせない）
                const listed = new Set(live.map((r) => r.id));
                const missing = ids.filter((id) => !listed.has(id) && !gone.has(id));
                if (missing.length > 0) {
                    const names = await lookupNames(missing, abort.signal);
                    if (!cancelled) setLooked(new Map([...gone, ...names]));
                }
            } catch {
                if (!cancelled) setState("failed");
            }
        })();
        return () => { cancelled = true; abort.abort(); };
    }, [userId, attempt]);

    const followingIds = useMemo(() => new Set(following.map((r) => r.id)), [following]);
    /** 選んであるのにフォロー中の一覧に出ない人（フォローを外した人など）。チェックを外しても、保存するまでは残す（付け直せる） */
    const outside = useMemo(() => [...new Set([...saved, ...chosen])].filter((id) => !followingIds.has(id)), [saved, chosen, followingIds]);
    const q = query.trim().toLowerCase();
    const shown = q
        ? following.filter((r) => `${r.name ?? ""} ${r.username ?? ""}`.toLowerCase().includes(q))
        : following;

    const dirty = chosen.size !== saved.size || [...chosen].some((id) => !saved.has(id));
    const overLimit = chosen.size > CLOSE_FRIENDS_MAX;

    const toggle = (id: string) => {
        // 選び直したら「もう一度押してください」を下げる（変更が無くなると、押せないボタンを押すよう言い続ける）
        setError((e) => (e === "session" ? e : null));
        setChosen((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    };

    const save = useCallback(async () => {
        if (saving || !dirty || overLimit) return;
        setSaving(true);
        setError(null);
        const add = [...chosen].filter((id) => !saved.has(id));
        const remove = [...saved].filter((id) => !chosen.has(id));
        // **効いた分だけ `saved` を進める。** 途中で落ちたら、残りは画面に
        // 「未保存」のまま残る（もう一度押せば続きから送る）
        const nowSaved = new Set(saved);
        try {
            for (const id of remove) {
                const res = await userFetch(`/user/close-friends/${encodeURIComponent(id)}`, { method: "DELETE" });
                if (!res.ok) throw new Error(res.status === 401 ? AUTH_REQUIRED_MESSAGE : String(res.status));
                nowSaved.delete(id);
            }
            for (const id of add) {
                const res = await userFetch(`/user/close-friends/${encodeURIComponent(id)}`, { method: "PUT" });
                if (!res.ok) throw new Error(res.status === 401 ? AUTH_REQUIRED_MESSAGE : String(res.status));
                nowSaved.add(id);
            }
            showToast(isJa ? "親しい友達を保存しました" : "Close friends saved", "success");
        } catch (e) {
            const offline = offlineMessage("filled", !isJa);
            setError(e instanceof Error && e.message === AUTH_REQUIRED_MESSAGE ? "session" : offline ? { offline } : "failed");
        } finally {
            setSaved(nowSaved);
            setSaving(false);
        }
    }, [saving, dirty, overLimit, chosen, saved, isJa, showToast]);

    /** 名前が無ければ @名、それも無ければ id の頭（行ごとに読み上げが区別できるように） */
    const personOf = (id: string) => {
        const r = following.find((f) => f.id === id);
        const l: Looked = r ? { name: r.name, username: r.username } : looked.get(id) ?? {};
        const at = l.username ? `@${l.username}` : undefined;
        if (l.deleted) return { ...l, label: isJa ? "退会したユーザー" : "Deleted user", sub: undefined, quiet: true };
        if (l.name) return { ...l, label: l.name, sub: at, quiet: false };
        if (at) return { ...l, label: at, sub: undefined, quiet: false };
        return { ...l, label: isJa ? "旅人" : "User", sub: isJa ? `名前を確かめられない人（${id.slice(0, 6)}）` : `Couldn't check the name (${id.slice(0, 6)})`, quiet: false };
    };
    const face = (id: string, p: Looked, size: string) => (
        <UserAvatar userId={p.deleted ? "" : id} name={p.deleted ? null : p.name} username={p.deleted ? null : p.username} className={`${size} shrink-0`} iconClassName="w-6 h-6" />
    );
    const row = (id: string) => {
        const p = personOf(id);
        const on = chosen.has(id);
        return (
            <li key={id} className="border-b border-line">
                <button type="button" role="checkbox" aria-checked={on} onClick={() => toggle(id)} disabled={saving}
                        aria-label={[p.label, p.sub].filter(Boolean).join(" ")}
                        className="w-full flex items-center gap-3 min-h-[64px] py-2 rounded text-left transition disabled:opacity-60 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                        style={{ touchAction: "manipulation" }}>
                    {face(id, p, "w-11 h-11")}
                    <PersonLines name={p.label} sub={p.sub} quiet={p.quiet} />
                    <span aria-hidden="true" className={`shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-full ${on ? "bg-accent text-ink" : "ring-2 ring-inset ring-text-3"}`}>
                        {on && <CheckIcon className="w-4 h-4" strokeWidth={2} />}
                    </span>
                </button>
            </li>
        );
    };

    const changed = [...chosen].filter((id) => !saved.has(id)).length + [...saved].filter((id) => !chosen.has(id)).length;
    const over = chosen.size - CLOSE_FRIENDS_MAX;
    const again = isJa ? "\nもう一度「保存する」を押してください。" : "\nPress \"Save\" again.";
    const SESSION = isJa ? "ログインが切れました。\nログインし直してください。" : "You've been logged out.\nPlease log in again.";
    /** 「選んだ人」の下に出す訳。`short` は送ったあとの帯に出す短い形 */
    const problem = over > 0
        ? { text: isJa ? `選べるのは${CLOSE_FRIENDS_MAX}人までです。${over}人減らすと保存できます。` : `You can pick up to ${CLOSE_FRIENDS_MAX} people. Remove ${over} to save.` }
        : error === "session"
        ? { text: SESSION, note: isJa ? "まだ保存していない変更は、ログインの後に\n選び直してください。" : "Pick your unsaved changes again after you log in." }
        : error === "failed"
        ? { text: (isJa ? "保存できませんでした。選んだ人は残っています。" : "Couldn't save. Your picks are still here.") + again, short: (isJa ? "保存できませんでした。" : "Couldn't save.") + again }
        : error ? { text: error.offline } : null;
    const unsaved = !dirty ? undefined : isJa ? `${changed}人の変更を、まだ保存していません` : `${changed} unsaved ${changed === 1 ? "change" : "changes"}`;
    const none = following.length === 0 && outside.length === 0 && saved.size === 0;
    const picked = [...chosen];
    const shell = {
        title: isJa ? "親しい友達" : "Close friends",
        lead: isJa ? "公開範囲を「親しい友達」にした写真は、選んだ人だけが見られます。選んだことは、相手に知らせません。" : "Photos shared with Close friends are visible only to the people you pick. They won't be notified.",
        guest: isJa ? "親しい友達は、ログインした人だけの画面です。" : "Close friends is for people who are logged in.",
        section: "audience" as const,
    };
    const lang = isJa ? "ja" : "en";

    if (state !== "ready" || none) {
        return (
            <SettingsShell {...shell}>
                {state === "loading" && <LoadingState bones={<PeopleBones right="h-7 w-7" />} locale={lang} />}
                {state === "failed" && (
                    <div role="alert">
                        <ErrorState
                            locale={lang}
                            title={isJa ? "親しい友達を読み込めませんでした" : "Couldn't load your close friends"}
                            safe={isJa ? "選んだ人は、そのまま残っています。" : "The people you picked are still there."}
                            onRetry={() => { setState("loading"); setAttempt((n) => n + 1); }}
                        />
                    </div>
                )}
                {state === "ready" && (
                    <EmptyState
                        icon={UsersIcon}
                        title={isJa ? "まだフォローしている人がいません" : "You're not following anyone yet"}
                        message={isJa ? "人をフォローすると、ここから親しい友達を選べます。" : "Follow people to pick them here."}
                        action={{ label: isJa ? "人を探す" : "Find people", href: ROUTES.USER_SEARCH }}
                    />
                )}
            </SettingsShell>
        );
    }

    const relog = error === "session";
    return (
        <SettingsShell {...shell} save={{
            label: relog ? (isJa ? "ログインし直す" : "Log in again") : (isJa ? "保存する" : "Save"),
            onPress: () => void (relog ? relogin() : save()),
            disabled: !relog && (!dirty || overLimit),
            busy: saving,
            note: problem ? problem.short ?? problem.text : unsaved,
            failed: !!problem,
        }}>
            <section aria-labelledby="cf-picked">
                <SectionHead id="cf-picked" eyebrow={isJa ? "写真を見られる人" : "Can see these photos"} title={isJa ? "選んだ人" : "Picked"} count={isJa ? `${chosen.size}人` : chosen.size}
                             action={unsaved && !problem && <p className="hidden lg:block m-0 text-sm text-accent">{unsaved}</p>} />
                {picked.length === 0
                    ? <p className="m-0 text-sm text-text-2">{isJa ? "まだ誰も選んでいません。" : "No one yet."}</p>
                    : (
                        <ul className="m-0 p-0 list-none flex flex-wrap items-center gap-2 lg:gap-x-6" data-testid="cf-faces">
                            {picked.slice(0, FACES).map((id) => {
                                const p = personOf(id);
                                return (
                                    <li key={id} className="flex items-center gap-2">
                                        {face(id, p, "w-10 h-10 lg:w-8 lg:h-8")}
                                        <span className="sr-only lg:not-sr-only lg:max-w-[140px] lg:truncate text-sm text-white">{p.label}</span>
                                    </li>
                                );
                            })}
                            {picked.length > FACES && <li className="ml-1 lg:ml-0 text-sm text-text-3">{isJa ? `ほか ${picked.length - FACES}人` : `and ${picked.length - FACES} more`}</li>}
                        </ul>
                    )}
                {problem
                    ? <SendError message={problem.text} note={problem.note} className="mt-3" />
                    : unsaved && <p className="lg:hidden m-0 mt-3 text-sm text-accent">{unsaved}</p>}
            </section>

            {following.length > 0 && (
                <section aria-labelledby="cf-following" className="mt-10 lg:mt-14">
                    <SectionHead id="cf-following" eyebrow={isJa ? "選べる人" : "Pick from"} title={isJa ? "フォロー中の人" : "People you follow"} count={isJa ? `${followingTotal}人` : followingTotal} />
                    <div className="relative">
                        <MagnifyingGlassIcon aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-text-3" />
                        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={isJa ? "名前で探す" : "Search by name"}
                               placeholder={isJa ? "名前で探す" : "Search by name"} className={`${FORM_INPUT} pl-[42px]!`} />
                    </div>
                    {shown.length === 0
                        ? (
                            <EmptyState className="mt-6" icon={MagnifyingGlassIcon} headingLevel={3}
                                title={isJa ? `「${query.trim()}」に合う人がいません` : `No one matches "${query.trim()}"`}
                                message={isJa ? "フォロー中の人の、名前とユーザー名から探しています。" : "Searching the names and usernames of people you follow."}
                                action={{ label: isJa ? "探す文字を消す" : "Clear search", onClick: () => setQuery("") }} lineAction />
                        )
                        : <ul className={`${PEOPLE_LIST} mt-2`}>{shown.map((r) => row(r.id))}</ul>}
                    {listCut && followingTotal > following.length && (
                        <p className="m-0 mt-4 text-sm text-text-3">
                            {isJa
                                ? `フォロー中 ${followingTotal}人のうち、新しい ${following.length}人を表示しています。`
                                : `Showing the ${following.length} most recent of ${followingTotal} people you follow.`}
                        </p>
                    )}
                </section>
            )}

            {outside.length > 0 && (
                <section aria-labelledby="cf-outside" className="mt-10">
                    <h2 id="cf-outside" className="m-0 font-serif font-bold text-lg text-white">{isJa ? "上の一覧に出ない人" : "Not in the list above"}</h2>
                    {/* **「フォローを外した人」と決めつけない。** 一覧は新しい50人までなので、まだフォロー中の古い人もここに来る */}
                    <p className="m-0 mt-1 text-sm text-text-2 [word-break:auto-phrase]">
                        {isJa
                            ? "フォローを外した人、退会した人、上の一覧に入りきらない人です。チェックを外して保存すると、「親しい友達」の写真が見えなくなります。"
                            : "People you've unfollowed, deleted accounts, or people beyond the list above. Uncheck and save to stop sharing Close friends photos with them."}
                    </p>
                    <ul className={`${PEOPLE_LIST} mt-2`}>{outside.map(row)}</ul>
                </section>
            )}
        </SettingsShell>
    );
}
