"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "../auth/context";
import { FederatedSignIn } from "./FederatedSignIn";
import { loginWithNext, signupWithNext } from "../../lib/routes";
import type { WebIds } from "../../lib/auth/federated";
import { track } from "../../lib/utils/analytics";

/**
 * **観光スポットの頁の投稿の誘いで、Apple か Google ですぐ登録する**（2026-11-29 判断・owner「1〜3、全部進めて」・
 * 集客の計画の「Web の頁で、アプリの強みを見せる」の次の段）。
 *
 * ログインしていない人が投稿の誘い（「ここで撮った写真を載せる」「最初の1枚を載せる」）を押すと、ログインの頁 →「アカウントを作る」→ 入力して送る →
 * 確認コード、と4回以上かかっていた。Apple と Google のボタンを誘いの中に置き、入ったらそのまま投稿の画面へ進む。
 *
 *     押す回数（未ログインの人が投稿の画面に着くまで）
 *       今  投稿する → アカウントを作る → 入力して送る → 確認コード（4回以上と、メールを開く手間）
 *       案  Apple で続ける → Apple の画面で続ける（2回）。Google は 2〜3回（アカウントを選ぶ（→ 続ける））
 *
 * - **ログインしている人・状態がまだ分からない間・ボタンを出せない間は、今の投稿のリンク（`children`）のまま。**
 *   サーバーが Web の宛先を返さない提供元のボタンは出さない（`FederatedSignIn` が決める）
 * - **メールの道も残す。** 「メールアドレスで登録」は登録の頁（戻り先は投稿の画面）。ログインの頁を挟まない（検索から来る人の多くは初めて・#432 と同じ）。
 *   メールで登録済みの人には、横に「ログイン」（ログインの頁・戻り先は投稿の画面）。どちらも文字のリンクで、当たりは 44px
 * - **外のスクリプト（Apple・Google）は、誘いが画面に近づいてから読む**（上下 600px）。検索から来て本文だけ読む人に、
 *   読み込みと Google への通信を負わせない
 * - ログインの途中（`loginWithTicket` が読み込み中を立てる）でもボタンを外さない。外すと続き（投稿の画面へ）が切れる
 * - **1行の形（`lead` を渡す・2026-12-02 判断）。** 「みんなの写真」が0枚のときの「まだ写真がありません ｜ 最初の1枚を載せる」の行は、
 *   説明のすぐ下（最初の画面の中）にある。ここでボタンを読み込みのあとに自動で差し替えると、行が崩れて下が押し下げられる
 *   （確かめ役の指摘）。だから行はいつも同じ形のまま置き、未ログインの人が押したときに、その下へ Apple・Google の段を開く。
 *   押す回数は Apple で 3回（最初の1枚を載せる → Apple で続ける → Apple の画面で続ける）。1回増えるのは、読み込みのあとに
 *   中身を動かさないため。ボタンを出せない間（提供元の設定が無い・まだ読めていない）は、押せばそのまま投稿の画面へ行く
 */
export default function SpotPostJoin({ uploadHref, isJa, className = "", lead, children }: {
    /** 投稿の画面（スポットを運ぶ `spotUploadHref`）。入ったあとの行き先と、メールの登録の戻り先 */
    uploadHref: string;
    isJa: boolean;
    /** ボタンのまとまりの外の余白（今のリンクの余白に合わせる） */
    className?: string;
    /** 投稿の誘いのリンク（「ここで撮った写真を載せる」など） */
    children: React.ReactNode;
    /** 1行の形にするときの左の文（上の注記）。渡すと、ボタンは押したときにだけ開く */
    lead?: React.ReactNode;
}) {
    const { isAuthenticated, loading } = useAuth();
    // 未ログインと分かったか。読み込み中は前の値のまま（ログインの途中で外さない）。描く途中で合わせる（React の「前の値から決める状態」の形）
    const [guest, setGuest] = useState(false);
    if (!loading && guest !== !isAuthenticated) setGuest(!isAuthenticated);

    const box = useRef<HTMLDivElement | null>(null);
    // 見張りの無い古いブラウザは、はじめから「近い」（ボタンを出す）
    const [near, setNear] = useState(() => typeof window !== "undefined" && typeof IntersectionObserver === "undefined");
    useEffect(() => {
        if (!guest || near) return;
        const el = box.current;
        if (!el) return;
        const io = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) setNear(true);
        }, { rootMargin: "600px 0px" });
        io.observe(el);
        return () => io.disconnect();
    }, [guest, near]);

    const [ids, setIds] = useState<WebIds>({ apple: null, google: null });
    const ready = guest && near && Boolean(ids.apple || ids.google);

    // 1行の形: 行は動かさず、押したときにだけ段を開く。開いたら「Apple で続ける」へ止まり先を移す（印が見える所・読み上げにも伝わる）
    const [open, setOpen] = useState(false);
    const panel = useRef<HTMLDivElement | null>(null);
    // 2026-12-02 判断: 「Apple で続ける」は Apple の部品を読み込むまで押せない（`disabled`）。押せない間は止まり先を
    // 移せないので、開いた瞬間に読み込みが終わっていないと止まり先が body に残っていた（CI で時々落ちた試験）。
    // 押せるようになるまで段を見張り、なったら移す。ただし、その間に利用者がほかへ止まり先を移していたら奪わない
    useEffect(() => {
        if (!open) return;
        const root = panel.current;
        if (!root) return;
        const tryFocus = (): boolean => {
            const buttons = Array.from(root.querySelectorAll<HTMLElement>("button, [role=button], a[href]"));
            const target = buttons.find((b) => /Apple/.test(b.textContent ?? "")) ?? buttons[0];
            if (!target || (target as HTMLButtonElement).disabled) return false;
            const active = document.activeElement;
            if (active && active !== document.body && !box.current?.contains(active)) return true;   // 利用者が移した
            target.focus();
            return true;
        };
        if (tryFocus()) return;
        const watch = new MutationObserver(() => { if (tryFocus()) watch.disconnect(); });
        watch.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] });
        return () => watch.disconnect();
    }, [open]);
    if (lead !== undefined) {
        const shown = ready && open;
        // 行のボタンは、段を開ける間だけ「開く」ボタンとして名乗る（aria-expanded）。出せない間はただのリンク
        const trigger = ready && React.isValidElement<Record<string, unknown>>(children)
            ? React.cloneElement(children, { "aria-expanded": open, "aria-controls": PANEL_ID })
            : children;
        return (
            <div ref={box}>
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-3">
                    {lead}
                    {/* 押す前に段を出せるときだけ、移動を止めて段を開く（`Link` は止めた押下では移らない） */}
                    <span className="contents" data-testid="spot-post-join-trigger"
                          onClickCapture={(e) => {
                              // 1行の形は「最初の1枚を載せる」だけが使う。段を開いたあとのもう1回は数えない（同じ人を2度数える）
                              if (!open) track("first_photo_tap", { placement: "spot" });
                              if (ready && !open) { e.preventDefault(); setOpen(true); }
                          }}>
                        {trigger}
                    </span>
                </div>
                {/* 開くまでは display:none にせず、高さ 0・はみ出しを隠す・見えない・inert で隠す。
                    幅は保つので、Google の部品が隠れたまま正しい幅で描ける（display:none だと幅 0 で測り、320 に落ちて Apple とそろわなかった）。
                    inert と visibility で、隠れている間は読み上げにもキーの順にも入らない */}
                {guest && near && (
                    <div ref={panel} id={PANEL_ID} data-testid="spot-post-join-panel" data-open={shown ? "true" : undefined}
                         inert={!shown} aria-hidden={shown ? undefined : true}
                         className={shown ? "" : "h-0 overflow-hidden invisible"}>
                        <JoinButtons uploadHref={uploadHref} isJa={isJa} ids={ids} onIds={setIds} hidden={false} className={`mt-3 ${className}`} />
                    </div>
                )}
            </div>
        );
    }

    return (
        <div ref={box}>
            {!ready && children}
            {guest && near && <JoinButtons uploadHref={uploadHref} isJa={isJa} ids={ids} onIds={setIds} hidden={!ready} className={className} />}
        </div>
    );
}

/** 1行の形で開く段の ID（行のボタンの aria-controls の行き先） */
const PANEL_ID = "spot-post-join-panel";

/** メールの道の文字のリンク（当たり 44px） */
const TEXT_LINK = "inline-flex min-h-11 items-center px-2 text-white/80 underline underline-offset-2 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded";
const TEXT_LINK_STYLE: React.CSSProperties = { fontSize: "14px", lineHeight: "20px", touchAction: "manipulation" };

/** Apple・Google のボタンとメールの道。出せる提供元が分かるまでは隠しておく（`hidden`） */
function JoinButtons({ uploadHref, isJa, ids, onIds, hidden, className }: {
    uploadHref: string;
    isJa: boolean;
    className: string;
    ids: WebIds;
    onIds: (ids: WebIds) => void;
    hidden: boolean;
}) {
    const router = useRouter();
    const [error, setError] = useState("");
    const names = [ids.apple ? "Apple" : "", ids.google ? "Google" : ""].filter(Boolean).join(isJa ? " か " : " or ");
    return (
        <div hidden={hidden} data-testid="spot-post-join" className={`${className} mx-auto flex w-full max-w-[400px] flex-col gap-[10px] text-center`}>
            {/* 文節ごとにまとめて、折り返しが読点の後ろに来るようにする（「進／みます」で割れない） */}
            <p className="m-0 text-white/70" style={{ fontSize: "13px", lineHeight: "20px", lineBreak: "strict" }}>
                {isJa
                    ? <><span className="inline-block">{names} で続けると、</span><span className="inline-block">そのまま投稿の画面に進みます。</span></>
                    : `Continue with ${names} to go straight to posting.`}
            </p>
            <FederatedSignIn mode="continue" placement="none" en={!isJa} onError={setError} onIds={onIds}
                onSignedIn={() => router.push(uploadHref)} />
            {/* 失敗は起きた所のすぐ下に（板 06）。書いたものは無いので、押し直せば同じ所から */}
            {error && (
                <p role="alert" className="m-0 text-danger" style={{ fontSize: "13px", lineHeight: "20px" }}>{error}</p>
            )}
            {/* メールの道: 初めての人は登録、メールで登録済みの人はログイン。区切りの記号は置かず、間を空ける */}
            <div className="flex flex-wrap items-center justify-center gap-x-4">
                <Link href={signupWithNext(uploadHref, "upload")} prefetch={false} data-testid="spot-post-join-email"
                    className={TEXT_LINK} style={TEXT_LINK_STYLE}>
                    {isJa ? "メールアドレスで登録" : "Sign up with email"}
                </Link>
                <Link href={loginWithNext(uploadHref, "upload")} prefetch={false} data-testid="spot-post-join-login"
                    className={TEXT_LINK} style={TEXT_LINK_STYLE}>
                    {isJa ? "ログイン" : "Log in"}
                </Link>
            </div>
        </div>
    );
}
