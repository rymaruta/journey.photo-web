"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Photo, Locale } from "@/lib/data/photos";
import { getLocalizedParagraphs, getPreferredMapLink, makeGoogleSearch } from "@/lib/data/photos";
import { photoOwnTitle, photoTitleFor } from "@/lib/utils/photoTitle";
import { useSwipe } from "../../../lib/hooks/useSwipe";
import { usePhotoLikes, type LikeResult } from "../../../lib/hooks/usePhotoLikes";
import { usePhotoSave } from "../../../lib/hooks/usePhotoSave";
import { useAuth } from "../../auth/context";
import { useToast } from "../../../lib/hooks/useToast";
import { useGuestPrompt } from "../../../lib/hooks/useGuestPrompt";
import { useImagePreloader } from "../../../lib/hooks/useImagePreloader";
import { track } from "../../../lib/utils/analytics";
import { copyToClipboard, shareUrl } from "../../../lib/utils/share";
import { siteConfig } from "../../../lib/utils/seo";
import { ROUTES } from "../../../lib/routes";
import { phoneImageHeight } from "../../../lib/utils/modalLayout";
import { log } from "../../../lib/utils/log";
import { lockBodyScroll, unlockBodyScroll } from "@/lib/utils/scrollLock";
import { hapticTap } from "../../../lib/utils/haptics";
import { HeartIcon } from "@heroicons/react/24/solid";
import ModalImage from "./ModalImage";
import { photoZoomTargetProps } from "@/lib/utils/photoZoom";
import { ModalTopBar, ModalPhotoNav, ModalActions } from "./ModalControls";
import ModalCaption from "./ModalCaption";
import ModalKeyboardHelp from "./ModalKeyboardHelp";
import { useFocusTrap, isBehindPriorityOverlay } from "../../../lib/hooks/useFocusTrap";
import { photoAltText } from "../../../lib/utils/photoAlt";
import { NO_TAP, doubleTapAction, isDoubleTap, type TapMark } from "../../../lib/utils/doubleTap";

type Props = {
    photos: Photo[];
    currentIndex: number;
    onClose: () => void;
    onNext: () => void;
    onPrev: () => void;
    locale: Locale;
    categoryDisplayMap?: Record<string, string>;
    mapLabel?: { ja: string; en: string };
    /**
     * 呼ぶ側が**一覧で既に持っている**保存済みの id（`useMySaves`）。
     * 渡すと、送るたびに `/user/saves/<id>` を聞きに行かなくなる。
     */
    savedIds?: ReadonlySet<string> | null;
    /** その一覧を**いま引いている最中**か（`null` だけでは「失敗した」と区別が付かない） */
    savesPending?: boolean;
};

export default function GalleryModal({
    photos, currentIndex, onClose, onNext, onPrev, locale,
    categoryDisplayMap = {},
    mapLabel = { ja: "地図で見る", en: "View on map" },
    savedIds = null, savesPending = false,
}: Props) {
    const p = photos[currentIndex];

    // --- All hooks must be called unconditionally before any early return ---

    const modalRef = useRef<HTMLDivElement | null>(null);
    const firstFocusableRef = useRef<HTMLButtonElement | null>(null);

    const [helpOpen, setHelpOpen] = useState(false);
    const helpOpenRef = useRef(false);
    useEffect(() => { helpOpenRef.current = helpOpen; }, [helpOpen]);


    // **枠ごと1本でスクロールする**（スマホは 2026-11-15 owner「文章だけスクロールできて、写真だけ固定なので見づらい」、PC も 2026-12-26 から）。
    // 下へ払って閉じるのは、指を置いた時も離した時も枠が一番上にあるときだけ。読んでから上へ戻す指（下へ払う形）で
    // 閉じないように（iOS の写真詳細も、一番上で下へ引いたときだけ前の画面へ戻る・札 #592）
    const frameRef = useRef<HTMLDivElement | null>(null);
    const touchStartTopRef = useRef(0);
    const closeIfAtTop = useCallback(() => {
        const top = frameRef.current?.scrollTop ?? 0;
        if (touchStartTopRef.current > 0 || top > 0) return;
        onClose();
    }, [onClose]);
    const { handlers: swipeHandlers } = useSwipe({
        onSwipeLeft: onNext, onSwipeRight: onPrev, onSwipeDown: closeIfAtTop,
        threshold: 50, velocityThreshold: 0.3,
    });
    // いいねはサーバーにも届ける。
    // 以前ここだけ useFavorites を直接使っていたため、モーダルで押した
    // いいねは端末ローカルに溜まるだけで、公開の件数も投稿者への通知も
    // 動かなかった（個別ページでは動く）。新着写真はモーダルでしか
    // 見られないので、その写真へのいいねは必ず失われていた。
    const { isAuthenticated, loading: authLoading } = useAuth();
    const { liked, count: likeCount, toggle: toggleLike } = usePhotoLikes(p?.id ?? "", p?.likes ?? 0, isAuthenticated, authLoading);
    // キーボードハンドラ用。toggle は liked が変わるたびに新しい関数になるので、
    // 直接 deps に入れるとキー購読を張り直し続けることになる（フォーカストラップも巻き添え）。
    const likedRef = useRef(liked);
    useEffect(() => { likedRef.current = liked; }, [liked]);
    const toggleLikeRef = useRef(toggleLike);
    useEffect(() => { toggleLikeRef.current = toggleLike; }, [toggleLike]);
    const { showToast } = useToast();
    const promptLogin = useGuestPrompt(locale);
    // いいねの失敗を伝える（SW-b4）。ダブルタップ・キーボード（h）からも
    // 呼ぶので、参照を ref に持って購読の張り直しを避ける
    const notifyIfLikeFailed = useCallback((r: LikeResult) => {
        // **未ログインは失敗ではなく入口**（2026-11-09）。ハートは塗らず、ログインへのリンク付きで案内する。
        // ダブルタップ・h キー・ハートのボタンが全部この口を通る
        if (r.requiresAuth) { promptLogin("like"); return; }
        // **押し直しても直らない失敗はそう言う。** セッションが切れている／
        // 通信できない回に「もう一度お試しください」と言うのは案内にならない
        if (!r.ok) showToast(r.message ?? (locale === "en"
            ? "Couldn't save your like. Please try again."
            : "いいねを保存できませんでした。もう一度お試しください"), "error");
    }, [showToast, locale, promptLogin]);
    const notifyIfLikeFailedRef = useRef(notifyIfLikeFailed);
    useEffect(() => { notifyIfLikeFailedRef.current = notifyIfLikeFailed; }, [notifyIfLikeFailed]);

    // 保存（ブックマーク）。**いいねとは別の棚**で、投稿者には届かない。
    // 集まる先は `/saves`（`/favorites` はいいねした写真）
    // 🔴 **一覧から分かっているなら聞きに行かない。**
    // 渡していなかったので、**送るたびに1本ずつ** `/user/saves/<id>` が
    // 飛んでいた（実測: 3回送ると3本）。呼ぶ側（ホーム）は `useMySaves` で
    // 一覧を持っているのに使っていなかった——カードで直したのと同じ形
    // （`usePhotoSave` の `known` / `knownPending`）。
    const knownSaved = savedIds ? savedIds.has(p?.id ?? "") : undefined;
    const { saved, pending: savePending, toggle: toggleSave } = usePhotoSave(p?.id ?? "", isAuthenticated, authLoading, knownSaved, savesPending);
    const handleToggleSave = useCallback(() => {
        hapticTap();
        void toggleSave().then((r) => {
            if (r.ok) return;
            // **未ログインは「失敗」ではなく案内。** 「保存できませんでした。
            // もう一度お試しください」と言われても、押し直して直る話ではない
            // 2026-11-09: 「ログイン」のリンク付き（写真ページ・いいね・フォロー・コメントと同じ見せ方）
            if (r.requiresAuth) {
                promptLogin("save");
                return;
            }
            showToast(r.message ?? (locale === "en"
                ? "Couldn't save this photo. Please try again."
                : "保存できませんでした。もう一度お試しください"), "error");
        });
    }, [toggleSave, showToast, locale, promptLogin]);

    const { preload } = useImagePreloader();

    // ダブルタップいいね（Instagram風）。連続タップ350ms以内・40px以内で発火し、
    // ハートが弾ける。いいね済みでも解除はしない（演出のみ）。
    // 決まりは写真ページの全画面（`PhotoViewer`）と共有（`lib/utils/doubleTap.ts`）
    const lastTapRef = useRef<TapMark>(NO_TAP);
    const [heartBurstKey, setHeartBurstKey] = useState(0);
    const handleImageTap = (e: React.MouseEvent) => {
        const tap = { t: Date.now(), x: e.clientX, y: e.clientY };
        // **場所も見る。** スワイプで送ってからタップした場合も、
        // 指の位置が離れていれば別の操作として扱う（`isDoubleTap`）
        if (isDoubleTap(lastTapRef.current, tap)) {
            lastTapRef.current = NO_TAP;
            // いいね済みなら解除しない（ダブルタップは演出のみ）
            // 2026-10-30 判断: `likedRef` ではなく描いたときの `liked` を見る。`likedRef` は
            // 描いたあとの effect で追いつくので、サーバーの答え（いいね済み）が画面に出た直後に
            // 2回叩くと、古い「未いいね」を見て toggle（＝取り消し）を呼んでいた（負荷の高い試験で
            // DELETE が飛んだ）。写真ページ（`PhotoViewer`）と同じく、そのときの値で決める
            if (doubleTapAction({ isZoomed: false, alreadyLiked: liked }) === "like") {
                void toggleLike().then(notifyIfLikeFailed);
            }
            hapticTap();
            setHeartBurstKey(tap.t);
        } else {
            lastTapRef.current = tap;
        }
    };

    // **写真が変わったらタップの記録も捨てる。** 残していると、
    // 1タップ → 素早く次の写真へ → タップ、が「次の写真へのいいね」に
    // なりうる（同じフックのまま次の写真へ進む作りのため）
    useEffect(() => { lastTapRef.current = NO_TAP; }, [p?.id]);

    // 前後の画像をプリロード
    useEffect(() => {
        if (!p?.src) return;
        preload(p.src);
        if (photos.length < 2) return;
        const nextIdx = (currentIndex + 1) % photos.length;
        const prevIdx = (currentIndex - 1 + photos.length) % photos.length;
        if (photos[nextIdx]?.src) preload(photos[nextIdx].src);
        if (photos[prevIdx]?.src) preload(photos[prevIdx].src);
    }, [currentIndex, photos, p?.src, preload]);

    // フォーカストラップと初期フォーカス・復帰は useFocusTrap に寄せた。
    // ここに同じものを自前で持っていて、他の4つのモーダルと**二重**だった。
    // 移す前に今の挙動を写し取るテストを書いてある
    // （app/components/__tests__/GalleryModalFocus.test.tsx）——
    // 「前へ」ボタンを指名すること、閉じたら元へ戻すこと、Tab が外へ
    // 出ないこと。それが通ることを確かめてから置き換えた。
    //
    // **100ms 待つのはやめた。** 待っていた理由はコードにもコメントにも
    // 無く、レフはエフェクトの時点で既に張られている（フックに目印を仕込んで
    // フルスイートを通し、8か所すべてで容器がある状態でエフェクトが走ることを
    // 確かめた）。待つ間だけフォーカスが body に落ちている方が困る
    // （その隙の Tab が裏へ抜ける）。
    useFocusTrap(true, modalRef, undefined, firstFocusableRef);

    // キーボード操作 + body scroll lock
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            // **同意画面が上にある間は何もしない。** 見えない写真がめくられ、
            // `h` で見えない写真にいいねが付いていた
            if (isBehindPriorityOverlay()) return;
            if (e.key === "ArrowRight") { e.preventDefault(); onNext(); return; }
            if (e.key === "ArrowLeft")  { e.preventDefault(); onPrev(); return; }
            if (e.key === "Escape") {
                e.preventDefault();
                if (helpOpenRef.current) { setHelpOpen(false); return; }
                onClose();
                return;
            }
            if (e.key === "?") { e.preventDefault(); setHelpOpen((v) => !v); return; }
            if (e.key === "h" || e.key === "H") { e.preventDefault(); void toggleLikeRef.current().then(notifyIfLikeFailedRef.current); return; }
        };

        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose, onNext, onPrev]);

    // **ロックの寿命は「開いている間」で、コールバックの同一性とは無関係。**
    //
    // 上のエフェクトに同居させていたので、`onClose` の参照が変わるたびに
    // 全解除→取り直しが走っていた（`GalleryPageClient` の `handleClose` は
    // `openPhotoId` に依存するので、**写真を送るたびに変わる**）。
    // 解除は `position: fixed` を外して `window.scrollTo` を撃つところまで
    // やるので、送るたびにスクロール位置を控え直すことになる——高さが
    // 変わっていれば `scrollTo` はクランプされ、控えが少しずつずれて
    // 「閉じたら違う場所に戻る」に化ける。開いている間は触らない。
    useEffect(() => {
        lockBodyScroll();
        return () => unlockBodyScroll();
    }, []);

    // --- Now safe to do the null guard ---
    if (!p) return null;

    // 見える題は空なら出さない（一覧と同じ・旧い「無題」も落とす）。名前が要る所
    // （共有の文言・読み上げ名）は写真ページと同じ代わりの題（「<撮影地>の写真」/「写真」）
    const titleText = photoOwnTitle(p, (locale === "en" ? "en" : "ja"));
    const namedTitle = photoTitleFor(p, (locale === "en" ? "en" : "ja")).text;
    const altText = photoAltText(p, locale);
    const locationText = typeof p.location === "string" ? p.location : "";
    const mapText = locale === "ja" ? mapLabel.ja : mapLabel.en;
    const paragraphs = getLocalizedParagraphs(p.description, locale);
    const preferred = getPreferredMapLink(p);
    const mapHref = preferred?.href ?? (p.coords && !p.geoApprox ? makeGoogleSearch(p.coords.lat, p.coords.lng) : undefined);

    const currentUrl = typeof window !== "undefined"
        ? `${window.location.origin}${ROUTES.PHOTO(p.id)}`
        : `${siteConfig.url}${ROUTES.PHOTO(p.id)}`;
    const shareText = namedTitle;

    const handleShare = async () => {
        const result = await shareUrl(currentUrl, shareText, paragraphs.join(" "), "photo");
        // cancelled（利用者が閉じた）と shared は何も出さない
        if (result === "copied") {
            showToast(locale === "en" ? "Link copied to clipboard!" : "リンクをクリップボードにコピーしました", "success");
        } else if (result === "failed") {
            showToast(locale === "en" ? "Could not share" : "共有できませんでした", "error");
        }
    };

    const handleCopyLink = async () => {
        if (await copyToClipboard(currentUrl)) {
            track("share", { method: "copy", content_type: "photo" });
            showToast(locale === "en" ? "Link copied to clipboard!" : "リンクをクリップボードにコピーしました", "success");
        } else {
            log.error("Failed to copy link");
            showToast(locale === "en" ? "Failed to copy link" : "リンクのコピーに失敗しました", "error");
        }
    };

    const handleOverlayClick = () => {
        onClose();
    };

    const countText = locale === "en" ? `${currentIndex + 1} of ${photos.length}` : `${photos.length}枚中 ${currentIndex + 1}枚目`;

    return (
        <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-label={namedTitle}
            onClick={handleOverlayClick}
            // PC は黒い面の上に札。安全領域（横向きのノッチなど）の内側に収める。スマホでは外枠で空けない
            // ——空けた帯が押すと閉じる面になる。スマホは黒い内枠の側で空ける（上は `ModalTopBar`）
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 lg:pad-safe"
        >
            {/* **1024px 未満は画面いっぱいの黒、1024px 以上は札。どちらもこの枠が1本でスクロールする。**
                写真と文章を別々の箱で流すと、文章の下の端（共有の行）に指が届かない画面の高さが出る（TAP-7）。
                高さは `dvh` で測る（`vh` は iOS Safari のツールバーのぶんずれて、下が切れる） */}
            <div
                ref={frameRef}
                onTouchStartCapture={() => { touchStartTopRef.current = frameRef.current?.scrollTop ?? 0; }}
                onClick={(e) => e.stopPropagation()}
                className="relative w-full h-full overflow-y-auto overscroll-contain bg-black max-lg:pl-[env(safe-area-inset-left,0px)] max-lg:pr-[env(safe-area-inset-right,0px)] max-lg:pb-[calc(32px+env(safe-area-inset-bottom,0px))] lg:h-auto lg:max-h-[min(calc(100dvh-48px),100%)] lg:mx-12 lg:max-w-[1184px] lg:rounded-2xl lg:bg-surface lg:ring-1 lg:ring-inset lg:ring-line"
                data-testid="gallery-modal-frame"
            >
                <ModalTopBar onClose={onClose} count={countText} locale={locale} />
                {/* **前後に送ったら、どの写真になったかを読み上げる。** フォーカスは「前の写真」「次の写真」に残ったまま、
                    題と写真が黙って入れ替わるので（VoiceOver では何が起きたか分からない。#44） */}
                <p className="sr-only" aria-live="polite" aria-atomic="true">
                    {locale === "en" ? `Photo ${countText}: ${namedTitle}` : `${countText}: ${namedTitle}`}
                </p>
                <div className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[auto_1fr] lg:gap-x-10 lg:p-8">
                    <div className="lg:col-start-1 lg:row-start-1 lg:min-w-0">
                        {/* スマホの高さは写真の縦横比で決める（`phoneImageHeight`・上限 80dvh）。PC は札の中に、写真の下の行まで収まる高さ。
                            読み込めなかったときは、知らせとボタンが入る高さを必ず取る */}
                        <div
                            className="relative w-full bg-black h-[var(--gm-img-h)] has-[[data-image-error]]:min-h-[260px] lg:h-[max(260px,calc(100dvh-290px))] lg:rounded-xl lg:overflow-hidden"
                            style={{ ["--gm-img-h" as string]: phoneImageHeight(p.width, p.height) } as React.CSSProperties}
                            data-testid="gallery-modal-image-area"
                            // 格子の札から、ここへ広がって開く（閉じると札へ縮む・`runPhotoZoom`）
                            {...photoZoomTargetProps(p.id)}
                        >
                            <div className="relative w-full h-full" {...swipeHandlers} onClick={handleImageTap}>
                                <ModalImage key={p.id} src={p.src} srcAvif={p.srcAvif} alt={altText} focalPoint={p.focalPoint} hasPlace={!!locationText.trim()} locale={locale} />
                                {/* ダブルタップいいねのハート */}
                                {heartBurstKey > 0 && (
                                    <div
                                        key={heartBurstKey}
                                        className="absolute inset-0 flex items-center justify-center pointer-events-none z-30"
                                        aria-hidden="true"
                                    >
                                        <HeartIcon
                                            className="w-24 h-24 text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.5)] heart-burst"
                                            onAnimationEnd={() => setHeartBurstKey(0)}
                                        />
                                    </div>
                                )}
                            </div>
                        </div>
                        <ModalPhotoNav onPrev={onPrev} onNext={onNext} count={countText} locale={locale} firstFocusableRef={firstFocusableRef} />
                    </div>

                    <ModalCaption
                        photo={p}
                        locale={locale}
                        titleText={titleText}
                        paragraphs={paragraphs}
                        locationText={locationText}
                        mapHref={mapHref}
                        mapText={mapText}
                        categoryDisplayMap={categoryDisplayMap}
                        actions={
                            <ModalActions
                                isFav={liked}
                                likeCount={liked ? Math.max(likeCount, 1) : likeCount}
                                onToggleFavorite={() => { hapticTap(); void toggleLike().then(notifyIfLikeFailed); }}
                                isSaved={saved}
                                onToggleSave={handleToggleSave}
                                savePending={savePending}
                                onShare={handleShare}
                                onCopyLink={handleCopyLink}
                                url={currentUrl}
                                shareText={shareText}
                                locale={locale}
                            />
                        }
                    />
                </div>
            </div>

            {helpOpen && (
                <ModalKeyboardHelp locale={locale} onClose={() => setHelpOpen(false)} />
            )}
        </div>
    );
}
