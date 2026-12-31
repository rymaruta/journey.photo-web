"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRightIcon, PhotoIcon, PlusIcon, XCircleIcon } from "@heroicons/react/24/outline";
import { useRouter } from "next/navigation";
import { useLocale } from "../../i18n/context";
import { useAuth } from "../../auth/context";
import { BTN_FILL, BTN_LINE } from "../../components/buttonStyles";
import ConfirmSheet from "../../components/ConfirmSheet";
import { BackLink, FORM_HELP, FORM_INPUT, FORM_LABEL, SubmitButton } from "../../components/formParts";
import GuestNotice from "../../components/GuestNotice";
import MemberOnlyNotice from "../../components/MemberOnlyNotice";
import MoreMenu from "../../components/MoreMenu";
import OfflineBand from "../../components/OfflineBand";
import { CARD } from "../../components/rowStyles";
import SectionHead from "../../components/SectionHead";
import SendError from "../../components/SendError";
import SheetFrame, { SheetTitle } from "../../components/SheetFrame";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import { SPOT_FRAME } from "../../components/spotListShape";
import {
    forgetJoinedAlbum, inviteTokenFromText, othersOf, readJoinedAlbums, type JoinedAlbum,
} from "../../../lib/utils/joinedAlbums";
import { useIsWide } from "../../../lib/hooks/useIsWide";
import { useToast } from "../../../lib/hooks/useToast";
import { useMemberGate } from "../../../lib/hooks/useMemberGate";
import { userFetch, readApiError, sessionErrorMessage } from "../../../lib/utils/api";
import { ROUTES } from "../../../lib/routes";
import AlbumCard, { type Album, type CardBusy } from "./AlbumCard";

/**
 * 共同アルバム（案C）の管理。作る・招待リンクを配る・取り消す（板 Social_albums・2026-12-26）。
 *
 * **招待リンクはアルバムに1本。** 発行し直すと前のリンクは取り消される
 * （サーバー側でそうしている）。ここではその事実を画面にも書く——
 * 「もう一度発行したら前のが切れる」ことが分からないと、配ったリンクが
 * 黙って死ぬ。
 */

export default function AlbumsPage() {
    const { locale } = useLocale();
    const en = locale === "en";
    const { showToast } = useToast();
    const router = useRouter();
    const { userId } = useAuth();
    const wide = useIsWide();
    const [albums, setAlbums] = useState<Album[] | null>(null);
    /** 期限の残りを数える時刻（一覧を読んだとき） */
    const [now, setNow] = useState(0);
    /** 参加しているアルバムの、この端末の控え（`lib/utils/joinedAlbums.ts`） */
    const [joinedAll, setJoinedAll] = useState<JoinedAlbum[]>([]);
    useEffect(() => { setJoinedAll(readJoinedAlbums(userId)); }, [userId]);
    /** 読めなかった。文は、知っている理由（ログイン切れなど）があるときだけ */
    const [loadError, setLoadError] = useState<{ reason: string | null } | null>(null);
    const [title, setTitle] = useState("");
    const [titleError, setTitleError] = useState<string | null>(null);
    /** スマホの、名前を入れるシート */
    const [creating, setCreating] = useState(false);
    const closeCreate = () => { setCreating(false); setTitle(""); setTitleError(null); };
    /** 貼った招待リンク。欄は幅で置き場が替わる（iPad を回すと作り直される）ので、字はここで持つ */
    const [inviteText, setInviteText] = useState("");
    const titleRef = useRef<HTMLInputElement | null>(null);
    /** 待っている操作（`create`、`remove`、札の操作は `issue:id`） */
    const [busy, setBusy] = useState<string | null>(null);
    /** 名前を変えている最中のアルバム（id → 入力中の名前） */
    const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
    const [renameError, setRenameError] = useState<string | null>(null);
    const [cardError, setCardError] = useState<{ id: string; message: string } | null>(null);
    /** 消す前に一度聞く。**押し間違いで消させない**（削除は元に戻せない） */
    const [confirming, setConfirming] = useState<Album | null>(null);
    const [removeError, setRemoveError] = useState<string | null>(null);

    /**
     * 打ちかけがあるか。別タブでログアウトしても、打った名前のある画面は消さない。
     * 改名は「開いただけ」を打ちかけに数えない——開くときに元の名前を
     * そのまま入れるので、変わっていなければ守るものが無い。
     */
    const renameDirty = !!editing && editing.title.trim() !== (albums?.find((a) => a.id === editing.id)?.title ?? "").trim();
    const hasUnsavedWork = title.trim() !== "" || renameDirty;

    // ログインの頁へは送らず、案内（`GuestNotice`）を出すので、いつも true（＝移さない）
    const gate = useMemberGate(true);
    // 打っている途中でログインが切れた。**確かめている間と、権限が無いだけの人には言わない**（ログインし直しても直らない）
    const signedOut = gate === "anonymous" && hasUnsavedWork
        ? (en ? "You are signed out. This can't be saved yet.\nSign in again in another tab, then try again." : "ログインが切れました。この内容は保存できません。\n別のタブでログインし直してから、\nもう一度お試しください。")
        : null;

    const load = useCallback(async () => {
        // **失敗を「0件」に潰さない。** `null` のままにして、失敗の案内だけを出す
        try {
            const res = await userFetch("/albums");
            if (!res.ok) { setLoadError({ reason: (await readApiError(res, "")) || null }); return; }
            const data = await res.json() as { albums?: Album[] };
            setNow(Date.now());
            setAlbums(Array.isArray(data.albums) ? data.albums : []);
            setLoadError(null);
        } catch (e) {
            // 圏外とセッション切れを混ぜない
            setLoadError({ reason: sessionErrorMessage(e) });
        }
    }, []);

    useEffect(() => { if (gate === "ok") void load(); }, [gate, load]);

    /** 送って、だめなら `fail` に理由（サーバーの文があればそれ）を渡す。成功なら true */
    const send = async (key: string, path: string, init: { method: string; body?: string }, fallback: string, fail: (message: string) => void): Promise<boolean> => {
        if (busy) return false;
        setBusy(key);
        // サーバーの文は2文続くことがある。文の切れ目で折る
        const tell = (message: string) => fail(message.replace(/。(?=[^\n])/g, "。\n"));
        try {
            const res = await userFetch(path, init);
            if (!res.ok) { tell(await readApiError(res, fallback)); return false; }
            return true;
        } catch (e) {
            tell(sessionErrorMessage(e) ?? fallback);
            return false;
        } finally {
            setBusy(null);
        }
    };
    const path = (id: string) => `/albums/${encodeURIComponent(id)}`;
    const again = en ? " Please try again." : "\nもう一度お試しください。";
    const needName = en ? "Enter an album name." : "アルバムの名前を入れてください。";

    const create = async () => {
        const name = title.trim();
        if (!name) { setTitleError(needName); titleRef.current?.focus(); return; }
        setTitleError(null);
        if (await send("create", "/albums", { method: "POST", body: JSON.stringify({ title: name }) },
            (en ? "Couldn't make the album." : "アルバムを作れませんでした。") + again, setTitleError)) {
            closeCreate();
            await load();
        }
    };

    const issue = async (a: Album) => {
        setCardError(null);
        const had = !!a.inviteToken;
        if (await send(`issue:${a.id}`, `${path(a.id)}/invite`, { method: "POST" },
            (en ? "Couldn't make the invite link." : "招待リンクを作れませんでした。") + again, (message) => setCardError({ id: a.id, message }))) {
            await load();
            // はじめて作った人に、無い「前のリンク」の話をしない
            showToast(had
                ? (en ? "New link made. The old one no longer works" : "作り直しました。前のリンクは使えなくなります")
                : (en ? "Invite link made" : "招待リンクを作りました"), "success");
        }
    };

    const revoke = async (a: Album) => {
        setCardError(null);
        if (await send(`revoke:${a.id}`, `${path(a.id)}/invite`, { method: "DELETE" },
            (en ? "Couldn't cancel the link." : "取り消せませんでした。") + again, (message) => setCardError({ id: a.id, message }))) {
            await load();
            showToast(en ? "Invite link cancelled" : "招待リンクを取り消しました", "success");
        }
    };

    const rename = async () => {
        if (!editing) return;
        const name = editing.title.trim();
        if (!name) { setRenameError(needName); return; }
        setRenameError(null);
        if (await send(`rename:${editing.id}`, path(editing.id), { method: "PATCH", body: JSON.stringify({ title: name }) },
            (en ? "Couldn't change the name." : "名前を変えられませんでした。") + again, setRenameError)) {
            setEditing(null);
            await load();
        }
    };

    const remove = async (a: Album) => {
        setRemoveError(null);
        if (await send("remove", path(a.id), { method: "DELETE" },
            (en ? "Couldn't delete it. The album is still here." : "削除できませんでした。アルバムは残っています。") + again, setRemoveError)) {
            setConfirming(null);
            await load();
            showToast(en ? "Album deleted. The photos are still here" : "アルバムを削除しました。写真は残ります", "success");
        }
    };

    /** 自分が作ったアルバムと重ならない、参加しているアルバム */
    const joinedOthers = othersOf(joinedAll, (albums ?? []).map((a) => a.id));

    if (gate === "no-group") return <MemberOnlyNotice locale={locale} kind="album" />;
    const h1 = en ? "Shared albums" : "共同アルバム";
    if (gate === "anonymous" && !hasUnsavedWork) {
        return (
            <main className={SPOT_FRAME}>
                <GuestNotice title={h1} locale={locale} message={en ? "Shared albums are for people who are logged in." : "共同アルバムは、ログインした人だけの画面です。"} />
            </main>
        );
    }
    const checking = gate === "loading" && !hasUnsavedWork;

    const made = albums ?? [];
    const failed = loadError && albums === null;
    const loaded = albums !== null;
    const nothing = loaded && made.length === 0 && joinedOthers.length === 0;

    const createForm = (
        <form noValidate aria-label={en ? "Make an album" : "アルバムを作る"} onSubmit={(e) => { e.preventDefault(); void create(); }}>
            <label htmlFor="album-title" className={FORM_LABEL}>{en ? "New album name" : "新しいアルバムの名前"}</label>
            <input ref={titleRef} id="album-title" value={title} onChange={(e) => { setTitle(e.target.value); setTitleError(null); }} maxLength={60}
                   placeholder={en ? "e.g. Winter in Scandinavia" : "例: 北欧の冬"}
                   aria-invalid={!!titleError} aria-describedby={titleError || signedOut ? "album-title-error" : undefined} className={`${FORM_INPUT} min-w-0`} />
            {(titleError || (signedOut && title.trim())) && <SendError id="album-title-error" message={titleError ?? signedOut!} className="mt-2" />}
            <SubmitButton busy={busy === "create"} className="mt-3">{wide ? (en ? "Make album" : "アルバムを作る") : (en ? "Create" : "作る")}</SubmitButton>
            {wide && <p className={FORM_HELP}>{en ? "Then you can send the invite link to your travel companions." : "作ったあと、招待リンクを旅の仲間に送れます。"}</p>}
        </form>
    );
    /** スマホの主の操作。押すと名前のシート */
    const createButton = (className: string) => (
        <button type="button" aria-haspopup="dialog" onClick={() => setCreating(true)} style={{ touchAction: "manipulation" }}
                className={`${BTN_FILL} ${className} flex w-full items-center justify-center gap-2 bg-accent-fill text-ink transition hover:brightness-110 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg`}>
            <PlusIcon aria-hidden="true" className="h-5 w-5" />{en ? "New album" : "アルバムを作る"}
        </button>
    );
    /** 節の見出し。スマホは眉の線だけ（iOS の `JPEyebrowLine`）、PC は題も */
    const head = (id: string, eyebrow: string, title: string) => (wide
        ? <SectionHead className="mb-4" id={id} eyebrow={eyebrow} title={title} />
        : <h2 id={id} className="m-0 eyebrow eyebrow-line text-accent">{title}</h2>);
    const empty = (
        <EmptyState icon={PhotoIcon} headingLevel={2} className={wide ? "" : "py-0! pt-8!"}
            title={en ? "No albums yet" : "まだアルバムがありません"}
            message={en ? "Make an album and send the invite link.\nYour companions' photos will gather here." : "アルバムを作って招待リンクを送ると、\n仲間の写真がここに集まります。"} />
    );
    const list = failed ? (
        <div role="alert">
            <ErrorState headingLevel={2}
                title={en ? "Couldn't load your albums" : "アルバムを\n読み込めませんでした"}
                message={loadError.reason ?? undefined}
                safe={en ? "Your albums and photos are still there." : "作ったアルバムと写真は、残っています。"}
                onRetry={load} locale={en ? "en" : "ja"} />
        </div>
    ) : !loaded ? <LoadingState bones={<AlbumBones />} locale={en ? "en" : "ja"} />
    : made.length > 0 && (
        <section aria-labelledby="albums-made">
            {head("albums-made", en ? "Gather with companions" : "旅の仲間と集める", en ? "Albums you made" : "作ったアルバム")}
            <ul className="m-0 p-0 list-none lg:flex lg:flex-col lg:gap-3">
                {made.map((a) => (
                    <AlbumCard key={a.id} album={a} now={now} en={en}
                        busy={busy?.endsWith(`:${a.id}`) ? busy.split(":")[0] as CardBusy : null}
                        locked={busy !== null}
                        error={cardError?.id === a.id ? cardError.message : null}
                        renaming={editing?.id === a.id ? editing.title : null}
                        renameError={editing?.id === a.id ? renameError ?? (renameDirty ? signedOut : null) : null}
                        onRename={(t) => { setRenameError(null); setEditing(t === null ? null : { id: a.id, title: t }); }}
                        onRenameSave={() => void rename()}
                        onDelete={() => { setRemoveError(null); setConfirming(a); }}
                        onIssue={() => void issue(a)} onRevoke={() => void revoke(a)} />
                ))}
            </ul>
        </section>
    );
    const joinForm = <JoinForm en={en} text={inviteText} setText={setInviteText} onOpen={(token) => router.push(`/j?t=${encodeURIComponent(token)}`)} />;
    /*
     * 参加しているアルバム。サーバーの一覧は自分が作った分しか返さないので、この端末が覚えている分を出す。
     * 出さないと、参加した瞬間にアルバムへの入口が消える。**抜けるのではなく、この端末の控えを消すだけ**（サーバーに「抜ける」口は無い）
     */
    const forget = (id: string) => { forgetJoinedAlbum(userId, id); setJoinedAll(readJoinedAlbums(userId)); };
    const joined = loaded && joinedOthers.length > 0 && (
        <section aria-labelledby="albums-joined" data-testid="album-joined" className={wide ? (made.length > 0 ? "mt-16" : "") : "mt-8"}>
            {head("albums-joined", en ? "Joined on this device" : "この端末で参加した", en ? "Albums you joined" : "参加しているアルバム")}
            <ul className="m-0 p-0 list-none">
                {joinedOthers.map((e) => {
                    const name = e.title || (en ? "Untitled album" : "無題のアルバム");
                    return (
                        <li key={e.id} className="flex items-center gap-3 border-b border-line">
                            <Link href={`/j?t=${encodeURIComponent(e.token)}`} prefetch={false}
                                  className="flex-1 min-w-0 flex items-center gap-1.5 min-h-[64px] rounded text-white no-underline hover:text-white/80 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent" style={{ touchAction: "manipulation" }}>
                                <span className={`truncate font-serif font-bold text-[17px] lg:text-lg ${e.title ? "" : "text-text-2"}`}>{name}</span>
                                <ChevronRightIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-text-3" />
                            </Link>
                            {wide ? (
                                <button type="button" onClick={() => forget(e.id)}
                                        aria-label={en ? `Remove "${name}" from this list` : `「${name}」を一覧から消す`}
                                        className="shrink-0 min-h-[44px] rounded text-sm text-text-2 hover:text-white transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent" style={{ touchAction: "manipulation" }}>
                                    {en ? "Remove" : "一覧から消す"}
                                </button>
                            ) : (
                                <MoreMenu label={en ? `Actions for "${name}"` : `「${name}」の操作`} locale={en ? "en" : "ja"} buttonSize={44} className="shrink-0 -mr-3"
                                          items={[{ key: "forget", label: en ? "Remove from this list" : "一覧から消す", icon: XCircleIcon, onSelect: () => forget(e.id) }]} />
                            )}
                        </li>
                    );
                })}
            </ul>
            <p className="m-0 mt-3 text-xs text-text-3">{en ? "Removing one from the list doesn't take you out of the album." : "一覧から消しても、参加は続きます。"}</p>
        </section>
    );

    return (
        <main className={`${SPOT_FRAME} lg:pb-[72px]`}>
            <BackLink href={ROUTES.HOME}>{en ? "Back to Home" : "ホームに戻る"}</BackLink>
            <header className="pt-2 lg:pt-0">
                <h1 className="m-0 font-serif font-bold text-3xl lg:text-4xl text-white">{h1}</h1>
                <p className="m-0 mt-2 lg:mt-3 text-sm lg:text-base text-text-2">{en ? "Gather photos with your travel companions using an invite link." : "招待リンクで、旅の仲間と写真を集めます。"}</p>
            </header>
            {/* 作る、作り直す、取り消すが効いたあとの読み直しに失敗した。黙ると、効いていないと思ってもう一度押す */}
            {loadError && loaded && (
                <OfflineBand what={en ? "your albums" : "アルバムを"} locale={en ? "en" : "ja"} onRetry={load} testId="albums-stale" className="mt-6" />
            )}
            {checking ? (
                <LoadingState className="mt-6 lg:mt-10" locale={en ? "en" : "ja"} bones={(
                    <div className="lg:max-w-[360px]">
                        <div className="h-3.5 w-2/5 rounded bg-surface-4" /><div className="mt-2 h-12 rounded-field bg-surface-4" /><div className="mt-3 h-[50px] rounded-full bg-surface-4" />
                    </div>
                )} />
            ) : wide ? (
                <div className="mt-10 grid grid-cols-[360px_minmax(0,1fr)] items-start gap-12">
                    <div>
                        {createForm}
                        <div className="mt-8 pt-8 border-t border-line">{joinForm}</div>
                    </div>
                    <div className="min-w-0">{nothing ? empty : list}{joined}</div>
                </div>
            ) : (
                <>
                    {nothing && empty}
                    {createButton(nothing ? "mt-6" : "mt-5")}
                    {/* 送られてきたリンクで参加する人の口。作る人の主の操作より下 */}
                    <div className={`${CARD} mt-4 p-[14px]`}>{joinForm}</div>
                    {!nothing && <div className={failed ? "" : "mt-8"}>{list}</div>}
                    {joined}
                    {creating && (
                        <SheetFrame labelledBy="album-create-title" onClose={closeCreate} closable={busy !== "create"} initialFocusRef={titleRef}>
                            <SheetTitle id="album-create-title">{en ? "New album" : "アルバムを作る"}</SheetTitle>
                            <div className="mt-4">{createForm}</div>
                            <button type="button" onClick={closeCreate} disabled={busy === "create"} className={`${BTN_LINE} mt-2 w-full transition hover:bg-white/5 disabled:opacity-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`} style={{ touchAction: "manipulation" }}>{en ? "Cancel" : "やめる"}</button>
                        </SheetFrame>
                    )}
                </>
            )}

            {/* 「写真は残る」ことも書く——アルバムは束ねているだけで、写真そのものは投稿した人のもの */}
            <ConfirmSheet
                open={confirming !== null}
                title={en ? "Delete this album?" : "このアルバムを削除しますか"}
                message={confirming && (
                    <>
                        {en ? `The invite link for "${confirming.title}" will stop working, and people who joined can't open the album any more.` : `「${confirming.title}」の招待リンクは使えなくなり、参加した人もこのアルバムを開けなくなります。`}
                        <strong className="block mt-2 text-white">{en ? "The photos themselves aren't deleted." : "写真そのものは消えません。"}</strong>
                    </>
                )}
                error={removeError}
                confirmLabel={en ? "Delete" : "削除する"}
                cancelLabel={en ? "Cancel" : "やめる"}
                busy={busy === "remove"}
                onConfirm={() => { if (confirming) void remove(confirming); }}
                onCancel={() => setConfirming(null)}
            />
        </main>
    );
}

/**
 * 貼ったリンクか招待コードを開く。**押した瞬間に参加させない**——`/j?t=` が中身を見せてから聞く
 * （iOS `openInvite()` と同じ）。トークンが取れなければ、貼った文を残したまま言う
 */
function JoinForm({ en, text, setText, onOpen }: { en: boolean; text: string; setText: (v: string) => void; onOpen: (token: string) => void }) {
    const [error, setError] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const label = en ? "Join with an invite link" : "招待リンクから参加する";
    const open = () => {
        const token = inviteTokenFromText(text);
        if (token) { onOpen(token); return; }
        setError(text.trim()
            ? (en ? "Couldn't read the invite link.\nPaste the whole link you were sent." : "招待リンクを読み取れませんでした。\n送られてきたリンクを、最後まで貼ってください。")
            : (en ? "Paste an invite link." : "招待リンクを貼ってください。"));
        inputRef.current?.focus();
    };
    return (
        <form noValidate data-testid="album-join" onSubmit={(e) => { e.preventDefault(); open(); }}>
            <label htmlFor="album-invite" className={FORM_LABEL}>{label}</label>
            <div className="flex gap-2">
                <input ref={inputRef} id="album-invite" value={text} onChange={(e) => { setText(e.target.value); setError(null); }}
                       placeholder={en ? "Link or invite code" : "リンクか招待コード"} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                       aria-invalid={!!error} aria-describedby={error ? "album-invite-error album-invite-note" : "album-invite-note"} className={`${FORM_INPUT} flex-1 min-w-0`} />
                <button type="submit" className={`${BTN_LINE} min-h-[48px]! shrink-0 transition hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent`} style={{ touchAction: "manipulation" }}>{en ? "Open" : "開く"}</button>
            </div>
            {error && <SendError id="album-invite-error" message={error} className="mt-2" />}
            <p id="album-invite-note" className={`${FORM_HELP} whitespace-pre-line`}>
                {en ? "Paste the link you received as it is.\nYou don't need to log in just to see the photos." : "受け取ったリンクを、そのまま貼れます。\n写真を見るだけなら、ログインは要りません。"}
            </p>
        </form>
    );
}

/** 見出しと札2枚を、これから出る物と同じ高さで */
function AlbumBones() {
    const bone = "bg-surface-4 rounded";
    return (
        <>
            <div className={`${bone} h-3 w-[104px]`} />
            <div className={`${bone} mt-2 mb-4 h-[22px] w-[160px]`} />
            <div className="flex flex-col gap-3">
                {[0, 1].map((i) => (
                    <div key={i} className={`${CARD} p-4 lg:p-5`}>
                        <div className={`${bone} mt-1 h-[18px] w-3/5`} /><div className={`${bone} mt-2 h-3 w-[28%]`} />
                        <div className="mt-5 pt-[18px] border-t border-line">
                            <div className={`${bone} h-3.5 w-3/5`} /><div className="mt-3.5 h-11 rounded-full bg-surface-4" /><div className={`${bone} mt-5 h-3 w-4/5`} />
                        </div>
                    </div>
                ))}
            </div>
        </>
    );
}
