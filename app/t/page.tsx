"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowPathIcon, ClockIcon, ExclamationTriangleIcon, LinkIcon } from "@heroicons/react/24/outline";
import { userPublicFetch, userFetch, readApiError, sessionErrorMessage } from "../../lib/utils/api";
import { useAuth } from "../auth/context";
import { useToast } from "../../lib/hooks/useToast";
import { useOffline } from "../../lib/hooks/useOffline";
import { ROUTES } from "../../lib/routes";
import { tripPeriodText } from "../../lib/utils/tripDates";
import { MoreLink } from "../components/SectionHead";
import OfflineIcon from "../components/OfflineIcon";
import {
    OFFLINE_TITLE, RetryButton, STATE_ACTION_CLASS, STATE_LAYOUT, StateMark, StateMessage, StateTitle,
} from "../components/StateViews";

/**
 * 旅行プランへの招待（`/t?t=<トークン>`・2026-11-12・板 Trips_invite）。
 *
 * 形は共同アルバムの招待（`/j`）と同じ: **見るのはログイン不要、参加はログイン**。
 * 見せるのは題・日付・人数・場所の数だけ（サーバーの `GET /trip-invites/{token}` がそれしか返さない。
 * 仲間の名前・日程の中身・会話は、参加してから旅行プランの頁で見る）。
 * 参加すると、そのプランは旅行プランの頁（Web）とアプリの旅行プランの一覧に並ぶ。
 */

type InviteTrip = { title: string; startDate?: string; endDate?: string; memberCount: number; spotCount: number };

/** 開けない理由。`failed`（通信）だけはリンクが生きているので、読み直させる */
type View =
    | { kind: "loading" }
    | { kind: "ok"; trip: InviteTrip }
    | { kind: "closed"; title: string; message: string; expired?: boolean }
    | { kind: "failed" };

const NAME = "旅行プランへの招待";
const JOIN_FAILED = "参加できませんでした。もう一度お試しください。";

/** サーバーの理由（「この招待リンクは期限が切れています。送った人にもう一度もらってください」）を、題と文に分ける */
function closedView(reason: string): View {
    const [head, ...rest] = reason.split("。").map((s) => s.trim()).filter(Boolean);
    return {
        kind: "closed",
        title: head.replace(/^(この招待リンクは)/, "$1\n"),
        message: rest.length > 0 ? `${rest.join("。")}。` : "参加したいときは、送った人に\n新しいリンクをもらってください。",
        expired: head.includes("期限"),
    };
}

const BOX = "mx-auto w-full max-w-[592px] px-4 pt-8 pb-12 lg:pt-16";
const CARD = "rounded-2xl bg-surface ring-1 ring-line px-5 pt-8 pb-6 lg:p-12 text-center";
const FACTS = "m-0 mt-6 border-y border-line";
const EYEBROW = "m-0 eyebrow text-accent";

function Fact({ name, value, className = "" }: { name: string; value: string; className?: string }) {
    return (
        <div className={className}>
            <dt className="text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{name}</dt>
            <dd className="m-0 mt-1 font-semibold text-white tabular-nums" style={{ fontSize: "17px", lineHeight: "24px" }}>{value}</dd>
        </div>
    );
}

/** 札と同じ形、同じ高さの骨組み（読み終わったときに中身がずれない） */
function CardBones() {
    const bone = (w: string, h: number, mt = 0) =>
        <div className="mx-auto max-w-full rounded-md bg-surface-4" style={{ width: w, height: h, marginTop: mt }} />;
    return (
        <main className="bg-bg text-white">
            {/* 事前描画で焼かれるのもこの形。見出しと main をここにも置く */}
            <h1 className="sr-only">{NAME}</h1>
            <div className={BOX} role="status">
                <span className="sr-only">読み込み中</span>
                <div className={CARD} aria-hidden="true" data-testid="invite-bones">
                    {bone("132px", 12, 2)}
                    {bone("200px", 26, 17)}
                    <div className="mt-[27px] border-y border-line">
                        <div className="py-4">{bone("28px", 12, 2)}{bone("196px", 18, 8)}<div className="h-1" /></div>
                        <div className="flex py-4 border-t border-line">
                            <div className="flex-1">{bone("28px", 12, 2)}{bone("36px", 18, 8)}<div className="h-1" /></div>
                            <div className="flex-1 border-l border-line">{bone("28px", 12, 2)}{bone("52px", 18, 8)}</div>
                        </div>
                    </div>
                    {bone("272px", 14, 18)}
                    {bone("288px", 14, 4)}
                    <div className="mt-[26px] h-[50px] rounded-full bg-surface-4" />
                </div>
            </div>
        </main>
    );
}

/** 開けなかったとき。印、眉、題、どうすればよいか、ボタン1つ */
function InviteClosed({ view, onRetry }: { view: Extract<View, { kind: "closed" | "failed" }>; onRetry: () => void }) {
    const offline = useOffline();
    const failed = view.kind === "failed";
    return (
        <main className="bg-bg text-white">
            <div className={STATE_LAYOUT} role="alert">
                <StateMark tone="muted" icon={failed ? (offline ? OfflineIcon : ExclamationTriangleIcon) : view.expired ? ClockIcon : LinkIcon} />
                <p className={EYEBROW}>{NAME}</p>
                <StateTitle level={1} text={failed ? (offline ? OFFLINE_TITLE.ja : "招待リンクを\n開けませんでした") : view.title} />
                <StateMessage>{failed
                    ? `${offline ? "招待リンクを開けませんでした。" : "一時的な通信の問題かもしれません。"}\nリンクはそのまま使えます。`
                    : view.message}</StateMessage>
                {failed
                    ? <RetryButton onRetry={onRetry} className="mt-2" />
                    : <Link href={ROUTES.HOME} prefetch={false} className={`mt-2 ${STATE_ACTION_CLASS}`}>ホームに戻る</Link>}
            </div>
        </main>
    );
}

function TripInviteView() {
    const token = useSearchParams().get("t") ?? "";
    const { isAuthenticated, loading: authLoading } = useAuth();
    const { showToast } = useToast();
    const [view, setView] = React.useState<View>({ kind: "loading" });
    const [attempt, setAttempt] = React.useState(0);
    const [joined, setJoined] = React.useState(false);
    const [joining, setJoining] = React.useState(false);
    const [joinError, setJoinError] = React.useState("");

    React.useEffect(() => {
        if (!token) {
            setView({
                kind: "closed",
                title: "招待リンクが\n正しくありません",
                message: "リンクの一部が欠けているかもしれません。送られてきたリンクを、もう一度そのまま開いてください。",
            });
            return;
        }
        let alive = true;
        setView({ kind: "loading" });
        (async () => {
            let next: View = { kind: "failed" };
            try {
                const res = await userPublicFetch(`/trip-invites/${encodeURIComponent(token)}`);
                if (res.ok) {
                    const { trip } = await res.json() as { trip?: InviteTrip };
                    if (trip && typeof trip.title === "string") next = { kind: "ok", trip };
                } else if (res.status < 500) {
                    // 理由（期限が切れた、取り消された、見つからない）を言うのは、うちの口が理由を返したときだけ
                    const reason = await readApiError(res, "");
                    if (reason) next = closedView(reason);
                }
            } catch { /* 通信の失敗。読み直させる */ }
            if (alive) setView(next);
        })();
        return () => { alive = false; };
    }, [token, attempt]);

    const join = async () => {
        if (joining) return;
        setJoining(true);
        setJoinError("");
        try {
            const res = await userFetch(`/trip-invites/${encodeURIComponent(token)}/join`, { method: "POST" });
            if (!res.ok) {
                setJoinError(await readApiError(res, JOIN_FAILED));
                return;
            }
            setJoined(true);
            const data = await res.json().catch(() => ({})) as { already?: boolean };
            showToast(data.already ? "すでにこの旅行プランの仲間です" : "旅行プランに参加しました", "success");
        } catch (e) {
            setJoinError(sessionErrorMessage(e) ?? JOIN_FAILED);
        } finally {
            setJoining(false);
        }
    };

    // 参加すると押したボタンが消えるので、フォーカスを替わりの主の操作へ渡す
    const openRef = React.useRef<HTMLAnchorElement>(null);
    React.useEffect(() => { if (joined) openRef.current?.focus({ preventScroll: true }); }, [joined]);

    if (view.kind === "loading") return <CardBones />;
    if (view.kind !== "ok") return <InviteClosed view={view} onRetry={() => setAttempt((n) => n + 1)} />;

    const { trip } = view;
    const next = encodeURIComponent(`/t?t=${token}`);
    const period = tripPeriodText(trip.startDate, trip.endDate, false);
    const guest = !authLoading && !isAuthenticated;
    const main = `w-full ${STATE_ACTION_CLASS}`;
    return (
        <main className="bg-bg text-white">
            <div className={BOX}>
                <div className={CARD}>
                    <p className={EYEBROW}>{NAME}</p>
                    <h1 className="m-0 mt-3 font-serif font-bold text-[26px] leading-[32px] lg:text-[32px] lg:leading-[38px] text-balance wrap-anywhere [word-break:auto-phrase]">
                        {trip.title || "旅行プラン"}
                    </h1>
                    <dl className={FACTS}>
                        {period && <Fact name="日程" value={period} className="py-4 border-b border-line" />}
                        <div className="flex py-4">
                            <Fact name="仲間" value={`${trip.memberCount}人`} className="flex-1 min-w-0" />
                            {trip.spotCount > 0 && <Fact name="場所" value={`${trip.spotCount}か所`} className="flex-1 min-w-0 border-l border-line" />}
                        </div>
                    </dl>
                    <p className="m-0 mt-4 text-text-2 whitespace-pre-line text-balance [word-break:auto-phrase] max-lg:-mx-2" style={{ fontSize: "13px", lineHeight: "18px" }}>
                        {joined
                            ? "アプリの旅行プランにも並びます。\n日程を足したり、仲間と話したりできます。"
                            : "参加すると、あなたの旅行プランに並びます。\n日程を足したり、アプリで仲間と話したりできます。"}
                    </p>
                    {joinError && (
                        <p role="alert" className="m-0 mt-6 text-danger whitespace-pre-line" style={{ fontSize: "13px", lineHeight: "18px" }}>
                            {joinError.replace(/。(?=.)/g, "。\n")}
                        </p>
                    )}
                    <div className={joinError ? "mt-3" : "mt-6"}>
                        {joined ? (
                            <Link href={ROUTES.TRIPS} prefetch={false} className={main} ref={openRef}>
                                旅行プランを開く
                            </Link>
                        ) : authLoading ? (
                            <div className="h-[50px] rounded-full bg-surface-4" role="status"><span className="sr-only">ログインを確かめています</span></div>
                        ) : isAuthenticated ? (
                            <button type="button" onClick={join} aria-disabled={joining || undefined}
                                    className={`gap-2 aria-disabled:opacity-50 aria-disabled:cursor-default ${main}`} style={{ touchAction: "manipulation" }}>
                                {joining && <ArrowPathIcon aria-hidden="true" className="w-5 h-5 motion-safe:animate-spin" />}
                                参加する
                            </button>
                        ) : (
                            <>
                                <Link href={`${ROUTES.LOGIN}?next=${next}`} prefetch={false} className={main}>ログインして参加する</Link>
                                <p className="m-0 mt-2 flex items-center justify-center gap-1 text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>
                                    はじめての方は
                                    <MoreLink href={`${ROUTES.SIGNUP}?next=${next}`} label="新規登録する" />
                                </p>
                            </>
                        )}
                    </div>
                </div>
                {guest && (
                    <p className="m-0 mt-4 text-center text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>
                        ログインや登録のあと、このページに戻ります。
                    </p>
                )}
            </div>
        </main>
    );
}

export default function TripInvitePage() {
    return (
        <Suspense fallback={<CardBones />}>
            <TripInviteView />
        </Suspense>
    );
}
