"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePrivateLinkToken } from "../../lib/hooks/usePrivateLinkToken";
import { userPublicFetch, sessionErrorMessage } from "../../lib/utils/api";
import { ROUTES } from "../../lib/routes";
import { QrCodeIcon } from "@heroicons/react/24/outline";
import { ErrorState, STATE_ACTION_CLASS, STATE_LAYOUT, StateMark, StateMessage, StateTitle } from "../components/StateViews";

/**
 * プロフィールの QR の着地点（`/qr?t=<合図>`・札 journey.photo-ios#545・2026-11-12）。
 *
 * QR の中身は `https://journey-photo.com/qr?t=<合図>`。合図は本人が「QR コードを更新」すると替わり、
 * 前の QR は使えなくなる（LINE と同じ）。この頁は `GET /qr/{合図}`（ログイン不要）で人を引き、
 * 使えればその人の頁へ送る。使えなければ理由を1つの言葉で出す。
 *
 * - **クエリの形**（`/qr/<合図>` ではない）: サイトは静的な書き出しで、列挙していないパスは開けない
 *   （共同アルバムの招待 `/j?t=` と同じ形）
 * - 2026-11-12 判断: 設計の案は `/q?t=` だったが、`/q` は今日の一問の頁。同じ頁に2つの役を持たせず `/qr` に置いた
 * - 「期限切れ」「取り消し」「無い」を分けない——どれも相手に新しい QR を出してもらう以外に手が無い
 * - 主ボタンは写真の無い画面なので真鍮の塗りに墨（デザインの板の決まり・招待の頁と同じ）
 */

const QR_UNUSABLE_TITLE = "この QR コードは使えません";
const QR_UNUSABLE_HINT = "新しい QR コードに替わったのかもしれません。\n相手に、今の QR コードを出してもらってください。";
const QR_FAILED = "QR コードを確かめられませんでした";
const QR_SAFE = "QR コードを読み取り直さなくても、\n下のボタンで確かめ直せます。";

/** 合図の形（サーバーの `isValidQrToken` と同じ）。形の悪いものは口を叩かずに「使えません」 */
const TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;

type View =
    | { kind: "loading" }
    | { kind: "unusable" }
    | { kind: "failed"; reason?: string };

function QrLanding() {
    // 合図は state に持ち、URL からはすぐ外す（GA4・履歴に残さない・`usePrivateLinkToken`）
    const token = usePrivateLinkToken();
    const router = useRouter();
    const [view, setView] = React.useState<View>({ kind: "loading" });
    const [attempt, setAttempt] = React.useState(0);
    /** 引けた人の頁。**送るのは別の効果で。** 引く効果の合図に router を入れると、router が替わるたびに
     *  引き直して「読み込み中 → 引く → 読み込み中…」が止まらない（試験の模型で実際に止まらなかった） */
    const [target, setTarget] = React.useState<string | null>(null);

    React.useEffect(() => {
        if (target) router.replace(target);
    }, [target, router]);

    React.useEffect(() => {
        if (!TOKEN_RE.test(token)) {
            setView({ kind: "unusable" });
            return;
        }
        let alive = true;
        setView({ kind: "loading" });
        (async () => {
            try {
                const res = await userPublicFetch(`/qr/${encodeURIComponent(token)}`);
                if (!alive) return;
                const data = await res.json().catch(() => ({})) as { userId?: unknown; error?: unknown };
                if (!alive) return;
                if (res.ok && typeof data.userId === "string" && data.userId) {
                    setTarget(ROUTES.USER_PROFILE(data.userId));
                    return;
                }
                // **うちの口の 404（`{ error }` つき）だけを「使えません」と読む。** 口がまだ無いときに
                // API Gateway が返す 404（`{ message }`）まで「使えません」にすると、使える QR を使えないと言う
                if (res.status === 404 && typeof data.error === "string") {
                    setView({ kind: "unusable" });
                    return;
                }
                setView({ kind: "failed" });
            } catch (e) {
                if (!alive) return;
                setView({ kind: "failed", reason: sessionErrorMessage(e) ?? undefined });
            }
        })();
        return () => { alive = false; };
    }, [token, attempt]);

    if (view.kind === "loading") return <Opening />;

    return (
        <main className="bg-bg text-white">
            {view.kind === "failed" ? (
                <div role="alert">
                    <ErrorState
                        headingLevel={1}
                        title={QR_FAILED}
                        // 理由（圏外など）が分かっているときは、共通の文の代わりにそれを出す
                        message={view.reason && `${view.reason.replace(/。$/, "")}。\n${QR_SAFE}`}
                        safe={QR_SAFE}
                        onRetry={() => setAttempt((n) => n + 1)}
                        className="lg:pt-20"
                    />
                </div>
            ) : (
                <div className={`${STATE_LAYOUT} lg:pt-20`}>
                    <StateMark icon={QrOffIcon} tone="muted" />
                    <StateTitle level={1} text={QR_UNUSABLE_TITLE} />
                    <StateMessage>{QR_UNUSABLE_HINT}</StateMessage>
                    <Link href={ROUTES.HOME} prefetch={false} className={`mt-2 ${STATE_ACTION_CLASS}`}>みんなの写真を見る</Link>
                </div>
            )}
        </main>
    );
}

/** 使えない QR の印（QR に白い斜線。斜線の下は黒く抜く） */
function QrOffIcon({ strokeWidth, ...props }: React.SVGProps<SVGSVGElement>) {
    return (
        <svg viewBox="0 0 24 24" fill="none" {...props}>
            <QrCodeIcon width={24} height={24} strokeWidth={strokeWidth} />
            <path d="M3 21 21 3" stroke="var(--color-bg)" strokeWidth={4} />
            <path d="M3 21 21 3" stroke="#fff" strokeWidth={1.6} strokeLinecap="round" />
        </svg>
    );
}

/** 確かめている間。事前描画で焼かれるのもこの形なので、見出しと main をここに置く */
function Opening() {
    const bone = "bg-surface-4";
    return (
        <main className="bg-bg text-white">
            <div role="status" className={`${STATE_LAYOUT} px-4! lg:px-0! lg:pt-20`}>
                <StateMark icon={QrCodeIcon} tone="accent" />
                <StateTitle level={1} text="プロフィールを開いています" />
                <StateMessage>QR コードを確かめて、相手のプロフィールへ進みます。</StateMessage>
                <div aria-hidden="true" className="mt-5 w-full rounded-2xl bg-surface ring-1 ring-line p-4 lg:p-5">
                    <div className="flex items-center gap-4">
                        <div className={`${bone} w-16 h-16 flex-none rounded-full`} />
                        <div className="flex-1 flex flex-col gap-2.5">
                            <div className={`${bone} h-4 w-[56%] rounded-md`} />
                            <div className={`${bone} h-3 w-[36%] rounded-md`} />
                        </div>
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-1">
                        {[0, 1, 2].map((i) => <div key={i} className={`${bone} aspect-square rounded-md`} />)}
                    </div>
                </div>
            </div>
        </main>
    );
}

export default function QrPage() {
    // `useSearchParams` は Suspense の中で使う（静的な書き出しの前提・`/j` と同じ形）
    return (
        <Suspense fallback={<Opening />}>
            <QrLanding />
        </Suspense>
    );
}
