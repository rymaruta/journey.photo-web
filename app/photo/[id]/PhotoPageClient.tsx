"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { HeartIcon, BookmarkIcon as BookmarkSolidIcon } from "@heroicons/react/24/solid";
import {
    ArrowUpOnSquareIcon, BookmarkIcon, ChatBubbleOvalLeftIcon, ChevronLeftIcon, ChevronRightIcon, FlagIcon,
    HeartIcon as HeartIconOutline, LinkIcon, MapPinIcon, PaperAirplaneIcon, PencilSquareIcon, PhotoIcon, Squares2X2Icon,
} from "@heroicons/react/24/outline";
import { usePhotoSave } from "../../../lib/hooks/usePhotoSave";
import { useSwipe } from "../../../lib/hooks/useSwipe";
import { useOffline } from "../../../lib/hooks/useOffline";
import { WIDE_QUERY } from "../../../lib/hooks/useIsWide";
import { FollowAction } from "../../components/FollowButton";
import StoryAuthorAvatar from "../../components/stories/StoryAuthorAvatar";
import VerifiedBadge from "../../components/VerifiedBadge";
import EarlyMemberMark from "../../components/EarlyMemberMark";
import { ProMark, NameBadge } from "../../components/ProfileNameMarks";
import type { BadgeMap, BadgeKey } from "../../../lib/data/badges";
import { sanitizeProfile } from "../../../lib/utils/profileShape";
import MoreMenu, { type MoreMenuItem } from "../../components/MoreMenu";
import { PhotoZoomTarget } from "../../components/PhotoZoom";
import type { Photo } from "@/lib/data/photos";
import { getLocalizedParagraphs, getPreferredMapLink, makeGoogleSearch } from "@/lib/data/photos";
import { usePhotoLikes } from "../../../lib/hooks/usePhotoLikes";
import { hapticTap } from "../../../lib/utils/haptics";
import { photoAltText } from "../../../lib/utils/photoAlt";
import { photoOwnTitle, fallbackPhotoTitle, photoLinkTitle, photoTitleFor } from "../../../lib/utils/photoTitle";
import { dropCachedPhoto } from "../../../lib/utils/photoCache";
import { useAuth } from "../../auth/context";
import ReportDialog from "../../components/ReportDialog";
import { useToast } from "../../../lib/hooks/useToast";
import { useGuestPrompt } from "../../../lib/hooks/useGuestPrompt";
import { track } from "../../../lib/utils/analytics";
import { cameFromSite } from "../../../lib/utils/siteHistory";
import { shareUrl, copyToClipboard, shareToTwitter, shareToLine } from "../../../lib/utils/share";
import { renderShareCard, type ShareCardRatio } from "../../../lib/utils/signatureShareCard";
import { fetchImageBytes } from "../../../lib/utils/imageBytes";
import { siteConfig, generatePhotoStructuredData, generateBreadcrumbStructuredData, publicImageUrl } from "../../../lib/utils/seo";
import { slugify, collectionPath, categoryLabel } from "../../../lib/utils/collections";
import RelatedPhotos from "../../components/RelatedPhotos";
import CommentSection from "../../components/CommentSection";
import { relatedSections, adjacentPhotos, nearbyPhotos } from "../../../lib/utils/related";
import Thumb from "../../components/Thumb";
import { ROUTES } from "../../../lib/routes";
import { formatMapHash, PHOTO_LINK_ZOOM } from "../../../lib/utils/mapView";
import { formatCameraName, dedupeCameraName } from "../../../lib/utils/cameraName";
import { useLocale } from "../../i18n/context";
import { log } from "../../../lib/utils/log";
import { isImageReady } from "../../../lib/utils/imageReady";
import { ExifCard } from "../../components/ExifSpecs";
import { usablePhotoRows } from "../../../lib/utils/apiRows";
import { userPublicFetch } from "../../../lib/utils/api";
import SpotAutoNotice from "./SpotAutoNotice";
import PhotoSongSection from "./PhotoSongSection";
import PhotoTripSection from "./PhotoTripSection";
import { SpotLineRows, type SpotRow } from "../../components/SpotRows";
import InspiredByLine from "../../components/InspiredByLine";
import { inspiredSourceFor, type InspiredLink } from "@/lib/utils/inspired";
import type { SpotLink } from "@/lib/data/spotLink";
import { CHIP_OFF, CHIP_SIZE, CHIP_HIT, CHIP_ROW } from "@/app/components/chipStyles";
import { placeNameAndRegion } from "@/lib/utils/metaPlace";
import { photoLightZone, directionsTarget, offersInspiredShoot } from "@/lib/utils/photoTrip";
import { PHOTO_COLUMNS, guessPhotoColumns, pickPhotoColumns, type PhotoColumns } from "@/lib/utils/photoPageColumns";
import { EmptyState, LoadingState, ErrorState, RetryButton } from "@/app/components/StateViews";
import OfflineBand from "@/app/components/OfflineBand";
import { CARD } from "@/app/components/rowStyles";
import { BTN_FILL, INLINE_BTN, INLINE_BTN_STYLE, INLINE_LINE } from "@/app/components/buttonStyles";
import SignUpBenefits from "@/app/components/SignUpBenefits";

// **全画面は押したときに読む**（写真ページの最初の JS に載せない。検索の着地点で、
// 押さずに去る人が大半）。静的書き出しでは描かないので ssr: false
const PhotoViewer = dynamic(() => import("./PhotoViewer"), { ssr: false });
/** 変わらない値の `useSyncExternalStore` の購読（何も購読しない） */
const subscribeNever = () => () => {};

/** カテゴリ・タグのチップ（共通の寸法 `CHIP_SIZE`・当たり 44） */
const CHIP_CLASS = `${CHIP_HIT} inline-flex items-center gap-1.5 rounded-full no-underline ${CHIP_OFF} transition-colors`;

/** 写真を押した／引いたの境目（px）。これより動いたら「送った」で、全画面は開かない */
const HERO_TAP_SLOP = 10;

/** 頁の幅。スマホは写真が端まで、PC は 1184（中身 1120） */
const PAGE = "relative min-h-screen text-white bg-bg max-w-2xl lg:max-w-[1184px] mx-auto w-full lg:px-8 pb-8";
const FOCUS = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
/** 操作の段の線の小さいボタン（コメント、保存する、共有する） */
const SUB_ACTION = `${INLINE_BTN} ${INLINE_LINE} flex-auto gap-1.5`;
/** 左右の余白は 10 まで詰める（幅 360 で3つの印が押しつぶされて消えた）。広い画面では `flex-auto` が伸ばすので見た目は同じ */
const SUB_ACTION_STYLE = { ...INLINE_BTN_STYLE, paddingLeft: "10px", paddingRight: "10px" } as const;
/** 操作の印。360 より狭い画面では字だけにする（字は減らさない） */
const SUB_ICON = "h-4 w-4 flex-shrink-0 max-[359px]:hidden";
/** 写真を送る線の丸（44） */
const STEP_BTN = `inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full ring-1 ring-inset ring-line-strong text-white hover:bg-white/10 transition-colors ${FOCUS}`;

/**
 * 写真の上の行（板 Photo_detail の2・2026-12-26）: 左に「戻る」、右に「その他」。写真の上には何も重ねない。
 * 読み込み中と失敗の画面にも同じ行を出す（`children` の「その他」は、共有する物がある画面だけ）
 */
function BackRow({ locale, children }: { locale: string; children?: React.ReactNode }) {
    // 戻るが来た頁へ戻るか（サイトの中から開いた・`cameFromSite`）で字を変える。
    // 水和の回はサーバーの値（false）で描き、すぐ端末の値に描き直す（`useSyncExternalStore` の決まり）
    const backToPrevious = useSyncExternalStore(subscribeNever, cameFromSite, () => false);
    return (
        <div className="flex h-12 items-center justify-between pl-3 pr-1 lg:h-16 lg:px-0" data-testid="photo-top-bar">
            {/* サイトの中から開いたときは来た頁の同じ位置へ戻る。検索や SNS から直接開いたときだけトップへ
                （`history.back()` だとサイトの外へ出る） */}
            <Link
                href="/"
                prefetch={false}
                onClick={(e) => {
                    if (!cameFromSite()) return;
                    e.preventDefault();
                    window.history.back();
                }}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-md pr-2 lg:-ml-[5px] text-base text-white no-underline hover:text-white/80 ${FOCUS}`}
                style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
            >
                <ChevronLeftIcon aria-hidden="true" className="-ml-1 h-5 w-5 flex-shrink-0 lg:ml-0" />
                {backToPrevious ? (locale === "en" ? "Back" : "戻る") : (locale === "en" ? "Back to Home" : "ホームに戻る")}
            </Link>
            {children}
        </div>
    );
}

// EXIF情報の型定義
type ExtractedExif = {
    Make?: string;
    Model?: string;
    LensModel?: string;
    FNumber?: number;
    ExposureTime?: number;
    ISO?: number;
    FocalLength?: number;
    WhiteBalance?: number;
    DateTimeOriginal?: string;
    ImageWidth?: number;
    ImageHeight?: number;
    Orientation?: number;
};

const EXIF_PICK = [
    "Make", "Model", "LensModel", "FNumber", "ExposureTime", "ISO",
    "FocalLength", "WhiteBalance", "DateTimeOriginal", "ImageWidth", "ImageHeight", "Orientation",
];

/** データ側 exif に表示可能な情報が既にあるか（あればクライアント再抽出は不要） */
function hasStoredExif(exif?: Photo["exif"]): boolean {
    return !!exif && Object.values(exif).some((v) => v !== undefined && v !== null && v !== "");
}


/**
 * この描画が「ハイドレーション」（静的HTMLに React を付けている）かどうか。
 * サーバー側の値（false）はハイドレーションの最初の描画でだけ使われ、
 * クライアント遷移で新しく作られた部品は最初から true。
 * **ハイドレーション由来の `<img>` は隠さない**——Chromium は JPEG/WebP を
 * 届いた行まで逐次描くので、途中まで見えている写真を React が付いた瞬間に
 * `opacity-0` にすると「見えた → 消える → 出る」になる。ブラウザに任せ、
 * 届いたら（onLoad）ぼかしを外すだけ。フェードで出すのは、クライアント遷移で
 * 新しく作った `<img>`（作った瞬間に隠すので何も描かれていない）だけ
 */
const subscribeNoop = () => () => {};
function useHydratedFromHtml(): boolean {
    const clientRender = useSyncExternalStore(subscribeNoop, () => true, () => false);
    // 最初の描画の値だけを覚える（あとで true に変わっても、この部品が
    // 静的HTML由来であることは変わらない）。初期化関数は最初の描画でしか走らない
    const [fromHtml] = useState(() => !clientRender);
    return fromHtml;
}

// 画像コンポーネント（エラーハンドリング付き、EXIF読み取り機能付き）
function PhotoImage({
    src,
    alt,
    focalPoint,
    blurDataURL,
    srcAvif,
    width,
    height,
    extractExif = false,
    onExifLoaded,
    onImageError,
}: {
    src: string;
    alt: string;
    focalPoint?: { x: number; y: number };
    blurDataURL?: string;
    srcAvif?: string;
    // 実寸（`generate-thumbnails.js` が書く）。**無ければ何も名乗らない**
    width?: number;
    height?: number;
    // データ側 exif が無い写真だけ true。画像から EXIF をクライアント抽出する
    extractExif?: boolean;
    onExifLoaded?: (exif: ExtractedExif | null) => void;
    /** 読み込めなかった（呼ぶ側が、写真の場所をやり直す札に替える） */
    onImageError?: () => void;
}) {
    // 失敗の知らせは ref 越しに呼ぶ（下の `attach` を描くたびに作り直さない）
    const onImageErrorRef = useRef(onImageError);
    useEffect(() => { onImageErrorRef.current = onImageError; }, [onImageError]);
    // **ハイドレーションまでは隠さない**（`Thumb` と同じ理由。この画面は検索の
    // 着地点なので、JS を待ってから写真を出すのは LCP をそのぶん遅らせる）。
    // "unknown" = React がまだ付いていない（静的HTMLのまま）。ref で決める。
    // 静的HTML由来の `<img>` は届いていなくても隠さない（途中まで描かれて
    // いるかもしれない。`useHydratedFromHtml` を参照）
    const [phase, setPhase] = useState<"unknown" | "pending" | "loaded">("unknown");
    const imageLoading = phase !== "loaded";
    const fromHtml = useHydratedFromHtml();
    // ref は `useCallback` で固定（`Thumb` と同じ理由）
    const attach = useCallback((img: HTMLImageElement | null) => {
        if (!img) return;
        // React より先に失敗が終わっていた画像（`Thumb` と同じ）
        if (img.complete && img.naturalWidth === 0) {
            // 控えも捨てる（`Thumb` と同じ。この画面は検索の着地点で、
            // 本体は静的HTML由来＝失敗は React より先に終わっている）
            setPhase("loaded");
            onImageErrorRef.current?.();
            void dropCachedPhoto(img.currentSrc || img.src);
            return;
        }
        if (isImageReady(img)) setPhase("loaded");
        else if (!fromHtml) setPhase("pending");
    }, [fromHtml]);

    // データ側 exif が欠けている写真のみ、画像読み込み後に EXIF をクライアント抽出する。
    // exifr は重いので初期バンドルに含めず、必要時だけ動的 import する。
    //
    // 🔴 **取りに行く先も `publicImageUrl` を通す。**
    // 下の `<picture>` は通しているのに、ここだけ生の `src` を使っていた。
    // 保存されている値は CloudFront の既定ドメイン（api-user の
    // `canonicalUploadUrl` が `CLOUDFRONT_URL` を土台にする）なので、
    // **同じ1枚に対して2つのホストへ要求が飛ぶ**——
    //
    //   - `<img>`      → サイトのドメイン（同一オリジン）
    //   - EXIF の抽出  → CloudFront の既定ドメイン（別オリジン）
    //
    // 別オリジンなので **CORS が要る**。返ってこなければ `exifr.parse` も
    // 控えの `fetch` も投げ、**撮影情報の欄が黙って出ない**（例外は握るので
    // 画面には何も出ない＝気づけない）。同一オリジンにすれば CORS は要らず、
    // Service Worker の写真の控え（`journey-photo-img-v1`）にも当たる。
    // `CLAUDE.md` の「実際に飛ぶ要求は同一オリジンだけ」とも、ここだけ食い違っていた。
    //
    // 実データ（`app/data/photos.json` の30枚）では **3枚が
    // 「exif 無し ＋ 既定ドメイン」**＝この経路に入る。
    useEffect(() => {
        if (!extractExif) return;              // 既に photo.exif がある場合は再ダウンロード/解析しない
        if (imageLoading) return;

        let cancelled = false;
        const loadExif = async () => {
            try {
                const { default: exifr } = await import("exifr"); // 遅延ロード
                const opts = { pick: EXIF_PICK, translateKeys: false } as const;
                let exif: ExtractedExif | null = null;
                // **`<img>` が実際に取った1枚と同じ URL**（同一オリジンに揃う）
                const from = publicImageUrl(src);

                if (from.startsWith("http://") || from.startsWith("https://")) {
                    // まず URL を直接試し（CORS が正しければ動作）、ダメなら fetch → blob で再試行
                    try {
                        exif = await exifr.parse(from, opts);
                    } catch {
                        try {
                            const response = await fetch(from, { mode: "cors", credentials: "omit" });
                            if (response.ok) exif = await exifr.parse(await response.blob(), opts);
                        } catch (fetchError) {
                            log.warn("Failed to fetch image for EXIF:", fetchError);
                        }
                    }
                } else {
                    // ローカルパス（/images/ 等）は URL を直接使用
                    exif = await exifr.parse(from, opts);
                }

                if (!cancelled) onExifLoaded?.(exif || null);
            } catch (error) {
                // 失敗時は null（photo.exif をフォールバックとして使用）
                log.warn("Failed to read EXIF data from image:", error);
                if (!cancelled) onExifLoaded?.(null);
            }
        };

        loadExif();
        return () => { cancelled = true; };
    }, [extractExif, imageLoading, src, onExifLoaded]);

    // **枠の高さの予約は、実寸が分からないときだけ。** 実寸があれば `<img>` の
    // 幅・高さ属性で比率ぶんの高さが先に確保される（CLS 0）。そこへ
    // `min-height: 400px` を重ねると、幅の狭い画面では写真より箱が高くなり
    // 上下が黒帯になる（Chromium 実測・390px: 3:2 の写真が 362x241、箱 400px
    // → 上下 79px ずつ黒。768px では 0）。検索から着地する画面の一番上がこれだった
    const reserve = width && height ? undefined : "400px";
    // 縦長の写真は切り抜かず、高さを画面の中に収める（スマホは6割まで、PC は最初の画面まで）。
    // 実寸が分かるときは箱の幅を写真の形に合わせる——箱が写真ちょうどになり、角丸が写真に付く
    const fit = width && height ? { width: `min(100%, calc(var(--photo-max-h) * ${Math.round((width / height) * 1e4) / 1e4}))` } : { minHeight: reserve };
    return (
        <div className="relative w-full bg-black overflow-hidden mx-auto lg:rounded-xl [--photo-max-h:60svh] lg:[--photo-max-h:max(320px,calc(100svh-176px))]" style={fit}>
            {/* blur-up: ぼかしプレビューを背景に即表示。本画像がロードされるとフェードで重なる */}
            {blurDataURL && imageLoading && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={blurDataURL}
                    alt=""
                    aria-hidden={true}
                    className="absolute inset-0 w-full h-full object-cover"
                    style={{ filter: "blur(24px)", transform: "scale(1.1)" }}
                />
            )}
            {/* 回転は「まだ」と分かってから。分からないうちに黒で覆うと、
                届いている写真まで隠す */}
            {phase === "pending" && !blurDataURL && (
                // 2026-10-30 束 0b C17: 回る輪ではなく iOS の骨組みの灰（surface-4 #1C1C1E）。光は流さない
                <div aria-hidden="true" className="absolute inset-0 bg-surface-4 z-10" data-testid="photo-skeleton" />
            )}
            <div className="relative w-full" style={{ minHeight: reserve, display: "flex", alignItems: "center", justifyContent: "center" }}>
                {/* AVIF があれば優先（詳細=LCP を軽く）、無ければ従来 src(WebP) にフォールバック。
                    **出すURLはここで揃える**（`publicImageUrl`）——保存されている値は
                    CloudFront の既定ドメインで書かれる（api-user の `canonicalUploadUrl` が
                    `CLOUDFRONT_URL` を土台にする）ので、そのまま描くとサイトのドメインと
                    2つのホストに割れる。**呼ぶ側ではなく部品の中で揃える**——ここは
                    検索の着地点の LCP で、AVIF を出す端末が実際に取りに行くのは
                    `<source>` の方。呼ぶ側で `src` だけ包んでいた間、AVIF は生のままだった。
                    ⚠️ **手元のビルドでは確かめられない**——コミットしてある
                    `app/data/photos.json` は古い断面で、30枚すべて派生
                    （`srcAvif`・`thumbSrc` …）を持たないので `<source>` が1つも出ない。
                    本番に派生が揃っていることは 2026-09-05 の `diagnose-image-perf`
                    の実測（公開32枚すべてにサムネ・AVIF3種）による */}
                <picture className="w-full flex items-center justify-center">
                    {srcAvif && <source type="image/avif" srcSet={publicImageUrl(srcAvif)} />}
                    <img
                        src={publicImageUrl(src)}
                        alt={alt}
                        // **実寸が分かるときだけ名乗る。** 以前は全写真が
                        // `1200x800`（3:2）を名乗っていたので、縦位置の写真は
                        // 読み込み後に高さが伸びて下の情報がガタつく。
                        //
                        // Chromium 実測（390x844・画像を500ms遅延・この関数の
                        // 入れ子を素の CSS で再現して layout-shift を読む）:
                        //
                        //                    旧1200x800  属性なし  実寸
                        //   縦 1000x1500        0.188     0.073   0.000
                        //   横 3000x2000        0.000     0.000   0.000
                        //   正方 1000x1000      0.036     0.000   0.000
                        //   超縦長 1000x2500    0.315     0.108   0.000
                        //
                        // **数値は測り方（画面幅・遅延・入れ物の再現度）で動く**
                        // ——外側の `min-height:400px` を落とすと符号ごと変わる。
                        // 動かないのは並び順の方で、どの形でも
                        // 「属性なし ≤ 旧」「実寸は 0」。
                        //
                        // 同じ「1200x800 の嘘」は OGP 側では既に直してある
                        // （`usersMetadata.test.ts`「実寸を知らないのに
                        // 1200x800 を名乗っている」）のに、`<img>` に残っていた。
                        // **本番の写真は全部 実寸を持っている**（2026-09-05 に
                        // `maintenance` の `image-perf` で実測: 公開32枚すべてに
                        // 幅・高さ・サムネ・AVIF・ぼかし・下地色が揃っている）。
                        // ＝この画面の CLS は実測で 0 になる枝に入る。
                        // 一度「実寸を持つ写真はまだ少ない（`photos.json` 30枚で
                        // 0件）」と書いたが、**あれはコミット済みの古い断面**で、
                        // 本番の DynamoDB とは別物だった。それでも門を残すのは、
                        // `generate-thumbnails.js` が失敗した写真・入れ直した写真は
                        // 一時的に持たないため（`deploy.yml` は `continue-on-error`）。
                        // **無いときは属性ごと出さない**
                        {...(width && height ? { width, height } : {})}
                        draggable={false}
                        onContextMenu={(e) => e.preventDefault()}
                        fetchPriority="high"
                        decoding="async"
                        className={`w-full h-auto object-contain max-h-[var(--photo-max-h)] select-none transition-opacity duration-500 ${phase === "pending" ? "opacity-0" : "opacity-100"}`}
                        style={{
                            WebkitTouchCallout: "none",
                            ...(focalPoint ? { objectPosition: `${focalPoint.x * 100}% ${focalPoint.y * 100}%` } : {}),
                        }}
                        onError={(e) => {
                            setPhase("loaded");
                            onImageErrorRef.current?.();
                            void dropCachedPhoto(e.currentTarget.currentSrc || e.currentTarget.src);
                        }}
                        onLoad={() => setPhase("loaded")}
                        // React が付いた時点で「もう届いている／まだ」を決める
                        // （キャッシュ済みで load を取り逃す件も含む。imageReady.ts 参照）
                        ref={attach}
                    />
                </picture>
            </div>
        </div>
    );
}

/** 写真が読めなかったとき、写真の場所に出す（題や説明はそのまま読める・板 Photo_detail_sp_error の3） */
function PhotoImageError({ onRetry, locale }: { onRetry: () => void; locale: "ja" | "en" }) {
    return (
        <div className="flex aspect-[4/3] w-full flex-col items-center justify-center bg-surface lg:rounded-xl" data-testid="photo-image-error">
            <PhotoIcon aria-hidden="true" className="h-10 w-10 text-text-3" strokeWidth={1.2} />
            <p role="status" className="m-0 mt-3 text-sm text-text-2">{locale === "en" ? "Couldn't load the photo" : "写真を読み込めませんでした"}</p>
            <RetryButton onRetry={onRetry} locale={locale} className="mt-4" testId="photo-image-retry" />
        </div>
    );
}

/** 前後の写真の札。PC は幅があるので行き先の写真の小さい版（56）も添える。スマホは字だけ */
function AdjacentCard({ photo, side, locale }: { photo: Photo; side: "prev" | "next"; locale: "ja" | "en" }) {
    const prev = side === "prev";
    const Chevron = prev ? ChevronLeftIcon : ChevronRightIcon;
    const thumb = (
        <span className="relative hidden h-14 w-14 flex-shrink-0 overflow-hidden rounded-lg bg-surface-2 lg:block">
            <Thumb photo={photo} alt="" sizes="56px" cellAspect={1} />
        </span>
    );
    return (
        <Link href={ROUTES.PHOTO(photo.id)} prefetch={false} data-photo-id={photo.id}
              className={`flex min-h-[64px] min-w-0 items-center gap-2 p-3 text-white no-underline transition-colors hover:bg-white/5 lg:gap-3 lg:px-4 ${prev ? "" : "flex-row-reverse text-right"} ${CARD} focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent`}
              style={{ touchAction: "manipulation" }}>
            <Chevron aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-text-3" />
            {thumb}
            <span className="min-w-0 flex-1">
                <span className="block truncate text-xs text-text-3">{prev ? (locale === "en" ? "Newer" : "新しい写真") : (locale === "en" ? "Older" : "古い写真")}</span>
                <span className="font-serif text-lg font-bold line-clamp-2 break-words">{photoLinkTitle(photo, locale)}</span>
            </span>
        </Link>
    );
}

type RelatedSets = { author: Photo[]; location: Photo[]; prev: Photo | null; next: Photo | null; nearby: Photo[] };

type PhotoPageClientProps = {
    photoId: string;
    initialPhoto?: Photo;
    // ビルド時にサーバで計算した回遊リンク。クライアント取得完了までのSSR/初期表示に使う
    initialRelated?: RelatedSets;
    /**
     * この写真が指す公式スポット（**サーバー側で解いたもの**）。
     *
     * 🔴 **画面から台帳を読まない。** `content/spots.json` を
     * `"use client"` のファイルが import すると、全文が写真ページ30枚の
     * チャンクに載る（実測）。解くのは `lib/data/spotLink.ts`。
     */
    spotLink?: SpotLink | null;
    /**
     * 近くの撮影スポット（`nearbySpotsForPhoto`・サーバーで解いた名前・地域・slug だけ。距離は持たない）。
     * 2026-10-22: 写真ページから撮影地ガイドへの道
     */
    nearbySpots?: SpotRow[];
    /**
     * 「この写真を見て撮影」の元の写真（**ビルド時に公開の一覧から解いたもの**）。
     * クライアントの取得が済むまではこれを出し、済んだら取得した一覧で解き直す
     * （そのあいだに非公開・削除になった元の写真は消える）。
     */
    initialInspired?: InspiredLink | null;
    /**
     * 写真が指すスポットの時刻帯（**サーバー側で解いたもの**・`spotTimeZoneForPhoto`）。
     * 「次のゴールデンアワー」をその土地の時計で言う。無ければ出さない（写真の座標から推測しない・`photoLightZone`）
     */
    spotTimeZone?: string | null;
    /**
     * 撮影地の名前と位置から**自動で結んだ**撮影スポット（`spotId` が無い写真だけ・サーバーで解いた名前だけ）。
     * `off` は本人が外してある（`spotAuto: "off"`）。撮った本人にだけ知らせと「外す」を出す
     * （`SpotAutoNotice`・2026-10-31 journey.photo-ios#425）
     */
    spotAuto?: { name: string; off: boolean } | null;
};

export default function PhotoPageClient({ photoId, initialPhoto, initialRelated, spotLink: builtSpotLink, initialInspired, spotTimeZone, nearbySpots = [], spotAuto = null }: PhotoPageClientProps) {
    const { locale, labels } = useLocale();
    const [extractedExif, setExtractedExif] = useState<ExtractedExif | null>(null);

    const [allPhotos, setAllPhotos] = useState<Photo[]>(initialPhoto ? [initialPhoto] : []);
    const [loading, setLoading] = useState(!initialPhoto);
    // API の取得に失敗したか。静的データに無い新着写真の URL では、失敗を
    // 黙ると「写真が見つかりません」＝消されたように読める表示に化ける。
    // 見つからない × 失敗、のときだけ再試行を出す（下の 404 分岐）。
    const [fetchFailed, setFetchFailed] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);
    // 公開の一覧を API から受け取ったか（「この写真を見て撮影」をどちらで解くか）
    const [listFetched, setListFetched] = useState(false);

    // APIから写真を読み込む（編集済みのデータで静的ビルド時データを上書き）
    useEffect(() => {
        const controller = new AbortController();
        const loadPhotos = async () => {
            try {
                const { publicFetch } = await import("../../../lib/utils/api");
                // ブラウザの控え（`stale-while-revalidate`）を使わない。直した直後に前の題や写真が出る（`usePhotos` と同じ）
                const response = await publicFetch("/photos", { signal: controller.signal, cache: "no-store" });
                if (response.ok) {
                    // **読めない行は落としてから入れる。** ここは
                    // `relatedSections` / `adjacentPhotos` / `find(p => p.id)` に
                    // そのまま渡るので、1件の `null` でページ全体が
                    // `ErrorBoundary` のカードになる（`usePhotos` と同じ
                    // エンドポイント・同じ壊れ方）
                    const data = usablePhotoRows<Photo>(await response.json(), "GET /photos") ?? [];
                    // 空配列で静的ビルド時のデータを潰さない。潰すと、いま表示できて
                    // いる写真が「写真が見つかりません」に化ける（usePhotos.ts にも
                    // 同じガードがある）。
                    if (data.length > 0) {
                        setAllPhotos(data);
                        setListFetched(true);
                        setFetchFailed(false);
                    } else {
                        log.warn("写真APIが空を返したため静的データを維持します");
                        // 隣のガードが「空応答は怪しい」と扱っているのに、
                        // ここだけ「正」と扱うと、静的未収録の新着写真URL ×
                        // 怪しい空200 で「存在しません」と断定してしまう
                        setFetchFailed(true);
                    }
                } else {
                    log.error("写真の取得に失敗しました", { status: response.status });
                    setFetchFailed(true);
                }
            } catch (error) {
                if ((error as { name?: string }).name !== "AbortError") {
                    log.error("写真取得エラー:", error);
                    setFetchFailed(true);
                }
            } finally {
                setLoading(false);
            }
        };

        loadPhotos();
        return () => controller.abort();
    }, [reloadKey]);

    // 全写真から該当する写真を検索
    const photo = useMemo(() => {
        return allPhotos.find(p => p.id === photoId);
    }, [photoId, allPhotos]);

    const authorName = photo?.displayName?.trim() || photo?.uploaderUsername?.trim() || "";
    const showAuthorHandle = Boolean(photo?.displayName?.trim() && photo?.uploaderUsername?.trim());

    // iOS authorRow と同様、公開プロフィールの確定した印だけを名前の横へ表示する。
    // 写真の投稿データには公式・Proの権限情報がないため推測しない。
    const [authorMarks, setAuthorMarks] = useState<{
        userId: string; verified?: boolean; pro?: boolean; proMarkStyle?: "iris" | "plate"; earlyMark?: boolean;
        badges?: BadgeMap; displayBadge?: BadgeKey;
    } | null>(null);
    useEffect(() => {
        const ownerId = photo?.userId;
        if (!ownerId) {
            return;
        }
        const controller = new AbortController();
        // 撮影者が切り替わった際、前の撮影者のマークを残さない。
        setAuthorMarks(null);
        void (async () => {
            try {
                const response = await userPublicFetch(`/profile/${encodeURIComponent(ownerId)}`, { signal: controller.signal });
                if (!response.ok || controller.signal.aborted) return;
                const profile = sanitizeProfile<Record<string, unknown>>(await response.json(), "photo author");
                if (!profile || controller.signal.aborted || profile.userId !== ownerId) return;
                setAuthorMarks({
                    userId: ownerId,
                    verified: profile.verified === true,
                    pro: profile.pro === true,
                    proMarkStyle: profile.proMarkStyle === "plate" ? "plate" : "iris",
                    earlyMark: profile.earlyMark === true,
                    badges: profile.badges as BadgeMap | undefined,
                    displayBadge: profile.displayBadge as BadgeKey | undefined,
                });
            } catch {
                // 公開プロフィールが取得できなくても写真と作者への導線は維持する。
            }
        })();
        return () => controller.abort();
    }, [photo?.userId]);

    /**
     * 「この写真を見て撮影」の元の写真。**追加の読み取りはしない。**
     *
     * **出してよいかを決めるのはビルド時のもの（`initialInspired`）だけ。** 静的な
     * `photos.json` は sync が「元の写真が公開の一覧に居ない」「付けた人と元の作者が
     * どちら向きでもブロックの関係」を落としてある（`scripts/sync-photos-from-ddb.js` の
     * `pruneInspiredBy`）。API の `GET /photos` はブロックを見られないので、
     * **API の一覧だけで行を出す（復活させる）ことはしない**——減らす側にだけ使う:
     * 取得した一覧で写真の `inspiredBy` が外れた・元の写真が居なくなったら消す。
     * 取得に失敗したら、ビルド時のものを出し続ける（写真そのものも静的データのまま）
     */
    const inspired = useMemo<InspiredLink | null>(() => {
        if (!photo?.inspiredBy || !initialInspired || initialInspired.id !== photo.inspiredBy) return null;
        if (!listFetched) return initialInspired;
        return inspiredSourceFor(photo, allPhotos) ? initialInspired : null;
    }, [photo, allPhotos, listFetched, initialInspired]);

    /**
     * 1投稿に複数枚（owner のモックの「1/10」）。**表紙は `src`**、
     * 2枚目以降が `extraImages`。
     *
     * **`shown` の初期値は 0 で固定する。** 静的書き出しなので、ここを
     * URL やストレージから決めると水和で食い違う（サーバーが描いた木と
     * 変わる）。この画面は検索の着地点で、1枚目が LCP そのもの。
     *
     * **`photo` はまだ届いていないことがある**（クライアント取得の前）ので
     * `?.` で読む。届く前は1枚も無い＝送る仕組みも出ない。
     */
    const images = useMemo(() => {
        if (!photo?.src) return [];
        return [
            {
                src: photo.src, srcAvif: photo.srcAvif, blurDataURL: photo.blurDataURL,
                width: photo.width, height: photo.height,
            },
            // **壊れた要素は落とす**（本番のデータは何でもありうる。ここで
            // 落ちると写真ページが丸ごとエラーカードになる）
            ...(photo.extraImages ?? []).filter((i) => typeof i?.src === "string" && !!i.src),
        ];
    }, [photo?.src, photo?.srcAvif, photo?.blurDataURL, photo?.width, photo?.height, photo?.extraImages]);
    const [shown, setShown] = useState(0);
    /** 写真を全画面で見ている（`PhotoViewer`）。開いている間の送りは `shown` を共有する */
    const [viewerOpen, setViewerOpen] = useState(false);
    /** 写真を包むボタン（全画面を閉じたらここへフォーカスを戻す） */
    const heroButtonRef = React.useRef<HTMLButtonElement>(null);
    /** 読み込めなかった写真の src（押しても全画面を開かない。開いても同じく読めない） */
    const [failedSrc, setFailedSrc] = useState<string | null>(null);
    /** 「もう一度読み込む」を押した回数（写真を作り直す） */
    const [imageTry, setImageTry] = useState(0);
    const offline = useOffline();
    /** 写真の上で指・マウスを置いた所（引いて送った後の click で全画面を開かない） */
    const heroPressRef = React.useRef<{ x: number; y: number } | null>(null);
    /**
     * いま出す1枚。**枚数が減っても落ちない**ように挟む（写真を差し替えた直後など）。
     *
     * **`images` が空のまま描画に届くことは無い**——`photo` が無い回は
     * 622行の早期 return（「写真が見つかりません」）で抜けるので、
     * ここから下では必ず1枚以上ある。`photo` の有無で分かれる判定を
     * 増やさないために、その事実に頼る。
     */
    const current = images[Math.min(shown, Math.max(0, images.length - 1))];

    // いいね機能（ハート＝ローカルお気に入り + サーバーいいね数）
    const { isAuthenticated, userId: authUserId, loading: authLoading } = useAuth();
    const { liked: isFav, count: likeCount, pending: likePending, toggle: toggleLike } =
        usePhotoLikes(photoId, photo?.likes ?? 0, isAuthenticated, authLoading);


    const isOwnPhoto = isAuthenticated && !!authUserId && photo?.userId === authUserId;
    // 自動の結び。本人が選んだ `spotId` が（API の取得で）付いていたら出さない。
    // 外した・戻したはこの画面で先に見せる（静的な頁は作り直しで追いつく）
    const [autoOffNow, setAutoOffNow] = useState<boolean | null>(null);
    const autoActive = !!spotAuto && !photo?.spotId;
    const autoOff = autoOffNow ?? (!!spotAuto?.off || photo?.spotAuto === "off");
    const spotLink = autoActive && autoOff ? null : builtSpotLink;
    // **通報。** 自分の投稿と未ログインには出さない（押しても断られる）
    const [reportOpen, setReportOpen] = useState(false);
    const reportBtnRef = React.useRef<HTMLButtonElement>(null);
    const { showToast } = useToast();
    const [commentCount, setCommentCount] = useState<number>(typeof photo?.commentCount === "number" ? photo.commentCount : 0);
    // 「コメント」を押したら送る先（コメントの節）
    const commentsRef = React.useRef<HTMLElement>(null);
    const promptLogin = useGuestPrompt(locale);
    /** 失敗の知らせ。理由（セッション切れなど）が分かればその文、無ければ「何が」＋「もう一度お試しください。」の2段 */
    const failToast = useCallback((reason: string | undefined, title: string) => {
        if (reason) showToast(reason, "error");
        else showToast(title, "error", undefined, undefined, undefined, locale === "en" ? "Please try again." : "もう一度お試しください。");
    }, [showToast, locale]);
    const { saved, pending: savePending, toggle: toggleSave } = usePhotoSave(photo?.id ?? "", isAuthenticated, authLoading);
    const handleSave = useCallback(() => {
        hapticTap();
        void toggleSave().then((r) => {
            if (r.ok) return;
            // **未ログインは「失敗」ではなく案内**（モーダル・ホームのカードと同じ文言）
            // 2026-11-09: 「ログイン」のリンク付きの案内（いいね・フォロー・コメントと同じ見せ方）
            if (r.requiresAuth) {
                promptLogin("save");
                return;
            }
            failToast(r.message, locale === "en" ? "Couldn't save this photo" : "保存できませんでした");
        });
    }, [toggleSave, failToast, locale, promptLogin]);
    // いいねを切り替える（下の ♡ と全画面の ♡・2回叩きが同じ口を通る）
    const handleLike = useCallback(() => {
        hapticTap();
        void toggleLike().then((r) => {
            // **未ログインは失敗ではなく入口。** ハートは塗らず、ログインへのリンク付きで案内する
            if (r.requiresAuth) { promptLogin("like"); return; }
            // 押し直しても直らない失敗（セッション切れ・通信できない）は
            // その文言をそのまま出す
            if (!r.ok) failToast(r.message, locale === "en" ? "Couldn't save your like" : "いいねを保存できませんでした");
        });
    }, [toggleLike, failToast, locale, promptLogin]);
    const { handlers: swipeHandlers } = useSwipe({
        onSwipeLeft: () => setShown((i) => (i + 1) % Math.max(1, images.length)),
        onSwipeRight: () => setShown((i) => (i - 1 + images.length) % Math.max(1, images.length)),
    });
    // EXIF情報を画像から読み取った情報を優先し、なければデータ側のexifをフォールバック
    const mergedExif = useMemo(() => {
        const extracted = extractedExif || {};
        const fallback = photo?.exif || {};
        
        // 画像サイズの生成（優先順位: extracted > photo.width/height > fallback.imageSize）
        let imageSize: string | undefined;
        if (extracted.ImageWidth && extracted.ImageHeight) {
            imageSize = `${extracted.ImageWidth} × ${extracted.ImageHeight}`;
        } else if (photo?.width && photo?.height) {
            imageSize = `${photo.width} × ${photo.height}`;
        } else if (fallback.imageSize) {
            imageSize = fallback.imageSize;
        }
        
        return {
            // `formatCameraName` に寄せる。素の連結だと Model がメーカー名を含む機種
            // （Hasselblad "X2D 100C" は Model が "Hasselblad X2D 100C"）で
            // 「Hasselblad Hasselblad X2D 100C」になる。アップロード側は前から
            // 同じ関数で畳んでいた（`lib/utils/exif.ts`）——画面で抽出する経路だけ
            // 素のままだった
            // 控え（保存済みの値）には二重のメーカー名が混じるので、そこも通す
            camera: formatCameraName(extracted.Make, extracted.Model) || dedupeCameraName(fallback.camera) || undefined,
            lens: extracted.LensModel || fallback.lens || undefined,
            aperture: extracted.FNumber 
                ? `f/${extracted.FNumber}` 
                : fallback.aperture || undefined,
            exposure: extracted.ExposureTime 
                ? extracted.ExposureTime < 1 
                    ? `1/${Math.round(1 / extracted.ExposureTime)}s` 
                    : `${extracted.ExposureTime}s`
                : fallback.exposure || undefined,
            iso: extracted.ISO || fallback.iso || undefined,
            focalLength: extracted.FocalLength 
                ? `${Math.round(extracted.FocalLength)}mm` 
                : fallback.focalLength || undefined,
            whiteBalance: extracted.WhiteBalance !== undefined
                ? extracted.WhiteBalance === 0 ? "Auto" : "Manual"
                : fallback.whiteBalance || undefined,
            imageSize: imageSize,
            // **createdAt にフォールバックしない。** 撮影日を持つのは30枚中8枚で、
            // 残りは「撮影日時」の欄にアップロード時刻が分単位で出ていた
            // （しかも日付だけの値には無い 00:00 まで作っていた）。
            // 分からないなら、その行を出さない。
            dateTimeOriginal: extracted.DateTimeOriginal || fallback.dateTimeOriginal || photo?.date || undefined,
        };
    }, [extractedExif, photo]);

    // 構造化データ（JSON-LD）を生成（条件分岐の前に配置）
    const structuredData = useMemo(() => {
        if (!photo) return null;
        return generatePhotoStructuredData(photo, locale);
    }, [photo, locale]);

    // BreadcrumbList構造化データを生成
    const breadcrumbData = useMemo(() => {
        if (!photo) return null;
        // パンくずの名前。**同じページの `ImageObject.name`・`<title>` と同じ決め方**
        // （`photoTitleFor`）にする——別々に組むと、同じ写真について2つの構造化データが
        // 違うことを言う。題が無い（旧い「無題」を含む）写真は「<撮影地>の写真」/「写真」
        const title = photoTitleFor(photo, locale === "en" ? "en" : "ja").text;
        return generateBreadcrumbStructuredData([
            { name: locale === "en" ? "Home" : "ホーム", url: siteConfig.url },
            { name: title, url: `${siteConfig.url}/photo/${photo.id}` },
        ]);
    }, [photo, locale]);

    // 回遊導線: 同じ投稿者の写真 / 同じ場所の写真 / 前後の写真。
    // クライアント取得前（allPhotos が initialPhoto だけの間）はサーバ計算済みの
    // initialRelated を使う＝静的HTMLに内部リンクが焼き込まれる（SEO）。
    const related = useMemo(() => {
        if (!photo) return { author: [] as Photo[], location: [] as Photo[], prev: null as Photo | null, next: null as Photo | null, nearby: [] as Photo[] };
        // 古い形（`nearby` を持たない）の props でも落ちない
        if (allPhotos.length <= 1 && initialRelated) return { ...initialRelated, nearby: initialRelated.nearby ?? [] };
        return {
            ...relatedSections(photo, allPhotos, 8),
            ...adjacentPhotos(photo, allPhotos),
            nearby: nearbyPhotos(photo, allPhotos, 8),
        };
    }, [photo, allPhotos, initialRelated]);

    // PC の2列の組み方。静的な HTML は見積もりで描き、描いたあとに左右の高さを測って違っていたら直す
    // （高さは組み方で変わらないので、行ったり来たりしない）
    const photoCellRef = useRef<HTMLDivElement>(null);
    const infoCellRef = useRef<HTMLDivElement>(null);
    const extraCellRef = useRef<HTMLDivElement>(null);
    const [measured, setMeasured] = useState<{ plan: PhotoColumns; rest: number } | null>(null);
    const hasPhoto = !!photo && !loading;
    const hasSong = !!(photo && (photo.song || photo.songYoutubeUrl || isOwnPhoto));
    // カテゴリとタグ、曲の節があるか。ログインが分かると本人の曲の欄が後から出るので、出たら見張り直す
    const hasExtra = hasSong || !!photo?.category || (photo?.tags?.length ?? 0) > 0;
    useLayoutEffect(() => {
        if (!hasPhoto || typeof ResizeObserver === "undefined") return;
        const measure = () => {
            // 2列になるのは PC の幅だけ。**測るたびに見る**——端末を横にして後から PC の幅になることがある
            if (!window.matchMedia?.(WIDE_QUERY).matches) return;
            const [a, b, c] = [photoCellRef, infoCellRef, extraCellRef].map((ref) => ref.current?.offsetHeight ?? 0);
            if (a === 0 || b === 0) return;
            const next = { plan: pickPhotoColumns({ photo: a, info: b, extra: c }), rest: a + c - b };
            setMeasured((prev) => (prev?.plan === next.plan && prev.rest === next.rest ? prev : next));
        };
        const watcher = new ResizeObserver(measure);
        for (const ref of [photoCellRef, infoCellRef, extraCellRef]) if (ref.current) watcher.observe(ref.current);
        return () => watcher.disconnect();
    }, [hasPhoto, hasExtra]);

    const lang = locale === "en" ? "en" : "ja";
    // 読み込み中と失敗の画面も、本体と同じ幅で「戻る」の行から出す（共有する物が無いので「その他」は出さない）
    if (loading) {
        return (
            <main className={PAGE}>
                <BackRow locale={locale} />
                <LoadingState kind="photo" locale={lang} className="min-h-[60vh] px-4 lg:px-0" />
            </main>
        );
    }

    // 写真が見つからない場合は404。ただし **API の取得に失敗している間は
    // 「存在しません」と断定しない**——静的データに無い新着写真だと、
    // 一時的な失敗が「消された」ように読める（実在するのに）。
    if (!photo && fetchFailed) {
        return (
            <main className={PAGE}>
                <BackRow locale={locale} />
                <ErrorState
                    className="min-h-[60vh] px-4"
                    headingLevel={1}
                    title={locale === "en" ? "Couldn't load the photo" : "写真を読み込めませんでした"}
                    safe={locale === "en" ? "Photos you've seen before open without a connection." : "前に見た写真は、電波が無くても開けます。"}
                    onRetry={() => { setLoading(true); setReloadKey((k) => k + 1); }}
                    locale={lang}
                />
            </main>
        );
    }
    if (!photo) {
        return (
            <main className={PAGE}>
                {/* 404 と同じ並び（板 Photo_detail_sp_notfound） */}
                <EmptyState
                    className="min-h-[60vh] px-4"
                    icon={PhotoIcon}
                    headingLevel={1}
                    title={locale === "en" ? "Photo not found" : "写真が見つかりません"}
                    message={locale === "en" ? "It may have been deleted, or the URL may be wrong." : "削除されたか、URL が違うかもしれません。"}
                    action={{ label: locale === "en" ? "Back to home" : "ホームに戻る", href: ROUTES.HOME }}
                    testId="photo-not-found"
                />
            </main>
        );
    }

    // **一覧（`GalleryGrid`）と同じく `displayTitle` を通す**（`photoOwnTitle` の中）。サーバーが入れていた
    // 「無題」（`{ ja: "無題" }`）は題として扱わない（`photoTitle.ts`）
    const titleText = photoOwnTitle(photo, locale === "en" ? "en" : "ja");
    // **画像検索が見るのはこの1枚。** 撮影地まで入れる（`photoAlt.ts`）
    const altText = photoAltText(photo, locale);
    // **もう一方の言語の本文は出さない。**
    //
    // 以前はここで英語の題と説明を組み、`sr-only` で静的HTMLに焼いていた
    // （コメントは「視覚非表示・検索エンジン向け」）。実ビルドで **28/30
    // ページ**に入っていた。やめる理由:
    //
    //   1. **英語のページが存在しない。** `locale` は `ja` 固定で切替は
    //      `6d72bfb` で撤去済み。英語の検索から来た人は日本語のページに
    //      着地する。同じ理由で `og:locale:alternate`（I18N-2）・
    //      JSON-LD の説明・画像サイトマップの日英併記も外してある
    //   2. **利用者が消せない。** `app/user/edit/page.tsx` が既に書いている
    //      とおり、**英語を編集・削除する画面はどこにも無い**（この画面も
    //      `/admin/edit` も日本語欄しか描かない）。日本語を消しても英訳が
    //      残る形を「消した方を優先する」で潰したのに、**その英訳を
    //      画面に出し続けていた**
    //   3. 見えない文字を検索エンジンのためだけに置くのは、Google が
    //      「隠しテキスト」として名指ししている形に当たる
    //
    // **題の英語は捨てていない**——`ImageObject.alternateName` が持つ。
    const locationText = typeof photo.location === "string" ? photo.location : "";
    // 題の下と「撮影地」の札と関連の題に出す撮影地（名前と県・市だけ。住所の全文は出さない）
    const place = placeNameAndRegion(locationText);
    // 観光スポットが引けたら、名前も県と市も台帳のものを出す（札の行き先と同じ名前にそろえる）
    const shownPlace = spotLink ? { name: spotLink.name, region: spotLink.region } : place;
    // **題が無い写真の見出し。** 題は空にできる（`api-user/src/upload.ts` は
    // 空なら `title` の欄ごと持たない）ので、題をそのまま見出しに入れるだけだと
    // **中身の無い見出し**になる——読み上げは「見出し」とだけ言い、検索の
    // 着地点のページに見出しが無い。2026-10-17 に本番で初めて題の無い写真が
    // 公開され、デプロイ前のスモーク（`e2e-smoke.mjs` の「個別ページが
    // 表示される」）がこれで止まった。
    //
    // **見える見出しとして題と同じ位置に出す**（板 Photo_detail の13・2026-12-26）。それまでは読み上げ用だけで、
    // 検索から来た人には何の頁かが見えなかった。「無題」とは名乗らない。
    // 言い方は `fallbackPhotoTitle` 1つに置く（`<title>`・パンくず・RSS・共有も同じ）
    const fallbackHeading = fallbackPhotoTitle(locationText, locale === "en" ? "en" : "ja");
    const paragraphs = getLocalizedParagraphs(photo.description, locale);

    const preferred = getPreferredMapLink(photo);
    // **地名から引いたおおよその座標（`geoApprox`）では地図のピンを出さない。**
    // 街の中心に立つピンは「ここで撮った」と読まれる。地名（テキスト）は
    // そのまま出るので、場所が分からなくなるわけではない
    const fallbackHref = photo.coords && !photo.geoApprox ? makeGoogleSearch(photo.coords.lat, photo.coords.lng) : undefined;
    const href = preferred?.href ?? fallbackHref;
    // 撮影地マップ（/map）へ、この写真の位置に寄せて飛ぶためのハッシュ。
    // 座標が無ければ出さない（マップにもピンが無い）
    const mapHash = photo.coords && Number.isFinite(photo.coords.lat) && Number.isFinite(photo.coords.lng)
        ? formatMapHash({ lat: photo.coords.lat, lng: photo.coords.lng, zoom: PHOTO_LINK_ZOOM })
        : "";

    // 共有機能
    const currentUrl = typeof window !== "undefined" 
        ? `${window.location.origin}/photo/${photo.id}` 
        : `${siteConfig.url}/photo/${photo.id}`;
    // 題が無ければ見出しと同じ「<撮影地>の写真」（以前は一律「写真」）
    const shareText = titleText || fallbackHeading;

    const handleShare = async (e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        const result = await shareUrl(currentUrl, shareText, paragraphs.join(" "), "photo");
        // cancelled（利用者が閉じた）と shared は何も出さない
        if (result === "copied") {
            showToast(locale === "en" ? "Link copied" : "リンクをコピーしました", "success");
        } else if (result === "failed") {
            failToast(undefined, locale === "en" ? "Couldn't share" : "共有できませんでした");
        }
    };

    const handleSaveShareCard = async (ratio: ShareCardRatio) => {
        // **持ち主だけ**（2026-11-15・札 journey.photo-ios#629）。メニューに出さないだけでなく、ここでも断る
        if (!photo?.src || !isOwnPhoto) return;
        try {
            // Reuse the same-origin /uploads fallback used by StoryViewer; raw CDN URLs may reject CORS.
            const imageBlob = await fetchImageBytes(publicImageUrl(photo.src));
            const bitmap = await createImageBitmap(imageBlob);
            let blob: Blob;
            try {
                blob = await renderShareCard(bitmap, {
                    name: authorName || "Photographer",
                    username: photo.uploaderUsername,
                    location: photo.location,
                    camera: photo.exif?.camera,
                    lens: photo.exif?.lens,
                    verified: authorMarks?.userId === photo.userId && authorMarks?.verified,
                    pro: authorMarks?.userId === photo.userId && authorMarks?.pro,
                    early: authorMarks?.userId === photo.userId && authorMarks?.earlyMark,
                    badge: authorMarks?.userId === photo.userId ? authorMarks?.displayBadge : undefined,
                    coords: photo.coords,
                }, ratio);
            } finally {
                bitmap.close();
            }
            const url = URL.createObjectURL(blob);
            try {
                const link = document.createElement("a");
                link.href = url;
                link.download = `journey-photo-${photo.id}-${ratio.replace(":", "x")}.jpg`;
                document.body.appendChild(link);
                link.click();
                link.remove();
            } finally {
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
        } catch (error) {
            log.warn("Share card export failed", error);
            failToast(undefined, locale === "en" ? "Couldn't save the share image" : "共有画像を保存できませんでした");
        }
    };

    const handleCopyLink = async (e?: React.MouseEvent) => {
        if (e) {
            e.stopPropagation();
        }
        if (await copyToClipboard(currentUrl)) {
            track("share", { method: "copy", content_type: "photo" });
            showToast(locale === "en" ? "Link copied" : "リンクをコピーしました");
        } else {
            failToast(undefined, locale === "en" ? "Couldn't copy the link" : "リンクをコピーできませんでした");
        }
    };

    // カテゴリ表示名の取得
    // **鍵はスラッグ。** 生の値で引くと、別名で保存された写真だけ
    // 表に当たらず生のまま出る（「建物」と出して「建築の写真」へ飛ぶ）
    const categoryDisplayName = photo ? categoryLabel(photo.category, labels.category?.names ?? {}) : "";

    const hasCategory = !!(categoryDisplayName && photo.category);
    const chipCount = (hasCategory ? 1 : 0) + (photo.tags?.length ?? 0);
    const storedCamera = dedupeCameraName(photo.exif?.camera);
    const hasRelated = !!(related.prev || related.next) || nearbySpots.length > 0
        || related.author.length > 0 || related.location.length > 0 || related.nearby.length > 0;
    const columnPlan = measured?.plan ?? guessPhotoColumns({
        width: photo.width, height: photo.height, title: titleText || fallbackHeading, paragraphs,
        hasPlace: !!shownPlace.name, hasCredit: !!(photo.photographer || photo.license), hasInspired: !!inspired,
        chips: chipCount, hasSong,
    });
    const columns = PHOTO_COLUMNS[columnPlan];

    const menuItems: MoreMenuItem[] = [
        // 写真を直す・消す入口。撮った人の行の「編集する」と行き先は同じ（こちらは消せることも言う）
        ...(isOwnPhoto ? [{
            key: "edit", href: ROUTES.EDIT(photoId), icon: PencilSquareIcon,
            label: locale === "en" ? "Edit or delete this photo" : "この写真を編集または削除する",
            note: locale === "en" ? "Change the title or place, make it private, or delete it" : "題や撮影地を直す、非公開にする、削除する",
        }] : []),
        { key: "share", icon: ArrowUpOnSquareIcon, label: locale === "en" ? "Share" : "共有する", onSelect: () => void handleShare() },
        // **共有画像の保存は持ち主だけ**（2026-11-15・札 journey.photo-ios#629）。CLAUDE.md「他人の写真は、その人のもの」:
        // 他人の写真の画像を手にできる道（共有カードの画像の書き出し）は持ち主だけにする。2026-11-15 まで、
        // ログインしていない人でも他人の写真の 1080x1350 の JPEG を落とせた（本番で確かめた）。
        // 持ち主の写真へ人を連れて行くもの（共有・リンクのコピー・X・LINE）は残す
        ...(isOwnPhoto ? (["4:5", "9:16", "1:1"] as const) : []).map((ratio) => ({
            key: `share-card-${ratio}`, icon: PhotoIcon,
            label: locale === "en" ? `Save share image (${ratio})` : `共有画像を保存する（${ratio}）`,
            onSelect: () => void handleSaveShareCard(ratio),
        })),
        { key: "copy", icon: LinkIcon, label: locale === "en" ? "Copy link" : "リンクをコピーする", onSelect: () => void handleCopyLink() },
        { key: "x", icon: PaperAirplaneIcon, external: true, label: locale === "en" ? "Share on X" : "X で共有する", onSelect: () => shareToTwitter(currentUrl, shareText, "photo") },
        ...(locale === "ja" ? [{ key: "line", icon: ChatBubbleOvalLeftIcon, external: true, label: "LINE で共有する", onSelect: () => shareToLine(currentUrl, shareText, "photo") }] : []),
        // 正確な座標（または持ち主が付けた地図のリンク）の Google マップ。おおよその座標では出さない（`href` が無い）
        ...(href ? [{ key: "gmap", icon: MapPinIcon, label: locale === "en" ? "Open in Google Maps" : "Google マップで開く", href, external: true }] : []),
        // **通報。** 自分の投稿と未ログインには出さない（押しても断られるため）
        ...(isAuthenticated && !isOwnPhoto
            ? [{ key: "report", icon: FlagIcon, label: locale === "en" ? "Report this post" : "この投稿を通報する", onSelect: () => setReportOpen(true), danger: true }]
            : []),
    ];

    return (
        <>
            {structuredData && (
                <script
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c").replace(/>/g, "\\u003e") }}
                />
            )}
            {breadcrumbData && (
                <script
                    type="application/ld+json"
                    // 写真のタイトルが入るためエスケープ必須（直前の構造化データと同じ扱い）
                    dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbData).replace(/</g, "\\u003c").replace(/>/g, "\\u003e") }}
                />
            )}
            {/* 並び（HTML もこの順。板 Photo_detail・2026-12-26）: 戻るとその他 → 写真 → 題、撮影地、説明、撮った人、操作 →
                コメント → 撮影地 → 撮影情報 → カテゴリとタグ → 曲 → ほかの写真と場所 → 登録の案内。
                PC は左に写真とカテゴリと曲とコメント、右に題からの情報（組み方は `lib/utils/photoPageColumns.ts`） */}
            <main className={PAGE}>
            <BackRow locale={locale}>
                <MoreMenu
                    label={locale === "en" ? "More" : "その他"}
                    buttonRef={reportBtnRef}
                    className="lg:-mr-[10px]"
                    buttonSize={44}
                    locale={lang}
                    items={menuItems}
                />
            </BackRow>
            {/* 控えから出ているとき。読み直せたら消える */}
            {offline && fetchFailed && (
                <OfflineBand what={locale === "en" ? "the photo" : "写真を"} locale={lang} className="mx-4 mb-3 lg:mx-0"
                             onRetry={() => setReloadKey((k) => k + 1)} testId="photo-offline-band" />
            )}

            <div className={`lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-x-10 ${columns.grid}`} data-testid="photo-columns" data-columns={columnPlan}
                 style={measured?.plan === "middle" ? { "--photo-extra-rest": `${measured.rest}px` } as React.CSSProperties : undefined}>
            {/* 写真。**スマホでは端まで**（左右の余白なし・角丸なし）。複数枚は左右スワイプでも送れる */}
            <div ref={photoCellRef} className={`self-start lg:col-start-1 ${columns.photo}`}>
                <div
                    {...(images.length > 1 ? swipeHandlers : {})}
                    style={images.length > 1 ? { touchAction: "pan-y" } : undefined}
                >
                {failedSrc === current.src ? (
                    <PhotoImageError locale={lang} onRetry={() => { setFailedSrc(null); setImageTry((n) => n + 1); }} />
                ) : (
                /* **1枚目は必ずここで描く。** 静的書き出しなので、送る仕組みを
                    state で包むと JS が届くまで写真が出ない——この画面は
                    検索の着地点で、LCP がそのぶん遅れる。
                    **押すと全画面で開く**（`PhotoViewer`・iOS と同じ）。ボタンは写真を包むだけで、
                    静的HTMLにも同じ形で出る（水和で木が変わらない） */
                <button
                    ref={heroButtonRef}
                    type="button"
                    onPointerDown={(e) => { heroPressRef.current = { x: e.clientX, y: e.clientY }; }}
                    onClick={(e) => {
                        // **引いて送ったあとの click は捨てる**（PC でマウスを引いて写真を送ると、
                        // 離したところで click が来て全画面が開いていた）。キーボード（Enter）の
                        // click は pointerdown を伴わないので、そのまま開く
                        const press = heroPressRef.current;
                        heroPressRef.current = null;
                        if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > HERO_TAP_SLOP) return;
                        setViewerOpen(true);
                    }}
                    aria-haspopup="dialog"
                    className="block w-full p-0 m-0 border-0 bg-transparent text-left cursor-zoom-in lg:rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
                    style={{ touchAction: images.length > 1 ? "pan-y" : "manipulation", WebkitTapHighlightColor: "transparent" }}
                    data-testid="photo-hero-open"
                >
                {/* 格子で押した写真が、ここへ広がって開く（`PhotoZoomTarget`・2026-12-02 owner「写真を開く動きも推奨で」）。
                    戻るでは、ここから格子のその場所へ縮んで戻る */}
                <PhotoZoomTarget photoId={photo.id}>
                <PhotoImage
                    key={`${shown}-${imageTry}`}
                    src={current.src}
                    alt={shown === 0 ? altText : `${altText}（${shown + 1}/${images.length}）`}
                    focalPoint={shown === 0 ? photo.focalPoint : undefined}
                    blurDataURL={current.blurDataURL}
                    srcAvif={current.srcAvif}
                    width={current.width}
                    height={current.height}
                    // **EXIF を抜くのは表紙だけ。** 撮影情報は投稿に1組しか
                    // 無いので、2枚目以降から抜くと表紙のものと食い違う
                    extractExif={shown === 0 && !hasStoredExif(photo.exif)}
                    onExifLoaded={setExtractedExif}
                    onImageError={() => setFailedSrc(current.src)}
                />
                </PhotoZoomTarget>
                <span className="sr-only">{locale === "en" ? " (view full screen)" : "（全画面で見る）"}</span>
                </button>
                )}
                </div>

                {/* 複数枚の送り。写真の上に重ねず、写真の下の1行に置く */}
                {images.length > 1 && (
                    <div className="flex items-center justify-between gap-3 px-4 pt-3 lg:px-0" data-testid="photo-pager">
                        <button type="button" onClick={() => setShown((i) => (i - 1 + images.length) % images.length)}
                                aria-label={locale === "en" ? "Previous photo" : "前の写真"} className={STEP_BTN} style={{ touchAction: "manipulation" }}>
                            <ChevronLeftIcon aria-hidden="true" className="h-5 w-5" />
                        </button>
                        <span aria-hidden="true" className="flex min-w-0 flex-wrap items-center justify-center gap-x-3 gap-y-1">
                            <span className="flex flex-wrap justify-center gap-[6px]" data-testid="photo-page-dots">
                                {images.map((_, i) => (
                                    <span key={i} className={`block h-1.5 w-1.5 rounded-full ${i === shown ? "bg-white" : "bg-white/40"}`} />
                                ))}
                            </span>
                            <span className="text-sm text-text-2 tabular-nums" data-testid="photo-headline">
                                {locale === "en" ? `${shown + 1}/${images.length}` : `${shown + 1}/${images.length}枚`}
                            </span>
                        </span>
                        <button type="button" onClick={() => setShown((i) => (i + 1) % images.length)}
                                aria-label={locale === "en" ? "Next photo" : "次の写真"} className={STEP_BTN} style={{ touchAction: "manipulation" }}>
                            <ChevronRightIcon aria-hidden="true" className="h-5 w-5" />
                        </button>
                        {/* 点と「1/3枚」は飾り。送った結果はここで1回だけ伝わる */}
                        <p className="sr-only" aria-live="polite">
                            {locale === "en" ? `Photo ${shown + 1} of ${images.length}` : `${images.length}枚中 ${shown + 1}枚目`}
                        </p>
                    </div>
                )}
            </div>

            <div ref={infoCellRef} className={`self-start min-w-0 px-4 pt-5 lg:px-0 lg:pt-0 lg:col-start-2 ${columns.info}`} data-testid="photo-details">
                <h1 className="m-0 font-serif text-3xl font-bold break-words">{titleText || fallbackHeading}</h1>
                {shownPlace.name && (
                    <p className="m-0 mt-2 flex items-start gap-1.5 text-sm text-text-2" data-testid="photo-place">
                        <MapPinIcon aria-hidden="true" className="mt-px h-4 w-4 flex-shrink-0" />
                        <span className="flex min-w-0 flex-wrap gap-x-[6px]">
                            <span className="break-words">{shownPlace.name}</span>
                            {shownPlace.region && <span className="text-text-3">{shownPlace.region}</span>}
                        </span>
                    </p>
                )}

                {/* 自動の結びつけ（撮った本人だけ・journey.photo-ios#425）。撮影地の行のすぐ下に「外す」の札を置く */}
                {isOwnPhoto && autoActive && spotAuto && (
                    <div className="mt-4">
                        <SpotAutoNotice photoId={photoId} spotName={spotAuto.name} off={autoOff}
                                        onChange={setAutoOffNow} locale={locale} />
                    </div>
                )}

                {paragraphs.length > 0 && (
                    <div className="mt-4 flex flex-col gap-3 break-words text-base text-[#e6e6e6]" style={{ lineHeight: "26px" }}>
                        {paragraphs.map((line, i) => <p key={i} className="m-0">{line}</p>)}
                    </div>
                )}

                {/* 撮影者とライセンス（写真の出どころ。必ず残す） */}
                {(photo.photographer || photo.license) && (
                    <p className="m-0 mt-3 text-xs text-text-3" data-testid="photo-credit">
                        {[
                            photo.photographer && (locale === "en" ? `Photographer: ${photo.photographer}` : `撮影者: ${photo.photographer}`),
                            photo.license && (locale === "en" ? `License: ${photo.license}` : `ライセンス: ${photo.license}`),
                        ].filter(Boolean).join(locale === "en" ? ", " : "、")}
                    </p>
                )}

                {/* 撮った人: 顔 40・名前 15 semibold・@名 12 ／ 右に「フォローする」。本人には「編集する」 */}
                {photo.userId && authorName && (
                    <div className="mt-5 flex min-w-0 items-center gap-3" data-testid="photo-author">
                        {/* ストーリーの輪のぶんの余白（2）を外へ出し、顔の左端を本文にそろえる */}
                        <span className="-m-0.5 flex-shrink-0"><StoryAuthorAvatar userId={photo.userId} name={authorName} locale={lang} /></span>
                        <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-center gap-1">
                                <Link href={ROUTES.USER_PROFILE(photo.userId)} prefetch={false}
                                  className={`flex min-h-[44px] min-w-[44px] items-center text-base text-white font-semibold no-underline hover:text-white/80 transition-colors rounded-sm ${showAuthorHandle ? "-mt-2.5 -mb-3" : ""} ${FOCUS}`}
                                  title={authorName}
                                  style={{ touchAction: "manipulation" }}>
                                <span className="block min-w-0 truncate">{authorName}</span>
                                {authorMarks?.userId === photo.userId && (
                                    <span className="inline-flex shrink-0 items-center gap-1 ml-1">
                                        <VerifiedBadge verified={authorMarks.verified} size={16} locale={locale} />
                                        <ProMark pro={authorMarks.pro} style={authorMarks.proMarkStyle} size={16} locale={lang} />
                                        <EarlyMemberMark shown={authorMarks.earlyMark} size={16} locale={locale} />
                                    </span>
                                )}
                            </Link>
                                {authorMarks?.userId === photo.userId && authorMarks.displayBadge && (
                                <div className="inline-flex items-center" data-testid="photo-author-selected-badge">
                                    <NameBadge
                                        badges={authorMarks.badges}
                                        displayBadge={authorMarks.displayBadge}
                                        ownerName={authorName}
                                        locale={lang}
                                    />
                                </div>
                            )}
                            </div>
                            {showAuthorHandle && (
                                <p className="m-0 text-xs text-text-3 truncate">@{photo.uploaderUsername}</p>
                            )}
                        </div>
                        {isOwnPhoto ? (
                            <Link href={ROUTES.EDIT(photoId)} prefetch={false} data-testid="photo-edit"
                                  aria-label={locale === "en" ? "Edit this photo" : "この写真を編集する"}
                                  className={`${INLINE_BTN} ${INLINE_LINE} flex-shrink-0 gap-1.5 no-underline`} style={INLINE_BTN_STYLE}>
                                <PencilSquareIcon aria-hidden="true" className="h-4 w-4" />
                                {locale === "en" ? "Edit" : "編集する"}
                            </Link>
                        ) : (
                            <FollowAction
                                targetUserId={photo.userId}
                                isOwner={false}
                                isAuthenticated={isAuthenticated}
                                locale={lang}
                                variant="outline"
                                targetName={photo.displayName}
                                targetHandle={photo.uploaderUsername ?? undefined}
                            />
                        )}
                    </div>
                )}

                {/* 「この写真を見て撮影」。元の写真が公開の一覧に居るときだけ出る */}
                {inspired && <div className="mt-4"><InspiredByLine source={inspired} locale={locale} /></div>}

                {/* 操作の段。**塗りは「いいねする」1つだけ**（板 Photo_detail の1）。押したあとは線の「いいね済み」。
                    数は 0 より大きいときだけ */}
                <div className="mt-5" data-testid="photo-actions">
                    <button
                        type="button"
                        onClick={handleLike}
                        disabled={likePending}
                        aria-pressed={isFav}
                        className={`flex w-full items-center justify-center gap-2 transition disabled:opacity-60 ${BTN_FILL} ${isFav ? "ring-1 ring-inset ring-line-strong text-white hover:bg-white/5" : "bg-primary text-ink hover:brightness-110"} focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg`}
                        style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
                        data-testid="photo-like"
                    >
                        {isFav ? <HeartIcon aria-hidden="true" className="h-5 w-5" /> : <HeartIconOutline aria-hidden="true" className="h-5 w-5" />}
                        <span>{isFav ? (locale === "en" ? "Liked" : "いいね済み") : (locale === "en" ? "Like" : "いいねする")}</span>
                        {likeCount > 0 && <span className="font-normal tabular-nums">{likeCount.toLocaleString()}</span>}
                    </button>
                    <div className="mt-3 flex gap-2">
                        <button
                            type="button"
                            onClick={() => commentsRef.current?.scrollIntoView?.({ block: "start", behavior: "smooth" })}
                            className={SUB_ACTION}
                            style={SUB_ACTION_STYLE}
                            data-testid="photo-go-comments"
                        >
                            <ChatBubbleOvalLeftIcon aria-hidden="true" className={SUB_ICON} />
                            {locale === "en" ? "Comments" : "コメント"}
                            {commentCount > 0 && <span className="font-normal text-text-2 tabular-nums">{commentCount.toLocaleString()}</span>}
                        </button>
                        <button
                            type="button"
                            onClick={handleSave}
                            aria-pressed={saved}
                            aria-disabled={savePending || undefined}
                            className={SUB_ACTION}
                            style={SUB_ACTION_STYLE}
                            data-testid="photo-save"
                        >
                            {saved ? <BookmarkSolidIcon aria-hidden="true" className={SUB_ICON} /> : <BookmarkIcon aria-hidden="true" className={SUB_ICON} />}
                            {saved ? (locale === "en" ? "Saved" : "保存済み") : (locale === "en" ? "Save" : "保存する")}
                        </button>
                        <button type="button" onClick={handleShare} className={SUB_ACTION} style={SUB_ACTION_STYLE} data-testid="photo-share">
                            <ArrowUpOnSquareIcon aria-hidden="true" className={SUB_ICON} />
                            {locale === "en" ? "Share" : "共有する"}
                        </button>
                    </div>
                </div>
            </div>{/* /photo-details（題から操作の段まで） */}

            {/* **コメントは操作の段のすぐ後**（2026-11-15 owner 判断・札 journey.photo-ios#625。読んでから書くまでを遠くしない）。
                操作の段の「コメント」を押したらここへ送る。サイトの帯は画面の上に留まるので、その高さぶん手前で止める */}
            <section ref={commentsRef} aria-labelledby="photo-comments-heading"
                     className={`self-start min-w-0 px-4 pt-10 lg:px-0 lg:col-start-1 ${columns.comments}`}
                     style={{ scrollMarginTop: "calc(var(--header-h) - 20px)" }} data-testid="photo-comments">
                <h2 id="photo-comments-heading" className="m-0 mb-4 eyebrow eyebrow-line text-accent">
                    {/* 線は眉の残りの幅に引くので、字は1つの箱にまとめる */}
                    <span>
                        {locale === "en" ? "Comments" : "コメント"}
                        {commentCount > 0 && ` ${commentCount.toLocaleString()}${locale === "en" ? "" : "件"}`}
                    </span>
                </h2>
                <CommentSection
                    photoId={photo.id}
                    photoOwnerId={photo.userId}
                    locale={locale}
                    initialCount={typeof photo.commentCount === "number" ? photo.commentCount : 0}
                    onCountChange={setCommentCount}
                />
            </section>

            <div className={`self-start min-w-0 px-4 pt-10 flex flex-col gap-10 empty:hidden lg:px-0 lg:col-start-2 ${columns.side}`} data-testid="photo-side">
                <PhotoTripSection
                    spot={spotLink ?? null}
                    place={place}
                    placeHref={place.name ? collectionPath("location", slugify(locationText, "location")) : null}
                    mapHref={mapHash ? `${ROUTES.MAP}${mapHash}` : null}
                    directionsTo={directionsTarget(photo, spotLink?.coords)}
                    zone={photoLightZone(spotLink?.coords, spotTimeZone)}
                    inspiredPhotoId={offersInspiredShoot(photo, authUserId) ? photo.id : null}
                    locale={locale}
                />
                {/* **機種名からその機材の一覧へ**。リンクは「保存済みの値」から作る（表示は mergedExif のまま）——端末で抜いた値から
                    作ると、飛んだ先に自分が居ない・静的生成の対象外でハード404（`dynamicParams = false`）になる */}
                <ExifCard exif={mergedExif} locale={lang}
                          cameraHref={storedCamera ? collectionPath("camera", slugify(storedCamera, "camera")) : undefined} />
            </div>

            {hasExtra && (
                <div ref={extraCellRef} className={`self-start min-w-0 px-4 pt-10 flex flex-col gap-10 lg:px-0 lg:col-start-1 ${columns.extra}`} data-testid="photo-extra">
                    {/* カテゴリとタグ。どちらも写真の一覧への内部リンク。カテゴリは格子の印、タグは # で見分ける。**先読みしない** */}
                    {chipCount > 0 && (
                        <section aria-label={locale === "en" ? "Category and tags" : "カテゴリとタグ"} data-testid="photo-tags">
                            <p className="m-0 mb-3 eyebrow eyebrow-line text-accent" aria-hidden="true">{locale === "en" ? "Category and tags" : "カテゴリとタグ"}</p>
                            <div className={CHIP_ROW}>
                                {hasCategory && (
                                    <Link
                                        href={collectionPath("category", slugify(photo.category!, "category"))}
                                        prefetch={false}
                                        aria-label={locale === "en" ? `Category: ${categoryDisplayName}` : `カテゴリ ${categoryDisplayName}`}
                                        className={CHIP_CLASS}
                                        style={{ ...CHIP_SIZE, touchAction: "manipulation" }}
                                    >
                                        <Squares2X2Icon aria-hidden="true" className="h-3.5 w-3.5" />
                                        {categoryDisplayName}
                                    </Link>
                                )}
                                {(photo.tags ?? []).map((tag) => (
                                    <Link
                                        key={tag}
                                        href={collectionPath("tag", slugify(tag, "tag"))}
                                        prefetch={false}
                                        className={CHIP_CLASS}
                                        style={{ ...CHIP_SIZE, touchAction: "manipulation" }}
                                    >
                                        #{tag}
                                    </Link>
                                ))}
                            </div>
                        </section>
                    )}
                    <PhotoSongSection photo={photo} isOwnPhoto={isOwnPhoto} locale={locale} />
                </div>
            )}
            </div>{/* /2列（PC） */}

            {/* **ほかの写真と場所へ進む節**。PC は2列ずつ。並び（HTML）はスマホの順で、PC は写真の格子が上の段に並ぶよう
                `order` で見た目だけ入れ替える。`/photo/<id>` へのリンクは静的 HTML に焼く（回遊＝SEO） */}
            {hasRelated && (
                <>
                <hr className="m-0 mx-4 mt-10 h-px border-0 bg-line lg:mx-0 lg:mt-16" />
                <div className="px-4 pt-10 flex flex-col gap-10 lg:px-0 lg:pt-16 lg:grid lg:grid-cols-2 lg:gap-x-12 lg:gap-y-16 lg:items-start" data-testid="photo-related">
                    {/* 正確な座標どうしで 5km 以内（`nearbyPhotos`）。「地図で見る」は撮影地マップのこの写真の位置へ */}
                    <RelatedPhotos
                        id="photo-nearby-heading"
                        testId="photo-nearby"
                        className="lg:order-1"
                        title={locale === "en" ? "Taken nearby" : "この近くで撮られた写真"}
                        photos={related.nearby}
                        locale={lang}
                        more={mapHash ? { href: `${ROUTES.MAP}${mapHash}`, label: locale === "en" ? "View on map" : "地図で見る" } : undefined}
                    />
                    {/* 公開済みの観光スポットを近い順に数件（`nearbySpotsForPhoto`）。
                        距離は出さない（写真の場所を割り出させない） */}
                    {nearbySpots.length > 0 && (
                        <section aria-labelledby="photo-nearby-spots-heading" className="min-w-0 lg:order-3" data-testid="photo-nearby-spots">
                            <div className="mb-4 flex min-h-[44px] items-center">
                                <h2 id="photo-nearby-spots-heading" className="m-0 font-serif text-2xl font-bold">
                                    {locale === "en" ? "Photo spots nearby" : "近くの観光スポット"}
                                </h2>
                            </div>
                            <SpotLineRows rows={nearbySpots} isJa={locale !== "en"} columns={1} card />
                        </section>
                    )}
                    <RelatedPhotos
                        id="photo-author-photos-heading"
                        className="lg:order-4"
                        title={photo.displayName
                            ? (locale === "en" ? `More from ${photo.displayName}` : `${photo.displayName}さんのほかの写真`)
                            : (locale === "en" ? "More photos" : "ほかの写真")}
                        photos={related.author}
                        locale={lang}
                        fallbackAlt={photo.displayName
                            ? (locale === "en" ? `Photo by ${photo.displayName}` : `${photo.displayName}さんの写真`)
                            : undefined}
                    />
                    <RelatedPhotos
                        id="photo-place-photos-heading"
                        className="lg:order-2"
                        title={place.name
                            ? (locale === "en" ? `More in ${place.name}` : `「${place.name}」のほかの写真`)
                            : (locale === "en" ? "More from this place" : "同じ場所の写真")}
                        photos={related.location}
                        locale={lang}
                        fallbackAlt={locationText
                            ? (locale === "en" ? `Photo taken in ${locationText}` : `${locationText}の写真`)
                            : undefined}
                    />

                    {/* 前後の写真（新しい順で隣接・Web だけ） */}
                    {(related.prev || related.next) && (
                        <nav className="grid grid-cols-2 gap-2 lg:order-5 lg:col-span-2 lg:gap-12" aria-label={locale === "en" ? "Adjacent photos" : "前後の写真"}>
                            {related.prev ? <AdjacentCard photo={related.prev} side="prev" locale={lang} /> : <span />}
                            {related.next && <AdjacentCard photo={related.next} side="next" locale={lang} />}
                        </nav>
                    )}
                </div>
                </>
            )}

            {/* 「登録するとできること」。ログインしていない人にだけ、頁の終わりに出す */}
            <SignUpBenefits locale={lang} className="mx-4 mt-10 lg:mx-0 lg:mt-16" />

            {reportOpen && (
                <ReportDialog
                    photoId={photo.id}
                    blockTargetId={photo.userId && photo.userId !== authUserId ? photo.userId : undefined}
                    locale={locale}
                    onClose={() => setReportOpen(false)}
                    openerRef={reportBtnRef}
                />
            )}
            </main>
            {viewerOpen && (
                <PhotoViewer
                    images={images}
                    index={shown}
                    onIndexChange={setShown}
                    altFor={(i) => (i === 0 ? altText : `${altText}（${i + 1}/${images.length}）`)}
                    title={titleText || fallbackHeading}
                    liked={isFav}
                    likeCount={likeCount}
                    likePending={likePending}
                    onToggleLike={handleLike}
                    onClose={() => setViewerOpen(false)}
                    restoreRef={heroButtonRef}
                    locale={locale === "en" ? "en" : "ja"}
                />
            )}
        </>
    );
}
