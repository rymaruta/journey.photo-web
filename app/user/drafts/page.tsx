"use client";

import { usablePhotoRows } from "../../../lib/utils/apiRows";
import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useAuth } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { PhotoIcon, PlusIcon } from "@heroicons/react/24/outline";
import BackRow from "../../components/BackRow";
import OwnPageHead, { OWN_HEAD_ACTION } from "../../components/OwnPageHead";
import SignInToSee from "../../components/SignInToSee";
import { BTN_FILL } from "../../components/buttonStyles";
import { PAGE_BOX } from "../../components/spotListShape";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import type { Photo } from "@/lib/data/photos";
import { getLocalized } from "@/lib/data/photos";
import { log } from "../../../lib/utils/log";
import { isDaily } from "../../../lib/utils/photoKind";
import { ROUTES } from "../../../lib/routes";
import { formatStoredDateTime } from "@/lib/utils/photoDate";
import { useMemberGate } from "../../../lib/hooks/useMemberGate";
import MemberOnlyNotice from "../../components/MemberOnlyNotice";
import { publicImageUrl } from "@/lib/utils/seo";
import { useSignedImageRefetch } from "@/lib/hooks/useSignedImageRefetch";

export default function DraftsPage() {
    const { isAuthenticated, isAdminUser, isGeneralUser, userId } = useAuth();
    const { locale } = useLocale();
    const isJa = locale === "ja";

    const [drafts, setDrafts] = useState<Photo[]>([]);
    const [loadingDrafts, setLoadingDrafts] = useState(true);
    // 取得に失敗したかどうか。失敗を「下書き0件」と同じ見た目にすると、
    // 保存した下書きが消えたように見える（実際はサーバーに残っている）。
    const [loadError, setLoadError] = useState(false);

    // 未ログインは送らず、何の画面かを出す（`SignInToSee`）
    const gate = useMemberGate(false, false);

    const load = useCallback(async () => {
        setLoadingDrafts(true);
        // 取れなかったことを画面にも残す。
        // 以前は失敗してもログを出すだけで drafts が [] のままだったので、
        // 「下書きはありません」＋アップロードの誘導が出た。
        // 保存した下書きが消えたように見えるが、実際はサーバーに残っている。
        setLoadError(false);
        try {
            const { userFetch } = await import("../../../lib/utils/api");
            const res = await userFetch("/user/photos?kind=all");
            if (res.ok) {
                // 読めない行は落とす（1件の巻き添えで下書きが全部消えないように）
                const all = usablePhotoRows<Photo>(await res.json(), "GET /user/photos");
                if (!all) {
                    // **配列でない応答を「0件」に混ぜない。** このファイルの
                    // 上のコメントが「失敗を『下書き0件』と同じ見た目にすると、
                    // 保存した下書きが消えたように見える」と書いているとおり。
                    // 同じ周に `user/edit` で同じ判断をしながら、ここを
                    // 見落としていた
                    log.error("drafts response is not an array");
                    setLoadError(true);
                    return;
                }
                setDrafts(all.filter((p) => p.published === false));
            } else {
                log.error("drafts fetch failed", { status: res.status });
                setLoadError(true);
            }
        } catch (e) {
            log.error("drafts load error:", e);
            setLoadError(true);
        } finally {
            setLoadingDrafts(false);
        }
    }, []);

    useEffect(() => {
        if (isAuthenticated && (isAdminUser || isGeneralUser)) void load();
    }, [isAuthenticated, isAdminUser, isGeneralUser, load]);

    // 公開範囲を絞った下書きの画像は期限つきの URL（`/user/photos` が署名する）。
    // 開いたまま期限が過ぎて割れたら、取り直して新しい URL をもらう（2026-10-18 判断・札 #294）
    const reloadSigned = useCallback(() => { void load(); }, [load]);
    useSignedImageRefetch(reloadSigned, isAuthenticated);

    // 権限が無い人はログイン画面へ送り返さない（/login が押し返して往復する）
    if (gate === "no-group") return <MemberOnlyNotice kind="edit" locale={locale} />;
    if (gate === "anonymous") return <SignInToSee page={{ ja: "下書き", en: "Drafts" }} locale={locale} />;

    const lc = isJa ? "ja" as const : "en" as const;
    // **事前描画で焼かれるのは、認証を確かめる前のこの形**（題と骨組み）。JS が走る前に見えるのもここ
    const waiting = gate === "loading" || loadingDrafts;
    const none = !waiting && !loadError && drafts.length === 0;
    // 0件のあいだは下の「まだ下書きがありません」が同じ行き先のボタンを持つので、上には出さない
    const add = !none && (
        <Link href={ROUTES.UPLOAD} prefetch={false} className={`${OWN_HEAD_ACTION} ${BTN_FILL}`} style={{ touchAction: "manipulation" }}>
            <PlusIcon aria-hidden="true" className="h-5 w-5" />
            {isJa ? "写真を追加する" : "Add photos"}
        </Link>
    );

    return (
        <main className="min-h-screen bg-bg text-white">
            <div className={`${PAGE_BOX} pb-16`}>
                <BackRow href={userId ? ROUTES.USER_PROFILE(userId) : ROUTES.HOME} label={isJa ? "マイページに戻る" : "Back to your page"} />
                <OwnPageHead
                    title={isJa ? "下書き" : "Drafts"}
                    count={drafts.length > 0 ? (isJa ? `${drafts.length}枚` : String(drafts.length)) : undefined}
                    lead={isJa
                        ? <>写真を下書きに保存しておくと、あとでタイトルや撮影地を入れて公開できます。<br className="hidden lg:inline" />下書きは、あなただけに見えます。</>
                        : "Keep photos as drafts, then add a title and location and publish them later. Only you can see your drafts."}
                    action={add}
                />

                {waiting ? (
                    <LoadingState kind="drafts" locale={lc} className="mt-6 lg:mt-8" />
                ) : loadError ? (
                    <ErrorState
                        locale={lc}
                        title={isJa ? "下書きを読み込めませんでした" : "Couldn't load your drafts"}
                        message={isJa ? "下書きが消えたわけではありません。\n通信を確かめて、もう一度お試しください。" : "Your drafts haven't been removed.\nCheck your connection and try again."}
                        safe={isJa ? "下書きが消えたわけではありません。" : "Your drafts haven't been removed."}
                        onRetry={load}
                    />
                ) : none ? (
                    <EmptyState
                        icon={PhotoIcon}
                        title={isJa ? "まだ下書きがありません" : "No drafts yet"}
                        message={isJa ? "投稿の画面で「下書きに保存する」を押すと、\nここに残ります。" : "Photos you save as drafts when posting stay here."}
                        action={{ label: isJa ? "写真を追加する" : "Add photos", href: ROUTES.UPLOAD }}
                    />
                ) : (
                    <section aria-label={isJa ? "下書きの写真" : "Your drafts"} className="mt-6 lg:mt-8">
                        <p className="m-0 text-xs text-text-3">{isJa ? "押すと、続きを書いて公開できます。" : "Open one to finish and publish it."}</p>
                        <ul className="m-0 mt-3 grid list-none grid-cols-2 gap-x-3 gap-y-6 p-0 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-10">
                            {drafts.map((p) => {
                                const title = getLocalized(p.title, locale) || (typeof p.title === "string" ? p.title : "");
                                // 写真ページ（PhotoPageClient の shotAt）と同じ整形。
                                // 以前は生の値（"2024-10-12T08:30:15+09:00" 等）を
                                // そのまま出していた。整形できない値は出さない。
                                // exif 側が整形できない文字列でも、有効な date が
                                // あればそちらを出す（|| で先に選ぶと丸ごと消える）。
                                const dateText = formatStoredDateTime(p.exif?.dateTimeOriginal, lc)
                                    ?? formatStoredDateTime(p.date, lc) ?? "";
                                return (
                                    <li key={p.id} className="min-w-0">
                                        <Link
                                            href={ROUTES.EDIT(p.id)}
                                            prefetch={false}
                                            className="group block rounded-xl text-white no-underline focus:outline-hidden focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
                                            style={{ touchAction: "manipulation" }}
                                        >
                                            <span className="relative block aspect-square overflow-hidden rounded-xl bg-surface-4" style={{ backgroundColor: p.dominantColor ?? undefined }}>
                                                {(p.thumbSrc || p.src) && (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                        src={publicImageUrl(p.thumbSrc || p.src)}
                                                        alt=""
                                                        loading="lazy"
                                                        className="absolute inset-0 w-full h-full object-cover"
                                                    />
                                                )}
                                            </span>
                                            {title
                                                ? <span className="mt-2 line-clamp-2 font-serif text-lg font-semibold">{title}</span>
                                                : <span className="mt-2.5 block text-base text-text-3">{isDaily(p) ? (isJa ? "日常" : "Daily") : (isJa ? "無題" : "Untitled")}</span>}
                                            {!isDaily(p) && <span className={`block truncate text-sm ${p.location ? "text-text-2" : "text-text-3"}`}>
                                                {p.location || (isJa ? "撮影地なし" : "No location")}
                                            </span>}
                                            {dateText && <span className="mt-0.5 block text-xs text-text-3 tabular-nums">{dateText}</span>}
                                        </Link>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                )}
            </div>
        </main>
    );
}
