"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { ArrowPathIcon, CheckIcon, ChevronRightIcon, ClockIcon, ExclamationTriangleIcon, LinkIcon, PhotoIcon, UsersIcon } from "@heroicons/react/24/outline";
import { usePrivateLinkToken } from "../../lib/hooks/usePrivateLinkToken";
import { userPublicFetch, userFetch, readApiError, sessionErrorMessage } from "../../lib/utils/api";
import { useAuth } from "../auth/context";
import { useOffline } from "../../lib/hooks/useOffline";
import { useToast } from "../../lib/hooks/useToast";
import { loginWithNext, ROUTES, signupWithNext } from "../../lib/routes";
import { readJoinedAlbums, rememberJoinedAlbum } from "../../lib/utils/joinedAlbums";
import { BTN_FILL } from "../components/buttonStyles";
import { CARD } from "../components/rowStyles";
import OfflineIcon from "../components/OfflineIcon";
import SectionHead from "../components/SectionHead";
import SendError from "../components/SendError";
import { SPOT_FRAME } from "../components/spotListShape";
import {
    EmptyState, LoadingState, OFFLINE_TITLE, RetryButton, STATE_ACTION_CLASS, STATE_LAYOUT, StateMark, StateMessage, StateTitle,
} from "../components/StateViews";
import { useIsWide } from "../../lib/hooks/useIsWide";
import { AlbumGrid, AlbumMosaic, membersText, type AlbumPhoto } from "../user/albums/AlbumPhotos";

/**
 * 共同アルバムの招待（案C・板 Social_invite・2026-12-26）。
 *
 * **`/j?t=<トークン>` というクエリ形式**にしてある。このサイトは静的書き出しで
 * `dynamicParams = false`（列挙外は404）なので、`/j/<トークン>` にすると
 * **全トークンをビルド時に列挙しないと開けない**。`/?photo=<id>`・
 * `/users?id=` と同じ形で、実績がある。
 *
 * **閲覧はログイン不要。** 開いた瞬間にログインを求めると、拡散の輪が
 * そこで切れる。参加と投稿だけログインが要る。
 */

type InviteAlbum = { id: string; title: string; memberCount: number };

const EYEBROW = "m-0 eyebrow text-accent";
const touch = { touchAction: "manipulation" } as const;

/** 開けなかった訳。`network` だけはリンクが生きているので、もう一度を出す */
type Trouble = { icon: React.ComponentProps<typeof StateMark>["icon"]; title: string; message: string };
const TROUBLES = {
    broken: { icon: LinkIcon, title: "招待リンクが正しくありません", message: "リンクの一部が欠けているかもしれません。\n送られてきたリンクを、\nもう一度そのまま開いてください。" },
    expired: { icon: ClockIcon, title: "この招待リンクは\n期限が切れています", message: "送った人に、もう一度もらってください。" },
    revoked: { icon: LinkIcon, title: "この招待リンクは\n取り消されています", message: "参加したいときは、送った人に\n新しいリンクをもらってください。" },
    missing: { icon: LinkIcon, title: "この招待リンクは\n見つかりません", message: "参加したいときは、送った人に\n新しいリンクをもらってください。" },
} satisfies Record<string, Trouble>;

/** 断られた訳を読む。期限切れと取り消しは、どちらも 410 なので文で見分ける（`api-user/src/invite.ts`） */
async function troubleOf(res: Response): Promise<Trouble | "network"> {
    const reason = await readApiError(res, "");
    if (/期限/.test(reason)) return TROUBLES.expired;
    if (/取り消/.test(reason) || res.status === 410) return TROUBLES.revoked;
    if (res.status === 404) return TROUBLES.missing;
    if (res.status === 400) return TROUBLES.broken;
    // 混雑や不調では、リンクは生きている
    return "network";
}

function InviteView() {
    // 合図は state に持ち、URL からはすぐ外す（GA4・履歴に残さない・`usePrivateLinkToken`）
    const token = usePrivateLinkToken();
    const { isAuthenticated, loading: authLoading, userId } = useAuth();
    const { showToast } = useToast();
    const wide = useIsWide();

    const [trouble, setTrouble] = React.useState<Trouble | "network" | null>(token ? null : TROUBLES.broken);
    const [album, setAlbum] = React.useState<InviteAlbum | null>(null);
    const [photos, setPhotos] = React.useState<AlbumPhoto[]>([]);
    /** いま参加した（端末の控えにあるだけなら false） */
    const [joinedNow, setJoinedNow] = React.useState(false);
    const [joining, setJoining] = React.useState(false);
    const [joinError, setJoinError] = React.useState<string | null>(null);

    const load = React.useCallback(async () => {
        try {
            const res = await userPublicFetch(`/invites/${encodeURIComponent(token)}`);
            if (!res.ok) { setTrouble(await troubleOf(res)); return; }
            const data = await res.json() as { album?: InviteAlbum; photos?: AlbumPhoto[] };
            if (!data.album?.id) { setTrouble("network"); return; }
            setAlbum(data.album);
            setPhotos(Array.isArray(data.photos) ? data.photos : []);
            setTrouble(null);
        } catch {
            setTrouble("network");
        }
    }, [token]);
    React.useEffect(() => { if (token) void load(); }, [token, load]);

    // 参加したことのあるアルバムは、初めから「参加済み」の形で出す（この端末の控え）
    const joinedBefore = React.useMemo(
        () => !!album && isAuthenticated && readJoinedAlbums(userId).some((e) => e.id === album.id),
        [album, isAuthenticated, userId],
    );

    const join = async () => {
        if (joining || !album) return;
        setJoining(true);
        setJoinError(null);
        const fallback = "参加できませんでした。\nもう一度お試しください。";
        try {
            const res = await userFetch(`/invites/${encodeURIComponent(token)}/join`, { method: "POST" });
            if (!res.ok) { setJoinError(await readApiError(res, fallback)); return; }
            // 参加したアルバムをこの端末に覚える（アルバムの頁の「参加しているアルバム」。
            // サーバーの一覧は自分が作った分しか返さないので、覚えないと入口が消える・iOS `JoinedAlbumsStore`）
            rememberJoinedAlbum(userId, { id: album.id, title: album.title, token });
            // 招待リンクは共有されるので、同じ人が二度開くのは普通に起きる。
            // サーバーは `already` で区別を返すので、文言も人数も分ける
            const data = await res.json().catch(() => ({})) as { already?: boolean };
            if (!data.already) setAlbum({ ...album, memberCount: album.memberCount + 1 });
            setJoinedNow(true);
            showToast(data.already ? "すでにこのアルバムに参加しています" : "このアルバムに参加しました", "success");
        } catch (e) {
            setJoinError(sessionErrorMessage(e) ?? fallback);
        } finally {
            setJoining(false);
        }
    };

    if (trouble) return <InviteTrouble trouble={trouble} onRetry={load} />;
    if (!album) return <InviteLoading />;

    // 写真のある画面の主ボタンは白、無い画面は真鍮
    const main = `${BTN_FILL} flex w-full items-center justify-center gap-2 no-underline transition active:scale-[0.98] aria-disabled:opacity-50 aria-disabled:cursor-default focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${photos.length > 0 ? "bg-primary text-ink hover:bg-white/90" : "bg-accent-fill text-ink hover:brightness-110"}`;
    const joined = joinedNow || joinedBefore;
    const back = `/j?t=${token}`;

    const none = photos.length === 0;
    const gap = wide ? " mt-5" : "";
    const says = joinedNow && <p className="m-0 mt-1 text-sm text-text-2">招待リンクが使える間は、<br />「共同アルバム」からも開けます。</p>;
    /** 参加、または写真を足す。PC は札の中、スマホは画面の下 */
    const act = joined ? (
        <Link href={`${ROUTES.UPLOAD}?album=${encodeURIComponent(album.id)}`} prefetch={false} className={`${main}${gap}`} style={touch}>写真を追加する</Link>
    ) : authLoading ? (
        // 確かめている間も高さを変えない（PC の下の空きはログイン前の2行の分）
        <div role="status" aria-label="読み込み中" className={`h-[50px] rounded-full bg-surface-4${wide ? " mt-5 mb-[72px]" : ""}`} />
    ) : isAuthenticated ? (
        <>
            {joinError && <SendError message={joinError} className={`text-left ${wide ? "mt-4 -mb-2" : "mb-2"}`} />}
            <button type="button" onClick={() => void join()} aria-disabled={joining || undefined} aria-busy={joining || undefined} className={`${main}${gap}`} style={touch}>
                {joining && <ArrowPathIcon aria-hidden="true" className="h-5 w-5 motion-safe:animate-spin" />}このアルバムに参加する
            </button>
        </>
    ) : (
        <>
            {/* **閲覧は誰でも、参加はログイン。** 戻り先を渡して、ログインや登録のあとこの招待へ帰ってこられるようにする */}
            <Link href={loginWithNext(back)} prefetch={false} className={`${main}${gap}`} style={touch}>ログインして参加する</Link>
            <div className={`flex items-center justify-center gap-1 text-sm text-text-2 ${wide ? "mt-2" : "mt-1 -mb-2"}`}>
                <span>はじめての方は</span>
                <Link href={signupWithNext(back)} prefetch={false} style={touch}
                      className="inline-flex items-center gap-1 min-h-[44px] rounded font-semibold text-accent no-underline hover:text-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
                    新規登録する<ChevronRightIcon aria-hidden="true" className="h-4 w-4" />
                </Link>
            </div>
        </>
    );
    const guest = !joined && !authLoading && !isAuthenticated;
    const emptyBlock = <EmptyState icon={PhotoIcon} headingLevel={2} className="pt-8! pb-2!" title={"ここで見られる写真は、\nまだありません"} message="参加すると、自分の写真を追加できます。" />;
    const eyebrow = joined ? "参加しているアルバム" : "共同アルバムに招待されています";
    const name = album.title || "無題のアルバム";

    // スマホ（iOS の `InviteView`）: 組み絵、左寄せの題、4列の格子、参加は画面の下
    if (!wide) {
        return (
            <main className={SPOT_FRAME}>
                <AlbumMosaic photos={photos} />
                <div className={none ? "pt-6" : "pt-4"}>
                    <p className={EYEBROW}>{eyebrow}</p>
                    <h1 className="m-0 mt-2 font-serif font-bold text-3xl text-white [overflow-wrap:anywhere] [word-break:auto-phrase]">{name}</h1>
                    {/* **枚数は出さない。** サーバーは返さない——消された写真の ID を持ち続けるので、数えると嘘になる */}
                    <p className="m-0 mt-2 text-[13px] leading-[18px] text-text-2 tabular-nums">{membersText(album.memberCount, false)}</p>
                    {joinedNow && <p className="m-0 mt-3 flex items-center gap-2 text-sm text-white"><CheckIcon aria-hidden="true" className="h-4 w-4 text-success" />参加しました</p>}
                    {says}
                    {!joined && !none && <p className="m-0 mt-3 text-sm text-text-2">参加すると、自分の写真も追加できます。</p>}
                    {guest && <p className="m-0 mt-1 text-xs text-text-3">写真を見るだけなら、ログインは要りません。</p>}
                </div>
                {none ? emptyBlock : (
                    <section aria-labelledby="invite-photos" className="mt-6">
                        <h2 id="invite-photos" className="m-0 mb-2.5 text-[13px] leading-[18px] font-semibold text-text-2">このアルバムの写真</h2>
                        <AlbumGrid photos={photos} en={false} />
                    </section>
                )}
                <div data-testid="invite-bar" className="sticky z-30 mt-6 -mx-4 bg-bg px-4 py-3 sm:-mx-6 sm:px-6"
                     style={{ bottom: "calc(var(--bottom-bar-h, 84px) + var(--mini-player-h, 0px))" }}>
                    {act}
                </div>
            </main>
        );
    }

    return (
        <main className={`${SPOT_FRAME} pt-10! pb-[72px]`}>
            <div className={none ? "mx-auto max-w-[360px]" : "grid grid-cols-[360px_minmax(0,1fr)] items-start gap-12"}>
                <div className={`${CARD} px-8 pt-10 pb-8 text-center ${none ? "" : "sticky top-24"}`}>
                    <p className={EYEBROW}>{eyebrow}</p>
                    <h1 className="m-0 mt-3 font-serif font-bold text-4xl text-white text-balance [overflow-wrap:anywhere] [word-break:auto-phrase]">{name}</h1>
                    <p className="m-0 mt-2 flex items-center justify-center gap-1.5 text-sm text-text-2 tabular-nums">
                        <UsersIcon aria-hidden="true" className="h-4 w-4" />{membersText(album.memberCount, false)}
                    </p>
                    {joinedNow && (
                        <p className="m-0 mt-3 flex items-center justify-center gap-2 text-sm text-white">
                            <CheckIcon aria-hidden="true" className="h-4 w-4 text-success" />参加しました
                        </p>
                    )}
                    {says}
                    {/* 写真が無いときは、下の空の文が同じ事を言う */}
                    {!joined && !none && <p className="m-0 mt-5 text-sm text-text-2">参加すると、自分の写真も追加できます。</p>}
                    {act}
                    {guest && <p className="m-0 mt-1 text-xs text-text-3">写真を見るだけなら、ログインは要りません。</p>}
                </div>
                {none ? emptyBlock : (
                    <section aria-labelledby="invite-photos" className="min-w-0">
                        <SectionHead className="mb-4" id="invite-photos" eyebrow="新しい順" title="アルバムの写真" />
                        <AlbumGrid photos={photos} en={false} />
                    </section>
                )}
            </div>
        </main>
    );
}

/** 開けないリンク。**招待リンクは30日で切れる**ので、ここには実際に人が着地する */
function InviteTrouble({ trouble, onRetry }: { trouble: Trouble | "network"; onRetry: () => Promise<void> }) {
    const offline = useOffline();
    const network = trouble === "network";
    const shown: Trouble = !network ? trouble : offline
        ? { icon: OfflineIcon, title: OFFLINE_TITLE.ja, message: "招待リンクを開けませんでした。\nリンクはそのまま使えます。" }
        : { icon: ExclamationTriangleIcon, title: "招待リンクを\n開けませんでした", message: "一時的な通信の問題かもしれません。\nリンクはそのまま使えます。" };
    return (
        <main className={SPOT_FRAME}>
            <div className={`${STATE_LAYOUT} lg:pt-20`} role="alert">
                <StateMark icon={shown.icon} tone="muted" />
                <p className={EYEBROW}>アルバムへの招待</p>
                <StateTitle text={shown.title} level={1} />
                <StateMessage>{shown.message}</StateMessage>
                {network
                    ? <RetryButton onRetry={onRetry} className="mt-2" />
                    : <Link href={ROUTES.HOME} prefetch={false} className={`mt-2 ${STATE_ACTION_CLASS}`} style={touch}>ホームに戻る</Link>}
            </div>
        </main>
    );
}

/** 札と写真を、開いたときと同じ形の骨組みで */
function InviteLoading() {
    const bone = "bg-surface-4 rounded";
    return (
        <main className={`${SPOT_FRAME} lg:pt-10!`}>
            {/* 読み上げは見出しで頁を渡り歩くので、読み込み中も1つ置く */}
            <h1 className="sr-only">アルバムへの招待</h1>
            <LoadingState bones={(
                <>
                    <div className="lg:hidden">
                        <div className="-mx-4 h-[300px] bg-surface-4 sm:-mx-6" />
                        <div className={`${bone} mt-4 h-3 w-[160px]`} /><div className={`${bone} mt-3 h-[26px] w-[180px]`} /><div className={`${bone} mt-3 h-3.5 w-20`} />
                        <div className="mt-8 grid grid-cols-4 gap-0.5 overflow-hidden rounded-field">
                            {Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-square bg-surface-4" />)}
                        </div>
                    </div>
                    <div className="hidden lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start lg:gap-12">
                        <div className={`${CARD} px-8 pt-10 pb-8 flex flex-col items-center`}>
                            <div className={`${bone} mt-0.5 h-3 w-[120px]`} /><div className={`${bone} mt-[17px] h-[26px] w-[180px]`} />
                            <div className={`${bone} mt-[13px] h-3.5 w-20`} /><div className={`${bone} mt-4 h-3.5 w-[240px]`} />
                            <div className="mt-[22px] h-[50px] w-full rounded-full bg-surface-4" />
                        </div>
                        <div>
                            <div className={`${bone} mt-0.5 h-3 w-16`} /><div className={`${bone} mt-[5px] mb-4 h-[22px] w-40`} />
                            <div className="grid grid-cols-4 gap-1 overflow-hidden rounded-field">
                                {Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-square bg-surface-4" />)}
                            </div>
                        </div>
                    </div>
                </>
            )} />
        </main>
    );
}

export default function InvitePage() {
    // `useSearchParams` は Suspense の中で使う（静的書き出しの前提。`/users` も同じ形）。
    // **事前描画で焼かれるのはこの fallback**——JS が走る前に見えるのはここなので、見出しも骨組みもここに要る
    return (
        <Suspense fallback={<InviteLoading />}>
            <InviteView />
        </Suspense>
    );
}
