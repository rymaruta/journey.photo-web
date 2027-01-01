"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Photo, Locale } from "@/lib/data/photos";
import { getLocalizedParagraphs, getPreferredMapLink, makeGoogleSearch } from "@/lib/data/photos";
import { photoOwnTitle, photoTitleFor } from "@/lib/utils/photoTitle";
import { useSwipe } from "../../../lib/hooks/useSwipe";
import { usePhotoLikes, type LikeResult } from "../../../lib/hooks/usePhotoLikes";
import { usePhotoSave } from "../../../lib/hooks/usePhotoSave";
import { useCountPhotoView } from "../../../lib/hooks/useCountPhotoView";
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
import { ChevronLeftIcon, ChevronRightIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { useIsWide } from "../../../lib/hooks/useIsWide";
import ModalImage from "./ModalImage";
import { photoZoomTargetProps } from "@/lib/utils/photoZoom";
import ModalActions from "./ModalActions";
import ModalCaption, { ModalAuthor, ModalMoreLink, ModalSong } from "./ModalCaption";
import ModalKeyboardHelp from "./ModalKeyboardHelp";
import { useFocusTrap, isBehindPriorityOverlay } from "../../../lib/hooks/useFocusTrap";
import { photoAltText } from "../../../lib/utils/photoAlt";
import { usePlaceTable } from "../../../lib/hooks/usePlaceTable";
import { NO_TAP, doubleTapAction, isDoubleTap, type TapMark } from "../../../lib/utils/doubleTap";

const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
/** 字のボタン（15・白・当たり 44）。閉じると前後 */
const TEXT_BTN = `inline-flex min-h-[44px] min-w-[44px] items-center gap-1 rounded-md text-base text-white hover:text-white/80 transition-colors px-2 lg:-mx-2 ${FOCUS}`;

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
    usePlaceTable();
    const p = photos[currentIndex];

    // --- All hooks must be called unconditionally before any early return ---

    const modalRef = useRef<HTMLDivElement | null>(null);
    const firstFocusableRef = useRef<HTMLButtonElement | null>(null);

    const [helpOpen, setHelpOpen] = useState(false);
    const helpOpenRef = useRef(false);
    useEffect(() => { helpOpenRef.current = helpOpen; }, [helpOpen]);


    // PC（1024px 以上）は写真と文章を左右に分ける。置く物の順番が変わるので、CSS の並べ替えではなく描き分ける
    // （Tab と読み上げの順を、見える順にそろえる）
    const wide = useIsWide();

    // **PC より狭い画面では枠ごと1本でスクロールする**（2026-11-15 owner「文章だけスクロールできて、写真だけ固定なので見づらい」）。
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
    useCountPhotoView(p);
    // キーボードハンドラ用。toggle は liked が変わるたびに新しい関数になるので、
    // 直接 deps に入れるとキー購読を張り直し続けることになる（フォーカストラップも巻き添え）。
    const likedRef = useRef(liked);
    useEffect(() => { likedRef.current = liked; }, [liked]);
    const toggleLikeRef = useRef(toggleLike);
    useEffect(() => { toggleLikeRef.current = toggleLike; }, [toggleLike]);
    const { showToast } = useToast();
    const promptLogin = useGuestPrompt(locale);
    /** 失敗の知らせ（写真の頁と同じ形）。理由が分かればその文、無ければ「何が」＋「もう一度お試しください。」の2段 */
    const failToast = useCallback((reason: string | undefined, title: string) => {
        if (reason) showToast(reason, "error");
        else showToast(title, "error", undefined, undefined, undefined, locale === "en" ? "Please try again." : "もう一度お試しください。");
    }, [showToast, locale]);
    // いいねの失敗を伝える（SW-b4）。ダブルタップ・キーボード（h）からも
    // 呼ぶので、参照を ref に持って購読の張り直しを避ける
    const notifyIfLikeFailed = useCallback((r: LikeResult) => {
        // **未ログインは失敗ではなく入口**（2026-11-09）。ハートは塗らず、ログインへのリンク付きで案内する。
        // ダブルタップ・h キー・ハートのボタンが全部この口を通る
        if (r.requiresAuth) { promptLogin("like"); return; }
        // **押し直しても直らない失敗はそう言う。** セッションが切れている／
        // 通信できない回に「もう一度お試しください」と言うのは案内にならない
        if (!r.ok) failToast(r.message, locale === "en" ? "Couldn't save your like" : "いいねを保存できませんでした");
    }, [failToast, locale, promptLogin]);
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
            failToast(r.message, locale === "en" ? "Couldn't save this photo" : "保存できませんでした");
        });
    }, [toggleSave, failToast, locale, promptLogin]);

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
            showToast(locale === "en" ? "Link copied" : "リンクをコピーしました", "success");
        } else if (result === "failed") {
            failToast(undefined, locale === "en" ? "Couldn't share" : "共有できませんでした");
        }
    };

    const handleCopyLink = async () => {
        if (await copyToClipboard(currentUrl)) {
            track("share", { method: "copy", content_type: "photo" });
            showToast(locale === "en" ? "Link copied" : "リンクをコピーしました", "success");
        } else {
            log.error("Failed to copy link");
            failToast(undefined, locale === "en" ? "Couldn't copy the link" : "リンクをコピーできませんでした");
        }
    };

    const en = locale === "en";
    const n = currentIndex + 1;

    /** 写真の箱。`PC` は 4:3 の決まった大きさ（低い画面では高さだけ縮む）、スマホは写真の縦横比 */
    const picture = (
        <div
            className={`relative w-full overflow-hidden bg-black ${wide
                ? "min-h-0 flex-1 max-h-[510px] rounded-xl"
                : "h-[var(--gm-img-h)] has-[[data-image-error]]:min-h-[260px]"}`}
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
    );

    const count = photos.length > 1 && <span aria-hidden="true" className="text-xs text-text-3 tabular-nums">{en ? `${n} of ${photos.length}` : `${photos.length}枚中 ${n}枚目`}</span>;

    /** 前後。写真の上に重ねず、写真のすぐ下の1行に置く。1枚だけなら送る先が無いので出さない（枚数も・拡大の画面と同じ） */
    const pager = photos.length > 1 && (
        <nav aria-label={en ? "Previous and next photos" : "前後の写真"} className="flex min-h-[48px] items-center justify-between gap-3 px-2 lg:mt-1.5 lg:min-h-[44px] lg:px-0">
            <button ref={firstFocusableRef} type="button" onClick={onPrev} className={TEXT_BTN} style={{ touchAction: "manipulation" }}>
                <ChevronLeftIcon aria-hidden="true" className="h-4 w-4" />
                {en ? "Previous photo" : "前の写真"}
            </button>
            {wide && count}
            <button type="button" onClick={onNext} className={TEXT_BTN} style={{ touchAction: "manipulation" }}>
                {en ? "Next photo" : "次の写真"}
                <ChevronRightIcon aria-hidden="true" className="h-4 w-4" />
            </button>
        </nav>
    );

    const caption = (
        <ModalCaption
            photo={p}
            locale={locale}
            titleText={titleText}
            paragraphs={paragraphs}
            locationText={locationText}
            mapHref={mapHref}
            mapProvider={preferred?.provider}
            mapText={mapText}
            categoryDisplayMap={categoryDisplayMap}
            wide={wide}
            actions={
                <ModalActions
                    locale={locale}
                    liked={liked}
                    likeCount={likeCount}
                    onToggleLike={() => { hapticTap(); void toggleLike().then(notifyIfLikeFailed); }}
                    saved={saved}
                    savePending={savePending}
                    onToggleSave={handleToggleSave}
                    onShare={handleShare}
                    onCopyLink={handleCopyLink}
                    currentUrl={currentUrl}
                    shareText={shareText}
                />
            }
        />
    );

    return (
        <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-label={namedTitle}
            onClick={onClose}
            // PC は札の外の黒い所を押すと閉じる。それより狭い画面は枠が全面を覆う（安全領域は枠の側で空ける）
            className="fixed inset-0 z-50 flex items-center justify-center bg-black lg:px-12 lg:py-6"
        >
            {/* **枠は1つ。** 狭い画面ではこの枠が1本でスクロールし（2026-11-15 owner「文章だけスクロールできて、
                写真だけ固定なので見づらい」）、PC では枠は動かず、右の列の中だけを送る */}
            <div
                ref={frameRef}
                onTouchStartCapture={() => { touchStartTopRef.current = frameRef.current?.scrollTop ?? 0; }}
                onClick={(e) => e.stopPropagation()}
                className="relative h-full w-full max-w-[1184px] text-white max-lg:overflow-y-auto max-lg:overscroll-contain max-lg:bg-black max-lg:pl-[env(safe-area-inset-left,0px)] max-lg:pr-[env(safe-area-inset-right,0px)] lg:grid lg:max-h-[752px] lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[minmax(0,1fr)] lg:gap-10 lg:overflow-hidden lg:rounded-2xl lg:bg-surface lg:p-8 lg:ring-1 lg:ring-inset lg:ring-line"
                data-testid="gallery-modal-frame"
            >
                {/* **前後に送ったら、どの写真になったかを読み上げる。** フォーカスは前後のボタンに残ったまま、
                    題と写真が黙って入れ替わる。写真の頁も同じ形の読み上げを持っている */}
                <p className="sr-only" aria-live="polite" aria-atomic="true">
                    {en ? `Photo ${n} of ${photos.length}: ${namedTitle}` : `${photos.length}枚中 ${n}枚目: ${namedTitle}`}
                </p>

                {wide ? (
                    <>
                        <div className="flex h-full min-h-0 min-w-0 flex-col">
                            {picture}
                            {pager}
                            <div className="mt-3 flex-shrink-0 empty:hidden"><ModalMoreLink photo={p} locale={locale} /></div>
                            <div className="mt-2 flex flex-shrink-0 items-center justify-end gap-6">
                                <ModalSong photo={p} locale={locale} />
                                <p className="m-0 flex-shrink-0 text-xs text-text-3">
                                    {en ? <>Press ? on the keyboard<br />to see the controls.</> : <>キーボードの ? を押すと、<br />操作の手引きが出ます。</>}
                                </p>
                            </div>
                        </div>
                        <div className="flex h-full min-h-0 min-w-0 flex-col">
                            <div className="flex flex-shrink-0 items-center gap-3">
                                <ModalAuthor photo={p} />
                                <button type="button" onClick={onClose} aria-label={en ? "Close" : "閉じる"}
                                        className={`ml-auto inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full ring-1 ring-inset ring-line-strong text-white hover:bg-white/10 transition-colors ${FOCUS}`}>
                                    <XMarkIcon aria-hidden="true" className="h-5 w-5" />
                                </button>
                            </div>
                            {/* 説明や撮影情報が長いときは、ここだけを送る。写真を替えたら上から。左右の余白はフォーカスの輪が切れないぶん */}
                            <div key={p.id} className="-mx-1 mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pt-1 pb-1" data-testid="gallery-modal-scroll">
                                {caption}
                            </div>
                        </div>
                    </>
                ) : (
                    <>
                        {/* 閉じると枚数の帯は上に留まる。どこを読んでいても閉じられる。時計の帯のぶんも、この帯の地で塗る */}
                        <div className="sticky top-0 z-20 bg-black pt-[env(safe-area-inset-top,0px)]">
                            <div className="flex h-14 items-center justify-between pl-2 pr-4">
                                <button type="button" onClick={onClose} className={TEXT_BTN} style={{ touchAction: "manipulation" }}>
                                    <XMarkIcon aria-hidden="true" className="h-4 w-4" />
                                    {en ? "Close" : "閉じる"}
                                </button>
                                {count}
                            </div>
                        </div>
                        {picture}
                        {pager}
                        <div className="mx-auto max-w-2xl px-4 pt-3 pb-[calc(32px+env(safe-area-inset-bottom,0px))]">{caption}</div>
                    </>
                )}
            </div>

            {helpOpen && (
                <ModalKeyboardHelp locale={locale} onClose={() => setHelpOpen(false)} />
            )}
        </div>
    );
}
