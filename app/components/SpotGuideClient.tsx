"use client";

import { SpotWantsLine } from "./SpotWants";
import React from "react";
import Link from "next/link";
import type { Spot } from "@/lib/data/spots";
import type { Photo } from "@/lib/data/photos";
import type { SpotSample } from "@/lib/data/spotSamples";
import { spotPageAliases } from "@/lib/data/spotAliases";
import { showsField, sourcesFor, needsVisibleCredit, usesMapHero, isVerified, isPublished, hasAiCheck } from "@/lib/utils/spotGuide";
import { useLocale } from "@/app/i18n/context";
import { ROUTES } from "@/lib/routes";
import { OVERSEAS_SLUG } from "@/lib/data/prefectures";
import { MapIcon, ArrowUpOnSquareIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { useToast } from "@/lib/hooks/useToast";
import { shareUrl } from "@/lib/utils/share";
import type { PhotoCreator } from "@/lib/utils/photoCreators";
import SpotRows, { type SpotRow } from "./SpotRows";
import { CARD, ROW_TALL, ROW_ICON_BOX, ROW_ICON, ROW_TITLE, ROW_SUB, ROW_CHEVRON } from "./rowStyles";
import SaveSpotButton, { TILE, TILE_OFF, TILE_TEXT, TILE_ICON, TILE_MIN_H } from "./SaveSpotButton";
import { spotUploadHref } from "@/lib/utils/spotUpload";
import SpotNext, { NEARBY_SECTION_ID } from "./SpotNext";
import SpotPhotosSection from "./SpotPhotosSection";
import GalleryGrid from "./GalleryGrid";
import SpotHero, { SampleNote } from "./SpotHero";
import { Head, NightSky, SpotLightSection, TIME_LABEL } from "./SpotGuideLight";
import type { LightCalendar } from "../../lib/utils/lightCalendar";
import { guideTimes, lightZone } from "../../lib/utils/spotLight";
import { skyLead, type SpotSky } from "../../lib/utils/spotSky";
import type { SpotVisitFactsView } from "@/lib/data/spotVisitFactsCore";
import { VisitAccessRows, VisitHoursFees, VisitPhotoRules, VisitSeasons } from "./SpotVisitFacts";


/**
 * **公式撮影地ガイドの画面**（`/spots/<slug>`）。
 *
 * ## この画面の完成条件
 *
 * owner:「**ユーザーの投稿が0枚でも、その撮影地について十分な情報を得られ、
 * 実際に行って撮影したくなるページ**」。
 *
 * だから**ユーザー投稿に触れるのは1つの節だけ**（「みんなの写真」・`SpotPhotosSection`）。
 * 上の写真（代表写真と作例・`SpotHero`）・魅力・撮影ガイド・アクセス・地図は、投稿が0枚でも出る。
 * 空になるのはその1節だけで、**ページ全体が寂しくならない**。
 *
 * ## 頁の並び（2026-12-02 判断・owner「Web の観光スポットの頁は推奨で」・案の模型の「4 Web の観光スポットの頁」）
 *
 *     上の写真（横に送れる列・1 / N）→ 出典 → 名前 → 行動の札（44）→ 説明 → みんなの写真 → 次へ（一覧・アプリ）
 *     → 本文の2段組（光の時刻 → 魅力 → 見頃 → 撮影ガイド → 撮影の決まり → 星空の暦 ｜ 右の柱）
 *
 * 光・星空の節は `SpotGuideLight.tsx` に分けた（1ファイルが 1,100 行を超えていた）
 *
 * ## 出さない判断は `lib/utils/spotGuide.ts` が持つ
 *
 * 「出典が無ければ出さない」「代表写真の権利が確認できていなければ出さない」は
 * **この画面には書かない**——同じ判断が2か所にあると、片方だけ直したときに
 * 静かにずれる（このリポジトリが何度も踏んでいる形）。
 *
 * ## 「行きたい場所に保存」は本物（ダミーではない）
 *
 * owner:「**保存機能が正しく実装されていない段階ではダミーボタンを表示しない**」。
 * だから置くまで出さなかった。いまは**実際に `spots#<uid>` へ入る**。
 *
 * **API は1行も変えていない。** サーバーが受けるのは「`#` を含まない
 * 200バイト以内の文字列」だけで、公式スポットは `SPOT-<slug>` という鍵で
 * 同じ一覧に入る（`lib/utils/savedSpotKey.ts` がその形を1か所で持つ）。
 * 既存の保存（撮影地のスラッグそのまま）は**1件も消えない・触らない**。
 */
type Props = {
    spot: Spot;
    /** そのスポットの公開写真（本人が選んだ `spotId` と、自動の結び・`SpotGuidePage` の `photosForSpot`） */
    photos: Photo[];
    /**
     * 写真を載せた人（枚数の多い順・`photoCreators`）。グリッドの下にプロフィールへのリンクで出す
     * （2026-11-11 判断 journey.photo-ios#525。最初の HTML の `<a href>` でプロフィールへ結ぶ）
     */
    creators?: PhotoCreator[];
    /** 自動で結んだ写真を含むか（節の下に小さく断る・2026-10-31 journey.photo-ios#425） */
    autoNote?: boolean;
    /**
     * 近くの観光スポット（手で選んだものを先に、残りを座標で近い順に・距離つき・`nearbySpotsForSpot`・2026-12-16）。
     * 公開済みのものだけ
     */
    nearby: SpotRow[];
    /**
     * この近くで撮られた写真（スポットの座標から 5km の内・「みんなの写真」と重ねない・`photosNearPoint`・2026-12-16）。
     * 開くだけ（保存・ダウンロードの道は作らない）
     */
    nearPhotos?: Photo[];
    /** 同じ場所を指す集約ページ（あれば）。無ければ `null` */
    locationPath: string | null;
    /** 属する県（海外は一括）。パンくずと「すべて見る」の行き先。引けなければ `null` */
    area?: { slug: string; name: string; nameEn: string } | null;
    /**
     * 同じ県（海外は同じ国）のほかのスポット（人が確かめたものだけ・近い順）。
     * 「近くの観光スポット」に出したものは除いてある（重ねない）
     */
    sameArea?: { label: string; spots: SpotRow[] } | null;
    /** このページの URL（canonical と同じ形・サーバーが組む）。「シェア」で配る */
    pageUrl?: string;
    /**
     * 光の時刻の節の月別の表（サーバーが計算した文字だけ・`lib/utils/lightCalendar.ts`）。
     * 座標が無い・時刻帯が引けない場所は `null`（節ごと出さない）
     */
    light?: LightCalendar | null;
    /**
     * 座標から計算した方角の振れ幅・天の川・新月（サーバーが計算した値だけ・`lib/utils/spotSky.ts`・2026-10-11）。
     * 座標が無い・時刻帯が引けない場所は `null`（節ごと出さない）
     */
    sky?: SpotSky | null;
    /**
     * 作例（Wikimedia Commons の自由に使える写真・最大6枚・`lib/data/spotSamples.ts`）。上の写真の列に入る（`SpotHero`）。
     * どれも作者・ライセンス・出典を持つ（持たない1枚はサーバー側で落としてある）
     */
    samples?: SpotSample[];
    /**
     * このスポットが載っている切り口の頁（国・テーマ・季節・2026-10-11）。
     * サーバーが `topicLinksForSpot` で解いた**リンクだけ**（頁が在るものだけ）
     */
    topics?: Array<{ href: string; label: string; labelEn?: string; count: number }>;
    /**
     * 海外のスポットの国の頁（`spotCountryRef`・2026-10-11）。パンくずの「海外」の後ろと、
     * 「すべて見る」の行き先（海外の区画は国の一覧になり、スポットは国の頁に並ぶ）
     */
    country?: { href: string; name: string; nameEn: string } | null;
    /**
     * 行く前に知りたい事実（見頃・アクセス・時間と料金・撮影の決まり）。**行ごとに出典つき**で、
     * 出典の揃わない行は落とした後の値（`visitFactsFor`）。無ければ段を出さない（札 #527 の案 2・2026-11-11）
     */
    visit?: SpotVisitFactsView | null;
};

// 一覧の1行と、ほかのスポットの一覧は `SpotRows.tsx`（写真ページの「近くの撮影スポット」と共用・2026-10-22）

const SEASON_LABEL: Record<string, string> = {
    spring: "春", summer: "夏", autumn: "秋", winter: "冬",
};
/** 出典の1行。**変わりやすい情報には必ず付く** */
function Sources({ spot, field }: { spot: Spot; field: string }) {
    const list = sourcesFor(spot, field);
    if (!list.length) return null;
    return (
        <p className="m-0 mt-2 text-white/50" style={{ fontSize: "12px", lineHeight: "16px" }}>
            出典:{" "}
            {list.map((s, i) => (
                <React.Fragment key={s.url}>
                    {i > 0 && " / "}
                    <a href={s.url} target="_blank" rel="noopener noreferrer"
                       className="underline decoration-white/30 underline-offset-2 hover:text-white/80">
                        {s.title || new URL(s.url).host}
                    </a>
                    <span>（{s.checkedAt} 確認）</span>
                </React.Fragment>
            ))}
        </p>
    );
}

/** 集合に足す。新しいものが無ければ前の集合をそのまま返す（描き直しを起こさない） */
export function addNew(prev: ReadonlySet<string>, items: readonly string[]): ReadonlySet<string> {
    const fresh = items.filter((x) => !prev.has(x));
    return fresh.length === 0 ? prev : new Set([...prev, ...fresh]);
}

/** パンくずのリンク。**高さ 44px の押せる面**（以前は字の高さ約15px・2026-11-09 入口の案C） */
const CRUMB = "inline-flex min-h-[44px] items-center hover:text-white/90";

export default function SpotGuideClient({ spot, photos, creators = [], autoNote = false, nearby, nearPhotos = [], locationPath, area = null, sameArea = null, pageUrl, light = null, sky = null, samples = [], topics = [], country = null, visit = null }: Props) {
    const { locale } = useLocale();
    const { showToast } = useToast();
    const isJa = locale !== "en";
    /**
     * 投稿画面から戻ってきたか（`?posted=1`・`app/user/upload/page.tsx` が付ける）。
     * 静的なページなので**水和のあとに URL を読む**（最初の描画をサーバーと揃える）。
     * 読んだら URL から外す——再読込や共有で「投稿しました」が出続けないように
     */
    const [justPosted, setJustPosted] = React.useState(false);
    React.useEffect(() => {
        try {
            const url = new URL(window.location.href);
            if (url.searchParams.get("posted") !== "1") return;
            setJustPosted(true);
            url.searchParams.delete("posted");
            window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
        } catch { /* ignore */ }
    }, []);
    const mapHero = usesMapHero(spot);
    // 上の写真の列で読めずに外した作例（頁の最後の「作例について」から外す）
    const [goneSamples, setGoneSamples] = React.useState<ReadonlySet<string>>(() => new Set());
    /**
     * 投稿の行き先。**スポットを運ぶのは公開済みの場所だけ**——投稿画面が読む本文 JSON
     * （`/app/data/spots/<slug>.json`）は公開済みの分しか書き出さない（`toSpotBody`）。
     * 下書きの画面（`BUILD_DRAFT_SPOTS` を戻したとき）から運ぶと、毎回「読み込めません
     * でした」になる
     */
    const uploadHref = isPublished(spot) ? spotUploadHref(spot.slug) : ROUTES.UPLOAD;
    const cover = spot.coverImage;
    // **公開済みか**（人の確認か AI 照合）。false のあいだは「下書き（運営未確認）」の
    // 帯を出し、公式サイトのリンクを「未確認」と名乗らせる
    const verified = isPublished(spot);
    // **「運営が確かめた」と書けるのは人が確かめた行だけ**（AI 照合は出典を書く）
    const humanChecked = isVerified(spot);
    const aiChecked = !humanChecked && hasAiCheck(spot) ? spot.aiCheck : undefined;
    const region = [spot.region?.prefecture, spot.region?.city].filter(Boolean).join(" ");
    // 光の時刻の節を出す場所か（座標と国・台帳の時刻帯だけで決まる）。出すときは朝・夕の時間帯の文をそちらへ移す
    const lightTz = lightZone(spot.coords, spot.region?.country, spot.timeZone);
    const guideTimeList = guideTimes(spot.timeOfDayGuide ?? [], lightTz !== null);
    // 撮影ガイドの頭の1〜2文（計算の要約・2026-10-11）。**季節・時間帯の案内が台帳にある行はそちらが主役**なので出さない
    const guideLead = sky && (spot.seasonalGuide ?? []).length === 0 && (spot.timeOfDayGuide ?? []).length === 0
        ? skyLead(sky, isJa) : "";
    // 事実の段の見出し（ほかの段と同じ `Head`）
    const headOf = (id: string, title: string) => <Head id={id}>{title}</Head>;
    const aliases = spotPageAliases(spot);
    // 公式の頁から読んだアクセスを出すか。**人が確かめたアクセス・駐車場を出す行では出さない**（二つの言い方を並べない）
    const visitAccess = Boolean(visit && (visit.access || visit.parking)
        && !(showsField(spot, "access") && spot.access) && !(showsField(spot, "parking") && spot.parking?.note));
    const mapHref = spot.coords ? `${ROUTES.MAP}#14/${spot.coords.lat}/${spot.coords.lng}` : ROUTES.MAP;
    // 見出しの下は地域と種類だけ（模型どおり）。2026-12-02 判断: 写真の数は「みんなの写真」の見出しが、作例の数は上の写真の
    // 「1 / 2」が言う（以前はここに「N枚の写真」「作例N枚」を出していて、読めない作例も数えていた）
    const subtitleParts = region ? [region] : [];

    // 「シェア」: 共有シートが使えなければリンクをコピー（`SpotPageClient` と同じ扱い）。
    // 配るのは**サーバーが組んだ canonical**（`window.location` だとクエリが付いたまま配られる）
    const handleShare = async () => {
        const url = pageUrl ?? (typeof window === "undefined" ? "" : window.location.href.split(/[?#]/)[0]);
        const result = await shareUrl(url, spot.name, region || undefined, "spot");
        if (result === "copied") {
            showToast(isJa ? "リンクをクリップボードにコピーしました" : "Link copied to clipboard!", "success");
        } else if (result === "failed") {
            showToast(isJa ? "共有できませんでした" : "Could not share", "error");
        }
    };

    /* 公式サイト（iOS と同じく本文の後ろ・行動の3つには入れない） */
    const officialSite = spot.officialWebsiteUrl ? (
        <div className="pt-6">
            {/* 下書きの URL は誰も開いていない。**未確認と名乗り、検索エンジンにも
                推さない（nofollow）**——1,103 ドメインへ「公式」と名指しして渡さない */}
            <a href={spot.officialWebsiteUrl} target="_blank"
               rel={verified ? "noopener noreferrer" : "noopener noreferrer nofollow"}
               className="inline-flex items-center rounded-full bg-surface ring-1 ring-line text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
               style={{ fontSize: "14px", padding: "10px 18px", minHeight: "44px" }}>
                {verified
                    ? (isJa ? "公式サイト" : "Official site")
                    : (isJa ? "公式サイト（未確認のリンク）" : "Official site (unchecked link)")}
                {" "}<span aria-hidden="true" className="ml-1">↗</span>
            </a>
        </div>
    ) : null;

    return (
        <main className="min-h-screen text-white bg-bg">
            {/* ── 1. 上の写真（代表写真と作例を横に送れる列・2026-12-02 判断・`SpotHero`）───────────
                代表写真が無く作例も無ければ、名前と地域を主役にした地図の形（owner「無関係な写真で埋めない」）。
                🔴 PC は 12:5・上限 min(62vh, 520px)（スマホの形を横に引き伸ばさない・owner）。出典は写真の箱の下 */}
            <SpotHero spot={spot} region={region} isJa={isJa} samples={samples}
                      cover={mapHero ? undefined : cover} showCoverCredit={!mapHero && needsVisibleCredit(spot)}
                      onSamplesGone={(urls) => setGoneSamples((prev) => addNew(prev, urls))} />

            <div className="mx-auto w-full max-w-5xl lg:max-w-6xl px-4 sm:px-6 md:px-8 pb-10">
                {/* ── 2. 基本情報 ─────────────────────────────── */}
                <header className="pt-2 pb-4">
                    {/* パンくず（構造化データの `BreadcrumbList` と同じ段）。
                        県の段は区画のページが在るときだけ */}
                    <nav aria-label={isJa ? "パンくずリスト" : "Breadcrumb"} className="mb-0 flex flex-wrap items-center text-white/60"
                         style={{ fontSize: "12px", lineHeight: "18px" }}>
                        <Link href="/" prefetch={false} className={CRUMB}>{isJa ? "ホーム" : "Home"}</Link>
                        <span className="mx-1.5" aria-hidden>/</span>
                        <Link href={ROUTES.SPOTS} prefetch={false} className={CRUMB}>{isJa ? "観光スポット" : "Photo spots"}</Link>
                        {area && (
                            <>
                                <span className="mx-1.5" aria-hidden>/</span>
                                <Link href={ROUTES.SPOT_AREA(area.slug)} prefetch={false} className={CRUMB}>
                                    {isJa ? area.name : area.nameEn}
                                </Link>
                            </>
                        )}
                        {country && (
                            <>
                                <span className="mx-1.5" aria-hidden>/</span>
                                <Link href={country.href} prefetch={false} className={CRUMB}>
                                    {isJa ? country.name : country.nameEn}
                                </Link>
                            </>
                        )}
                    </nav>
                    {/* 小見出し（iOS の `SpotScreen.eyebrow`・等幅11・字間1.5・大文字）。
                        🔴 **下書きを「撮影スポット」と名乗らない**——真鍮ではなく薄い色で「下書き・未確認」 */}
                    {/* 公開の回は読み上げから外す（すぐ上のパンくずが同じ「撮影スポット」を読む）。
                        「下書き・未確認」は意味を持つので読ませる */}
                    <p aria-hidden={verified ? true : undefined}
                       className={`m-0 mb-1.5 eyebrow ${verified ? "text-accent" : "text-white/60"}`}>
                        {verified ? (isJa ? "観光スポット" : "Photo spot") : (isJa ? "下書き（未確認）" : "Draft (unreviewed)")}
                    </p>
                    {/* 題は明朝 36（どの幅でも同じ＝PC の幅の決まり W2）。2026-12-02 判断: 案の模型の寸法（以前は 32） */}
                    <h1 className="m-0 font-serif font-bold text-white wrap-anywhere"
                        style={{ fontSize: "36px", lineHeight: "1.3" }}>
                        {spot.name}
                    </h1>
                    {/* みんなの「行きたい」（2026-11-11・撮影スポットを払うの②）。今月の数が10以上のときだけ */}
                    {verified && <SpotWantsLine slug={spot.slug} />}
                    {(spot.reading || spot.nameEn) && (
                        <p className="m-0 mt-1 text-white/60" style={{ fontSize: "14px", lineHeight: "20px" }}>
                            {[spot.reading, spot.nameEn].filter(Boolean).map((x, i) => (
                                <span key={i} className={i > 0 ? "ml-2" : undefined}>{x}</span>
                            ))}
                        </p>
                    )}
                    {(subtitleParts.length > 0 || spot.category) && (
                        <p className="m-0 mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-white/70"
                           style={{ fontSize: "14px", lineHeight: "20px" }}>
                            {subtitleParts.map((x, i) => <span key={i} data-testid="spot-subtitle-part">{x}</span>)}
                            {spot.category && (
                                <span className="inline-flex items-center h-[26px] px-2.5 rounded-full bg-chip ring-1 ring-inset ring-line text-chip-text"
                                      style={{ fontSize: "12px" }}>{spot.category}</span>
                            )}
                        </p>
                    )}
                    {/* 🔴 **下書き（運営未確認）の帯。** 2026-09-24 の台帳は AI が1日で書き、
                        誰も確かめていないのに「確認済み」を名乗っていた。人が確かめて
                        `published` に上げるまで、読む人にそう伝える（文字と rel だけ。
                        色・部品・余白は変えない） */}
                    {!verified && (
                        <p role="note" className="m-0 mt-3 text-white/60" style={{ fontSize: "12px", lineHeight: "18px" }}>
                            {isJa
                                ? "下書き（運営未確認）：この内容は運営がまだ公式サイトや現地で確かめていません。行く前に公式サイトで確認してください。"
                                : "Draft — not checked by us yet. We have not verified this against the official site or on location. Please check the official site before you go."}
                            {spot.draftedAt && (isJa ? ` 下書き作成: ${spot.draftedAt}` : ` Drafted: ${spot.draftedAt}`)}
                        </p>
                    )}
                </header>

                {/* ── 3. 主な操作（行きたい・地図で見る・シェア）──────
                    **横に3等分・高さ 44・角 12・印を字の左**（2026-12-02 判断・`SaveSpotButton` の `TILE`）。
                    「行きたい」は**本物**（`spots#<uid>` に入る・上の注記）で、旗の印は真鍮。部品は撮影地ページと同じ
                    `SaveSpotButton`（形だけ `tile`）——同じ3状態の扱いを2つ作らない。
                    「地図で見る」は Web ではサイトの撮影地マップなので英語は Map（端末の地図アプリとは名乗らない）。
                    **格子で3等分**（`flex-1` だと包んだ側だけ狭くなる）。PC は 36rem で止める（スマホの形を横に引き伸ばさない） */}
                <div className="grid grid-cols-3 gap-2 max-w-xl" data-testid="spot-actions">
                    <SaveSpotButton slug={spot.slug} name={spot.name} locale={isJa ? "ja" : "en"} kind="spot" variant="tile"
                        image={cover?.src} place={region || undefined} />
                    <Link href={mapHref} prefetch={false}
                          className={`${TILE} ${TILE_OFF} min-w-0`}
                          style={{ minHeight: TILE_MIN_H, touchAction: "manipulation" }}>
                        <MapIcon className={TILE_ICON} aria-hidden />
                        <span className={TILE_TEXT}>{isJa ? "地図で見る" : "Map"}</span>
                    </Link>
                    <button type="button" onClick={handleShare}
                            className={`${TILE} ${TILE_OFF} min-w-0`}
                            style={{ minHeight: TILE_MIN_H, touchAction: "manipulation" }}>
                        <ArrowUpOnSquareIcon className={TILE_ICON} aria-hidden />
                        <span className={TILE_TEXT}>{isJa ? "シェア" : "Share"}</span>
                    </button>
                </div>

                {/* 説明（模型どおり行動の札の下・17）。h1 の近くに置く本文で、検索の説明と同じ事実 */}
                {spot.summary && (
                    <p className="m-0 mt-4 text-white/95" style={{ fontSize: "17px", lineHeight: "1.45" }} data-testid="spot-summary">
                        {spot.summary}
                    </p>
                )}

                {/* ── 3a. みんなの写真（説明のすぐ下・写真の数によらず同じ場所・2026-12-02 判断）── */}
                <div className="pb-6 border-b border-line">
                    <SpotPhotosSection photos={photos} creators={creators} autoNote={autoNote} uploadHref={uploadHref}
                                       justPosted={justPosted} locale={locale} />
                </div>

                {/* ── 3b. 次へ（2026-11-09・入口の案C）──────
                    県・近く・季節の一覧への文字リンクとアプリの札。元の置き場（右の柱）から移した＝リンクは増えない（`SpotNext.tsx`） */}
                <SpotNext
                    isJa={isJa}
                    slug={spot.slug}
                    hasSamples={samples.length > 0}
                    list={country ? { href: country.href, name: country.name, nameEn: country.nameEn } : area ? { href: ROUTES.SPOT_AREA(area.slug), name: area.name, nameEn: area.nameEn } : null}
                    hasNearby={nearby.length > 0}
                    topics={topics}
                />

                {/* PC は2段組。スマホは1列（スマホを横に引き伸ばさない） */}
                <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] lg:gap-10 lg:items-start">
                    <div className="min-w-0">
                        {/* ── 光の時刻（その日の時刻と月別の表を1つの節に・2026-12-02 判断・`SpotGuideLight`）── */}
                        <SpotLightSection spot={spot} zone={lightTz} light={light} sky={sky} isJa={isJa}
                            todayPref={light && area && spot.region?.country === "日本" && area.slug !== OVERSEAS_SLUG ? area : null} />

                        {/* ── 4. この場所の魅力 ───────────────── */}
                        {(spot.description || (spot.highlights ?? []).length > 0 || aliases.length > 0) && (
                            <section className="pt-6" aria-labelledby="spot-charm">
                                <Head id="spot-charm" eyebrow={isJa ? "概要" : "ABOUT"}>{isJa ? "この観光スポットの魅力" : "What makes it special"}</Head>
                                {spot.description && (
                                    <p className="m-0 mb-3 text-white/85" style={{ fontSize: "15px", lineHeight: "26px" }}>
                                        {spot.description}
                                    </p>
                                )}
                                {(spot.highlights ?? []).length > 0 && (
                                    <ul className="m-0 p-0 flex flex-col gap-2" style={{ listStyle: "none" }}>
                                        {spot.highlights!.map((h) => (
                                            <li key={h} className="flex gap-2 text-white/85"
                                                style={{ fontSize: "15px", lineHeight: "24px" }}>
                                                <span aria-hidden="true" className="text-accent flex-shrink-0">—</span>
                                                <span>{h}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                {/* ほかの呼び名、関連する言葉（2026-12-15・`spotPageAliases`）。台帳の別名の約7割が頁に無く、
                                    「清水の舞台」「千本鳥居」のようなふつうの言葉で調べても頁に当たらなかった。
                                    別名だけでなく中の名所や関連する言葉も混ざるので「別名」とは名乗らない */}
                                {aliases.length > 0 && (
                                    <p className="m-0 mt-3 text-white/60" style={{ fontSize: "14px", lineHeight: "22px" }}
                                       data-testid="spot-aliases">
                                        {isJa ? "ほかの呼び名、関連する言葉：" : "Other names and related terms: "}
                                        <span className="text-white/85">{aliases.join(isJa ? "、" : ", ")}</span>
                                    </p>
                                )}
                            </section>
                        )}

                        {/* ── 見頃（公式の頁の事実・出典つき）── 撮影ガイド（運営のアドバイス）の前 */}
                        {visit && <VisitSeasons facts={visit} isJa={isJa} head={headOf} />}

                        {/* ── 5. 撮影ガイド ──────────────────
                            **事実ではなく運営のアドバイス**なので、出典は求めない
                            （代わりに「撮影ガイド」という見出しで事実と分ける） */}
                        {(guideLead
                            || (spot.seasonalGuide ?? []).length > 0
                            || guideTimeList.length > 0
                            || (spot.compositionTips ?? []).length > 0
                            || showsField(spot, "safetyNotes")) && (
                            <section className="pt-8" aria-labelledby="spot-guide">
                                <Head id="spot-guide" eyebrow={isJa ? "撮り方" : "GUIDE"}>{isJa ? "撮影ガイド" : "Shooting guide"}</Head>

                                {guideLead && (
                                    <p className="m-0 mb-5 text-white/85" style={{ fontSize: "15px", lineHeight: "24px" }} data-testid="spot-guide-lead">
                                        {guideLead}
                                    </p>
                                )}

                                {(spot.seasonalGuide ?? []).length > 0 && (
                                    <div className="mb-5">
                                        <p className="m-0 mb-2 text-white/60" style={{ fontSize: "12px" }}>
                                            {isJa ? "季節ごとの景色" : "By season"}
                                        </p>
                                        <ul className="m-0 p-0 flex flex-col gap-2" style={{ listStyle: "none" }}>
                                            {spot.seasonalGuide!.map((s) => (
                                                <li key={s.season} className="flex gap-2.5">
                                                    <span className="flex-shrink-0 inline-flex items-center justify-center rounded-full bg-chip text-chip-text"
                                                          style={{ fontSize: "12px", padding: "2px 10px", height: "22px" }}>
                                                        {SEASON_LABEL[s.season] ?? s.season}
                                                    </span>
                                                    <span className="text-white/85" style={{ fontSize: "15px", lineHeight: "24px" }}>{s.text}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                                {guideTimeList.length > 0 && (
                                    <div className="mb-5">
                                        <p className="m-0 mb-2 text-white/60" style={{ fontSize: "12px" }}>
                                            {isJa ? "時間帯" : "By time of day"}
                                        </p>
                                        <ul className="m-0 p-0 flex flex-col gap-2" style={{ listStyle: "none" }}>
                                            {guideTimeList.map((t) => (
                                                <li key={t.time} className="flex gap-2.5">
                                                    <span className="flex-shrink-0 inline-flex items-center justify-center rounded-full bg-chip text-chip-text"
                                                          style={{ fontSize: "12px", padding: "2px 10px", height: "22px" }}>
                                                        {TIME_LABEL[t.time] ?? t.time}
                                                    </span>
                                                    <span className="text-white/85" style={{ fontSize: "15px", lineHeight: "24px" }}>{t.text}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                                {(spot.compositionTips ?? []).length > 0 && (
                                    <div className="mb-5">
                                        <p className="m-0 mb-2 text-white/60" style={{ fontSize: "12px" }}>
                                            {isJa ? "構図のヒント" : "Composition"}
                                        </p>
                                        <ul className="m-0 p-0 flex flex-col gap-1.5" style={{ listStyle: "none" }}>
                                            {spot.compositionTips!.map((c) => (
                                                <li key={c} className="text-white/85" style={{ fontSize: "15px", lineHeight: "24px" }}>・{c}</li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                                {/* ⚠️ 注意事項は**出典が無ければ出さない**（`showsField`）。
                                    立入禁止・撮影制限を推測で書くと、人が入ってはいけない所へ入る */}
                                {showsField(spot, "safetyNotes") && (spot.safetyNotes ?? []).length > 0 && (
                                    <div className="rounded-xl bg-surface ring-1 ring-line p-3.5">
                                        <p className="m-0 mb-1.5 text-white font-semibold" style={{ fontSize: "13px" }}>
                                            {isJa ? "撮影時の注意" : "Before you shoot"}
                                        </p>
                                        <ul className="m-0 p-0 flex flex-col gap-1" style={{ listStyle: "none" }}>
                                            {spot.safetyNotes!.map((n) => (
                                                <li key={n} className="text-white/85" style={{ fontSize: "13px", lineHeight: "20px" }}>・{n}</li>
                                            ))}
                                        </ul>
                                        <Sources spot={spot} field="safetyNotes" />
                                    </div>
                                )}
                            </section>
                        )}

                        {/* ── 撮影の決まり（三脚・自撮り棒・ドローン・撮影禁止の範囲）。公式の頁に書いてあることだけ ── */}
                        {visit && <VisitPhotoRules facts={visit} isJa={isJa} head={headOf} inJapan={spot.region?.country === "日本"} />}

                        {sky && <NightSky sky={sky} isJa={isJa} />}

                        {officialSite}

                        {/* 上の写真の列に混ぜた作例が、どこの誰の写真か（以前は作例の節の前書き）。出せた作例だけで書く */}
                        <SampleNote samples={samples.filter((x) => !goneSamples.has(x.sourceUrl))} isJa={isJa} />
                    </div>

                    {/* ── 右カラム（PC）＝所在地・地図・アクセス・周辺 ──────
                        **ホームの柱と同じ形**（`max-h` + `overflow-y-auto`）。
                        上だけで留めると、画面が低いときに下の節へ**永久に届かない**
                        （1280×600 で実測済み・`app/GalleryPageClient.tsx` の注記） */}
                    <aside className="pt-8 lg:pt-6 lg:sticky lg:top-[calc(var(--header-h)_+_16px)] lg:max-h-[calc(100vh_-_var(--header-h)_-_var(--bottom-bar-h,84px)_-_32px)] lg:overflow-y-auto">
                        {/* ── 6. アクセス ── */}
                        {(showsField(spot, "access") || showsField(spot, "parking") || spot.address || visitAccess) && (
                            <section className="mb-7" aria-labelledby="spot-access">
                                <Head id="spot-access">{isJa ? "アクセス" : "Getting there"}</Head>
                                {spot.address && (
                                    <p className="m-0 mb-2 text-white/75" style={{ fontSize: "13px", lineHeight: "20px" }}>
                                        {spot.address}
                                    </p>
                                )}
                                {showsField(spot, "access") && spot.access && (
                                    <dl className="m-0">
                                        {spot.access.transit && (
                                            <>
                                                <dt className="text-white/55" style={{ fontSize: "12px" }}>{isJa ? "公共交通機関" : "Transit"}</dt>
                                                <dd className="m-0 mb-2 text-white/85" style={{ fontSize: "13px", lineHeight: "20px" }}>{spot.access.transit}</dd>
                                            </>
                                        )}
                                        {spot.access.car && (
                                            <>
                                                <dt className="text-white/55" style={{ fontSize: "12px" }}>{isJa ? "車" : "By car"}</dt>
                                                <dd className="m-0 mb-2 text-white/85" style={{ fontSize: "13px", lineHeight: "20px" }}>{spot.access.car}</dd>
                                            </>
                                        )}
                                        {spot.access.walk && (
                                            <>
                                                <dt className="text-white/55" style={{ fontSize: "12px" }}>{isJa ? "徒歩" : "On foot"}</dt>
                                                <dd className="m-0 mb-2 text-white/85" style={{ fontSize: "13px", lineHeight: "20px" }}>{spot.access.walk}</dd>
                                            </>
                                        )}
                                    </dl>
                                )}
                                {showsField(spot, "access") && <Sources spot={spot} field="access" />}
                                {showsField(spot, "parking") && spot.parking?.note && (
                                    <div className="mt-3">
                                        <p className="m-0 text-white/55" style={{ fontSize: "12px" }}>{isJa ? "駐車場" : "Parking"}</p>
                                        <p className="m-0 text-white/85" style={{ fontSize: "13px", lineHeight: "20px" }}>{spot.parking.note}</p>
                                        <Sources spot={spot} field="parking" />
                                    </div>
                                )}
                                {/* 公式の頁から読んだ行き方・駐車場（AI 照合・行ごとの出典）。人が確かめたアクセスがあればそちらだけ */}
                                {visitAccess && <VisitAccessRows facts={visit!} isJa={isJa} />}
                            </section>
                        )}

                        {/* ── 開いている時間と料金（公式の頁の事実・出典つき）── */}
                        {visit && <VisitHoursFees facts={visit} isJa={isJa} head={headOf} />}

                        {/* ── 8. 地図（座標があるときだけ）── */}
                        {spot.coords && (
                            <section className="mb-7" aria-labelledby="spot-map">
                                <Head id="spot-map">{isJa ? "地図" : "Map"}</Head>
                                {/* 札の行（`rowStyles` の二行の行 64・印 → 題 → 副 → ›・2026-10-31 束 2）。以前は文字だけの札 */}
                                <Link href={mapHref} prefetch={false} className={`${ROW_TALL} ${CARD}`} data-testid="spot-map-row">
                                    <span className={ROW_ICON_BOX}><MapIcon className={ROW_ICON} aria-hidden /></span>
                                    <span className="min-w-0 flex-1 py-2">
                                        <span className={ROW_TITLE}>{isJa ? "撮影地マップでこの観光スポットを開く" : "Open on the map"}</span>
                                        {/* **正確な GPS は出さない。** 台帳の座標は約1km に丸めてある */}
                                        <span className={ROW_SUB}>{isJa ? "位置はおおよそです（約1km）" : "Approximate location (~1km)"}</span>
                                    </span>
                                    <ChevronRightIcon className={ROW_CHEVRON} aria-hidden />
                                </Link>
                            </section>
                        )}

                        {/* ── 9. 近くの観光スポット（公開済みのみ・距離つき・2026-12-16 案5「近くでつなぐ」）──
                            手で選んだものを先に、残りを座標で近い順に（県の境は見ない）。見出しは関係を名乗らない */}
                        {nearby.length > 0 && (
                            <section className="mb-7" aria-labelledby="spot-nearby">
                                <Head id={NEARBY_SECTION_ID}>{isJa ? "近くの観光スポット" : "Nearby spots"}</Head>
                                <SpotRows rows={nearby} isJa={isJa} />
                            </section>
                        )}

                        {/* ── 9b. この近くで撮られた写真（2026-12-16 同じ案）──
                            このスポットに結ばれていない、近くの公開の写真。**距離は出さない**（写真の場所を細かく割り出させない）。
                            開くだけ（`GalleryGrid`・保存の道は作らない・CLAUDE.md「他人の写真は、その人のもの」） */}
                        {nearPhotos.length > 0 && (
                            <section className="mb-7" aria-labelledby="spot-near-photos" data-testid="spot-near-photos">
                                <Head id="spot-near-photos">{isJa ? "この近くで撮られた写真" : "Photos taken nearby"}</Head>
                                <GalleryGrid photos={nearPhotos} locale={locale} sizes="(min-width:1024px) 110px, 33vw"
                                             columnsClassName="grid-cols-3" priorityCount={0} />
                            </section>
                        )}

                        {/* ── 10. 同じ県のほかのスポット（人が確かめたものだけ）──
                            「近くの観光スポット」に出したものは除く。見出しは関係を名乗らない */}
                        {sameArea && sameArea.spots.length > 0 && (
                            <section className="mb-7" aria-labelledby="spot-same-area">
                                <Head id="spot-same-area">{isJa ? `${sameArea.label}の観光スポット`
                                    // 英語の国名は台帳に無い（海外の区画名 Outside Japan では中身と合わない）
                                    : spot.region?.country === "日本" && area ? `More spots in ${area.nameEn}` : "More photo spots"}</Head>
                                <SpotRows rows={sameArea.spots} isJa={isJa} />
                            </section>
                        )}

                        {/* ── 11. このスポットが載っている一覧（国・テーマ・季節）は「次へ」（`SpotNext`）へ移した（2026-11-09）── */}

                        {/* 集約ページへの導線（**`/location/*` は維持**。役割が違う） */}
                        {locationPath && (
                            <Link href={locationPath} prefetch={false}
                                  className="inline-flex items-center text-white/60 hover:text-white transition-colors"
                                  style={{ fontSize: "12px" }}>
                                {isJa ? "この地域の写真をまとめて見る" : "See photos from this area"} <span aria-hidden="true" className="ml-1">›</span>
                            </Link>
                        )}

                        {/* **人が確かめたときだけ。** 以前は台帳の日付をそのまま描き、
                            AI が書いた日が「情報の最終確認」として全ページに出ていた */}
                        {humanChecked && spot.verifiedAt && (
                            <p className="m-0 mt-5 text-white/60" style={{ fontSize: "12px" }}>
                                {isJa ? `情報の最終確認: ${spot.verifiedAt}（運営）` : `Last checked: ${spot.verifiedAt} (by our team)`}
                            </p>
                        )}
                        {/* **AI 照合の行は出典を書く**（owner の委任・2026-09-26）。
                            「運営が確かめた」とは名乗らない */}
                        {aiChecked && (
                            <p className="m-0 mt-5 text-white/60" style={{ fontSize: "12px", lineHeight: "17px" }}>
                                {isJa ? "出典: " : "Source: "}
                                {aiChecked.sources.map((s, i) => (
                                    <React.Fragment key={s.url}>
                                        {i > 0 && "、"}
                                        <a href={s.url} target="_blank" rel="noopener noreferrer"
                                           className="underline underline-offset-2 hover:text-white">{s.title}</a>
                                    </React.Fragment>
                                ))}
                                {isJa ? `（AI 照合 ${aiChecked.checkedAt}）` : ` (checked by AI against the source, ${aiChecked.checkedAt})`}
                            </p>
                        )}
                    </aside>
                </div>
            </div>
        </main>
    );
}
