"use client";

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
import { ArrowTopRightOnSquareIcon, ArrowUpOnSquareIcon, ChevronDownIcon, ChevronRightIcon, ExclamationTriangleIcon, MapIcon, MapPinIcon } from "@heroicons/react/24/outline";
import { useToast } from "@/lib/hooks/useToast";
import { dropUrlParam } from "@/lib/utils/urlParam";
import { shareUrl } from "@/lib/utils/share";
import type { PhotoCreator } from "@/lib/utils/photoCreators";
import { spotUploadHref } from "@/lib/utils/spotUpload";
import { directionsUrl } from "@/lib/utils/photoTrip";
import type { SpotVisitFactsView } from "@/lib/data/spotVisitFactsCore";
import type { LightCalendar } from "../../lib/utils/lightCalendar";
import { lightZone, orderedTimes } from "../../lib/utils/spotLight";
import { skyLead, type SpotSky } from "../../lib/utils/spotSky";
import { SpotLineRows, type SpotRow } from "./SpotRows";
import SaveSpotButton from "./SaveSpotButton";
import { AreaAllLink, SpotAppCard, SpotTopics, type SpotTopic } from "./SpotNext";
import SpotPhotosSection from "./SpotPhotosSection";
import SpotHero, { SampleMonths, SampleNote } from "./SpotHero";
import { NightSky, SpotLightSection, TIME_LABEL, TIME_LABEL_EN } from "./SpotGuideLight";
import { VisitAccessRows, VisitHoursFees, VisitPhotoRules, VisitSeasons, hasHoursOrFees } from "./SpotVisitFacts";
import { AddressLine, CARD_BOX, COLS, DashList, Eyebrow, FactList, Head, LG_CARD, NumberList, PROSE, SOURCE_LINK, SeasonList, SourceLines, SubHead, TEXT_LINK, TimeList, WRAP, dayLabel } from "./SpotParts";
import { BTN_LINE } from "./buttonStyles";
import { SpotWantsLine } from "./SpotWants";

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
 * ## 頁の並び（2026-12-26・板 Spot_detail。行く人が知りたい順）
 *
 *     PC    パンくず
 *           写真（左）｜名前、場所、説明、主ボタン（右 400）
 *           魅力 → 見頃 → 撮影ガイド → 日の出と日の入り ｜ アクセス、時間と料金、地図 → 注意 → 決まり → 星空 → アプリ → 載っている一覧
 *           みんなの写真 ｜ 投稿の札
 *           近く、県の一覧（3列）→ 出典と確認日
 *     スマホ 写真 → パンくず → 名前、主ボタン、説明 → 日の出と日の入り → みんなの写真（1枚以上） → 魅力 → 見頃
 *           → アクセス → 時間と料金 → 地図 → 注意 → 決まり → 撮影ガイド → 星空 → アプリ → 写真が0枚の札
 *           → 近く、県の一覧 → 載っている一覧 → 出典と確認日（iOS の頁の順・2026-12-31）
 *     写真の無い頁の PC は、みんなの写真を説明のすぐ下に、県の一覧を右の列に、日の出と日の入りを下の段に幅いっぱいで置く
 *
 * 2つの並びは**1つの HTML を CSS で並べ替える**（スマホでは2つの列の箱を `contents` で解き、`order` で並べる）。
 * 同じ中身を2度書かない（検索にも読み上げにも1回だけ）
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
    /** 代表写真の大きい版（`SpotHero` の `coverLarge`） */
    coverLarge?: string;
    spot: Spot;
    /** そのスポットの公開写真（本人が選んだ `spotId` と、自動の結び・`SpotGuidePage`） */
    photos: Photo[];
    /**
     * 写真を載せた人（枚数の多い順・`photoCreators`）。グリッドの下にプロフィールへのリンクで出す
     * （2026-11-11 判断 journey.photo-ios#525。最初の HTML の `<a href>` でプロフィールへ結ぶ）
     */
    creators?: PhotoCreator[];
    /** 自動で結んだ写真を含むか（節の下に小さく断る・2026-10-31 journey.photo-ios#425） */
    autoNote?: boolean;
    /** 周辺スポット（台帳に登録済みで、手で選んだものだけ） */
    nearby: SpotRow[];
    /** 同じ場所を指す集約ページ（あれば）。無ければ `null` */
    locationPath: string | null;
    /** 属する県（海外は一括）。パンくずと「すべて見る」の行き先。引けなければ `null` */
    area?: { slug: string; name: string; nameEn: string } | null;
    /**
     * 同じ県（海外は同じ国）のほかのスポット（人が確かめたものだけ・近い順）。
     * **手で選んだ「近くの撮影スポット」とは別の節**で、関係があるとは名乗らない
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
    topics?: SpotTopic[];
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

/** 項目の出典（1行に1つ）。**変わりやすい情報には必ず付く** */
function Sources({ spot, field, isJa, className }: { spot: Spot; field: string; isJa: boolean; className?: string }) {
    return <SourceLines isJa={isJa} className={className}
        list={sourcesFor(spot, field).map((s) => ({ url: s.url, title: s.title || new URL(s.url).host, day: s.checkedAt }))} />;
}

/**
 * 頁全体の出典の題。Wikidata は「Wikidata「Q11622548」（座標、所在地。中黒区切り）」のように番号で入っているので、
 * 読む人に意味の無い番号を外す（リンク先は同じ）
 */
export function sourceTitle(title: string): string {
    const m = /^Wikidata「Q\d+」(?:（(.+)）)?$/.exec(title);
    if (!m) return title;
    const parts = (m[1] ?? "").split(/・/).filter(Boolean);
    return parts.length === 0 ? "Wikidata" : `Wikidata（${parts.length === 2 ? parts.join("と") : parts.join("、")}）`;
}

/**
 * 名前を句の切れ目で折る（「高屋神社 本宮（天空／の鳥居）」のように語の途中で割らない）。文は変えない。
 * 全角の括弧は左に余白を持つので、行の頭で字がそろって見えるように少し左へ寄せる
 */
export function spotNameParts(name: string): string[] {
    return name.split(/(?<= )|(?=（)/).filter(Boolean);
}
function SpotName({ name }: { name: string }) {
    const parts = spotNameParts(name);
    if (parts.length === 1) return <>{name}</>;
    return <>{parts.map((x, i) => (
        <span key={i} className="inline-block whitespace-pre-wrap" style={x.startsWith("（") ? { marginLeft: "-.45em" } : undefined}>{x}</span>
    ))}</>;
}

/** 集合に足す。新しいものが無ければ前の集合をそのまま返す（描き直しを起こさない） */
export function addNew(prev: ReadonlySet<string>, items: readonly string[]): ReadonlySet<string> {
    const fresh = items.filter((x) => !prev.has(x));
    return fresh.length === 0 ? prev : new Set([...prev, ...fresh]);
}

/** パンくずのリンク。**高さ 44px の押せる面** */
const CRUMB = "inline-flex min-h-[44px] items-center px-1 text-text-2 hover:text-white rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
/** 主ボタンの下の小さい札（経路、地図、共有）。印を上に、字を下に（iOS の「行動の札」） */
const TILE = "flex min-h-[64px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl bg-surface px-1 text-sm font-semibold text-white hover:bg-white/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] transition";
/** 線のボタン（アクセスの節の経路） */
const SUB_BTN = `${BTN_LINE} inline-flex items-center justify-center gap-2 hover:bg-white/5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] transition`;
/** アクセスの節の ID（説明の下の頁内のリンクの行き先） */
export const ACCESS_SECTION_ID = "spot-access";
/** スマホでは2つの列の箱を解いて、中の節を1列に並べ替える（`order`）。PC は列のまま上から */
const COLUMN = "contents lg:flex lg:flex-col lg:min-w-0";

export default function SpotGuideClient({ spot, coverLarge, photos, creators = [], autoNote = false, nearby, locationPath, area = null, sameArea = null, pageUrl, light = null, sky = null, samples = [], topics = [], country = null, visit = null }: Props) {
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
        if (new URLSearchParams(window.location.search).get("posted") !== "1") return;
        setJustPosted(true);
        dropUrlParam("posted");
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
    // 日の出と日の入りの節を出す場所か（座標と国・台帳の時刻帯だけで決まる）
    const lightTz = lightZone(spot.coords, spot.region?.country, spot.timeZone);
    const guideTimeList = orderedTimes(spot.timeOfDayGuide ?? []);
    // 撮影ガイドの頭の1〜2文（計算の要約・2026-10-11）。**季節・時間帯の案内が台帳にある行はそちらが主役**なので出さない
    const guideLead = sky && (spot.seasonalGuide ?? []).length === 0 && (spot.timeOfDayGuide ?? []).length === 0
        ? skyLead(sky, isJa) : "";
    const aliases = spotPageAliases(spot);
    // 公式の頁から読んだアクセスを出すか。**人が確かめたアクセス・駐車場を出す行では出さない**（二つの言い方を並べない）
    const visitAccess = Boolean(visit && (visit.access || visit.parking)
        && !(showsField(spot, "access") && spot.access) && !(showsField(spot, "parking") && spot.parking?.note));
    const mapHref = spot.coords ? `${ROUTES.MAP}#14/${spot.coords.lat}/${spot.coords.lng}` : ROUTES.MAP;
    const directionsHref = directionsUrl(spot.coords);
    // アクセスの節を出すか（説明の下の頁内のリンクと同じ条件）。経路と公式サイトもこの節に置くので、どちらかがあれば出す
    const hasAccessSection = Boolean(showsField(spot, "access") || showsField(spot, "parking") || spot.address || visitAccess
        || directionsHref || spot.officialWebsiteUrl);
    // 写真のある頁か（代表写真か、Commons などの写真）。無い頁は写真の箱を出さず、名前から始める。主ボタンの色もこれで決まる
    const hasPhotos = !mapHero && Boolean(cover) || samples.length > 0;
    // 写真があるのに1枚も読めなかった（`SpotHero` が知らせる）。画面に写真が無いので主ボタンは真鍮
    const [unreadable, setUnreadable] = React.useState(false);
    const shownSamples = samples.filter((x) => !goneSamples.has(x.sourceUrl));
    const list = country ? { href: country.href, name: country.name, nameEn: country.nameEn } : area ? { href: ROUTES.SPOT_AREA(area.slug), name: area.name, nameEn: area.nameEn } : null;

    // 「共有する」: 共有シートが使えなければリンクをコピー（`SpotPageClient` と同じ扱い）。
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

    /* ── 名前と主の操作。写真のある頁は写真の右（スマホは下）、無い頁は左の列の頭 ── */
    const title = (
        <header className="min-w-0">
            {/* **下書きを「観光スポット」と名乗らない**——真鍮ではなく薄い色で「下書き（未確認）」。
                公開の回は読み上げから外す（すぐ上のパンくずが同じ言葉を読む） */}
            {verified
                ? <Eyebrow line={false}>{isJa ? "観光スポット" : "Photo spot"}</Eyebrow>
                : <p className="m-0 eyebrow text-text-3" style={{ fontSize: "12px", lineHeight: "16px" }}>{isJa ? "下書き（未確認）" : "Draft (unreviewed)"}</p>}
            <h1 className="m-0 mt-2 font-serif text-4xl font-bold text-white wrap-anywhere [text-wrap:balance] [word-break:auto-phrase] lg:mt-3 lg:text-[40px] lg:leading-[48px]">
                <SpotName name={spot.name} />
            </h1>
            {(spot.reading || spot.nameEn) && (
                <p className="m-0 mt-2 flex flex-wrap gap-x-3 text-sm text-text-3 wrap-anywhere">
                    {[spot.reading, spot.nameEn].filter(Boolean).map((x, i) => <span key={i}>{x}</span>)}
                </p>
            )}
            {(region || spot.category) && (
                <p className="m-0 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 lg:mt-4">
                    {region && (
                        <span className="inline-flex items-center gap-2 text-base text-text-2">
                            <MapPinIcon className="h-[18px] w-[18px] flex-shrink-0" aria-hidden />
                            <span data-testid="spot-subtitle-part">{region}</span>
                        </span>
                    )}
                    {spot.category && (
                        <span className="inline-flex min-h-[28px] items-center rounded-full bg-chip px-3 text-sm text-chip-text ring-1 ring-inset ring-line">{spot.category}</span>
                    )}
                </p>
            )}
            {/* **下書き（運営未確認）の帯。** 人が確かめて `published` に上げるまで、読む人にそう伝える */}
            {!verified && (
                <p role="note" className="m-0 mt-3 text-xs text-text-3">
                    {isJa
                        ? "下書き（運営未確認）：この内容は運営がまだ公式サイトや現地で確かめていません。行く前に公式サイトで確認してください。"
                        : "Draft — not checked by us yet. We have not verified this against the official site or on location. Please check the official site before you go."}
                    {spot.draftedAt && (isJa ? ` 下書き作成: ${spot.draftedAt}` : ` Drafted: ${spot.draftedAt}`)}
                </p>
            )}
        </header>
    );
    /* 説明（17）。h1 の近くに置く本文で、検索の説明と同じ事実 */
    const summary = spot.summary && (
        <p className="m-0 max-w-[680px] text-[17px] leading-7 text-white" data-testid="spot-summary">{spot.summary}</p>
    );
    /**
     * 主ボタン「行きたい」（**本物**。`spots#<uid>` か端末に入る）と、小さい札の「経路」「地図で見る」「共有する」。
     * 「地図で見る」は Web ではサイトの撮影地マップなので英語は Map（端末の地図アプリとは名乗らない）。
     * 座標の無い頁は経路を出さず2つ。写真の無い頁の PC は幅があるので横に並べる
     */
    const actions = (
        <div className={hasPhotos ? "" : "lg:flex lg:flex-wrap lg:items-center lg:gap-2"} data-testid="spot-actions">
            <SaveSpotButton slug={spot.slug} name={spot.name} locale={isJa ? "ja" : "en"} kind="spot" variant="primary"
                tone={hasPhotos && !unreadable ? "white" : "brass"} className={hasPhotos ? "w-full" : "w-full lg:w-[280px]"}
                image={cover?.src} place={region || undefined} />
            <div className={`mt-2 grid ${directionsHref ? "grid-cols-3" : "grid-cols-2"} gap-2 ${hasPhotos ? "lg:mt-3" : "lg:mt-0 lg:w-[360px]"}`} data-testid="spot-action-tiles">
                {directionsHref && (
                    <a href={directionsHref} target="_blank" rel="noopener noreferrer" className={TILE}
                       aria-label={isJa ? "経路を開く（Google マップ）" : "Open directions in Google Maps"}>
                        <ArrowTopRightOnSquareIcon className="h-[18px] w-[18px]" aria-hidden />
                        {isJa ? "経路" : "Directions"}
                    </a>
                )}
                <Link href={mapHref} prefetch={false} className={TILE}>
                    <MapIcon className="h-[18px] w-[18px]" aria-hidden />
                    {isJa ? "地図で見る" : "Map"}
                </Link>
                <button type="button" onClick={handleShare} className={TILE}>
                    <ArrowUpOnSquareIcon className="h-[18px] w-[18px]" aria-hidden />
                    {isJa ? "共有する" : "Share"}
                </button>
            </div>
            {/* みんなの「行きたい」（2026-11-11）。今月の数が10以上のときだけ */}
            {verified && <SpotWantsLine slug={spot.slug} className={hasPhotos ? "mt-3 lg:mt-4" : "mt-3 lg:mt-2 lg:w-full lg:text-left"} />}
        </div>
    );
    /* スマホだけ: 下にある行き方へ飛ぶ。PC は横に見えているので出さない */
    const jump = hasAccessSection && (
        <Link href={`#${ACCESS_SECTION_ID}`} prefetch={false} className={`${TEXT_LINK} mt-1 lg:hidden`} data-testid="spot-jump-access">
            {hasHoursOrFees(visit)
                ? (isJa ? "行き方、時間と料金を見る" : "Getting there, hours and fees")
                : (isJa ? "行き方を見る" : "Getting there")}
            <ChevronDownIcon className="h-4 w-4 flex-shrink-0" aria-hidden />
        </Link>
    );
    /* スマホは主ボタンが説明より先（最初の画面に入れる）、PC は説明のすぐ下 */
    const intro = (
        <div className="flex flex-col items-stretch">
            {title}
            {summary && <div className="order-3 mt-5 lg:order-none lg:mt-6">{summary}</div>}
            <div className="order-2 mt-4 lg:order-none lg:mt-6">{actions}</div>
            {jump && <div className="order-4">{jump}</div>}
        </div>
    );
    /** スマホの並び: 1枚でもあれば魅力の前、0枚の札（投稿のお願い）は本文のあと */
    const photosOrder = photos.length > 0 ? "order-3 lg:order-none" : "order-11 lg:order-none";
    const photosSection = (className: string) => (
        <SpotPhotosSection photos={photos} fill={hasPhotos && !unreadable ? "white" : "brass"} creators={creators} autoNote={autoNote} uploadHref={uploadHref}
                           justPosted={justPosted} locale={locale} locationPath={locationPath} className={className} />
    );
    /* 近く（手で選んだもの）と、同じ県のほかの観光スポット（公開済みだけ）。見出しは関係を名乗らない */
    const near = (className: string, columns: 1 | 3) => {
        const area_ = sameArea && sameArea.spots.length > 0 ? sameArea : null;
        if (nearby.length === 0 && !area_ && !list) return null;
        const eyebrow = isJa ? "近く" : "NEARBY";
        return (
            <div className={`flex flex-col gap-10 ${columns === 3 ? "lg:gap-16" : LG_CARD} ${className}`} data-testid="spot-near">
                {nearby.length > 0 && (
                    <section aria-labelledby="spot-nearby">
                        <Head id="spot-nearby" eyebrow={eyebrow}>{isJa ? "近くの観光スポット" : "Nearby spots"}</Head>
                        <SpotLineRows rows={nearby} isJa={isJa} columns={columns} />
                    </section>
                )}
                {area_ ? (
                    <section aria-labelledby="spot-same-area">
                        <Head id="spot-same-area" eyebrow={eyebrow}>{isJa ? `${area_.label}の観光スポット`
                            // 英語の国名は台帳に無い（海外の区画名 Outside Japan では中身と合わない）
                            : spot.region?.country === "日本" && area ? `More spots in ${area.nameEn}` : "More photo spots"}</Head>
                        <SpotLineRows rows={area_.spots} isJa={isJa} columns={columns} />
                        {list && <div className="mt-1 lg:mt-2"><AreaAllLink list={list} isJa={isJa} /></div>}
                    </section>
                ) : list && <div className="-mt-6"><AreaAllLink list={list} isJa={isJa} /></div>}
            </div>
        );
    };
    const light_ = (className: string, wide: boolean) => (
        <SpotLightSection spot={spot} zone={lightTz} light={light} sky={sky} isJa={isJa} wide={wide} className={className}
            todayPref={light && area && spot.region?.country === "日本" && area.slug !== OVERSEAS_SLUG ? area : null} />
    );

    /* ── 左の列: 魅力、見頃、撮影ガイド ── */
    const charm = (spot.description || (spot.highlights ?? []).length > 0 || aliases.length > 0) && (
        <section className="order-4 lg:order-none" aria-labelledby="spot-charm">
            <Head id="spot-charm" eyebrow={isJa ? "見どころ" : "HIGHLIGHTS"}>{isJa ? "この観光スポットの魅力" : "What makes it special"}</Head>
            {spot.description && <p className={`m-0 ${PROSE}`}>{spot.description}</p>}
            {(spot.highlights ?? []).length > 0 && <NumberList items={spot.highlights!} className={spot.description ? "mt-4 lg:mt-5" : ""} />}
            {/* ほかの呼び名、関連する言葉（2026-12-15・`spotPageAliases`）。「清水の舞台」「千本鳥居」のような
                ふつうの言葉で調べた人が当たるように。中の名所や関連する言葉も混ざるので「別名」とは名乗らない */}
            {aliases.length > 0 && (
                <p className="m-0 mt-4 text-sm text-text-3 lg:mt-5" data-testid="spot-aliases">
                    {isJa ? "ほかの呼び名、関連する言葉: " : "Other names and related terms: "}
                    {aliases.join(isJa ? "、" : ", ")}
                </p>
            )}
        </section>
    );
    /* 撮影ガイド。**事実ではなく運営のアドバイス**なので出典は求めない（見出しで事実と分ける） */
    const guide = (guideLead || (spot.seasonalGuide ?? []).length > 0 || guideTimeList.length > 0 || (spot.compositionTips ?? []).length > 0) && (
        <section className="order-9 lg:order-none" aria-labelledby="spot-guide">
            <Head id="spot-guide" eyebrow={isJa ? "撮る前に" : "BEFORE YOU SHOOT"}>{isJa ? "撮影ガイド" : "Shooting guide"}</Head>
            <div className="flex flex-col gap-6 lg:gap-8">
                {guideLead && <p className={`m-0 ${PROSE}`} data-testid="spot-guide-lead">{guideLead}</p>}
                {(spot.seasonalGuide ?? []).length > 0 && (
                    <div>
                        <SubHead>{isJa ? "季節ごとの景色" : "By season"}</SubHead>
                        <SeasonList testId="spot-guide-seasons" items={spot.seasonalGuide!} isJa={isJa} lat={spot.coords?.lat} />
                    </div>
                )}
                {guideTimeList.length > 0 && (
                    <div>
                        <SubHead>{isJa ? "時間帯" : "By time of day"}</SubHead>
                        <TimeList testId="spot-guide-times" rows={guideTimeList.map((t) => ({ label: (isJa ? TIME_LABEL : TIME_LABEL_EN)[t.time] ?? t.time, text: t.text }))} />
                    </div>
                )}
                {(spot.compositionTips ?? []).length > 0 && (
                    <div>
                        <SubHead>{isJa ? "構図のヒント" : "Composition"}</SubHead>
                        <DashList items={spot.compositionTips!} />
                        <Link href={ROUTES.COMPOSITION} prefetch={false} className={`${TEXT_LINK} mt-1`}>{isJa ? "構図一覧を見る" : "Composition guides"}</Link>
                    </div>
                )}
            </div>
        </section>
    );

    /* ── 右の列: 行く前に見る札（アクセス、時間と料金、地図） ── */
    const access = hasAccessSection && (
        <section aria-labelledby={ACCESS_SECTION_ID}>
            <Head id={ACCESS_SECTION_ID} eyebrow={isJa ? "行く前に" : "BEFORE YOU GO"}>{isJa ? "アクセス" : "Getting there"}</Head>
            <div className="flex flex-col gap-4">
                {spot.address && <AddressLine>{spot.address}</AddressLine>}
                {showsField(spot, "access") && (
                    <div>
                        {spot.access && <FactList rows={[
                            ...(spot.access.transit ? [{ label: isJa ? "公共交通機関" : "Transit", texts: [spot.access.transit] }] : []),
                            ...(spot.access.car ? [{ label: isJa ? "車" : "By car", texts: [spot.access.car] }] : []),
                            ...(spot.access.walk ? [{ label: isJa ? "徒歩" : "On foot", texts: [spot.access.walk] }] : []),
                        ]} />}
                        <Sources spot={spot} field="access" isJa={isJa} />
                    </div>
                )}
                {showsField(spot, "parking") && spot.parking?.note && (
                    <div>
                        <FactList rows={[{ label: isJa ? "駐車場" : "Parking", texts: [spot.parking.note] }]} />
                        <Sources spot={spot} field="parking" isJa={isJa} />
                    </div>
                )}
                {/* 公式の頁から読んだ行き方・駐車場（行ごとの出典）。人が確かめたアクセスがあればそちらだけ */}
                {visitAccess && <VisitAccessRows facts={visit!} isJa={isJa} />}
                {(directionsHref || spot.officialWebsiteUrl) && (
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                        {/* 外へ出るもの（Google マップの経路・出発地は現在地）。印は ↗ で、読み上げの名前も外へ出ると言う */}
                        {directionsHref && (
                            <a href={directionsHref} target="_blank" rel="noopener noreferrer" className={SUB_BTN} data-testid="spot-directions"
                               aria-label={isJa ? "経路を調べる（Google マップ）" : "Directions (Google Maps)"}>
                                {isJa ? "経路を調べる" : "Directions"}
                                <ArrowTopRightOnSquareIcon className="h-4 w-4 flex-shrink-0" aria-hidden />
                            </a>
                        )}
                        {/* 下書きの URL は誰も開いていない。**未確認と名乗り、検索エンジンにも推さない（nofollow）** */}
                        {spot.officialWebsiteUrl && (
                            <a href={spot.officialWebsiteUrl} target="_blank" rel={verified ? "noopener noreferrer" : "noopener noreferrer nofollow"}
                               className={TEXT_LINK} data-testid="spot-official">
                                {verified
                                    ? (isJa ? "公式サイトを見る" : "Official site")
                                    : (isJa ? "公式サイト（未確認のリンク）" : "Official site (unchecked link)")}
                                <ArrowTopRightOnSquareIcon className="h-4 w-4 flex-shrink-0" aria-hidden />
                            </a>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
    const map = spot.coords && (
        <section aria-labelledby="spot-map">
            <Head id="spot-map" eyebrow={isJa ? "位置" : "LOCATION"}>{isJa ? "地図" : "Map"}</Head>
            <Link href={mapHref} prefetch={false} data-testid="spot-map-row"
                  className="flex min-h-[64px] items-center gap-3 border-y border-line py-2 text-white hover:text-white/80 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
                <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold">{isJa ? "地図で見る" : "Open on the map"}</span>
                    {/* **正確な GPS は出さない。** 台帳の座標は約1km に丸めてある */}
                    <span className="block text-xs text-text-3">{isJa ? "位置はおおよそです（約1km）" : "Approximate location (~1km)"}</span>
                </span>
                <ChevronRightIcon className="h-4 w-4 flex-shrink-0 text-text-3" aria-hidden />
            </Link>
        </section>
    );
    /* 注意は**出典が無ければ出さない**（`showsField`）。立入禁止・撮影制限を推測で書くと、人が入ってはいけない所へ入る */
    const safety = showsField(spot, "safetyNotes") && (spot.safetyNotes ?? []).length > 0 && (
        <section className={`${CARD_BOX} order-7 -mt-4 p-4 lg:order-none lg:mt-0 lg:p-6`} aria-labelledby="spot-safety">
            <h2 id="spot-safety" className="m-0 mb-3 flex items-center gap-2 text-base font-semibold text-white">
                <ExclamationTriangleIcon className="h-5 w-5 flex-shrink-0 text-accent" aria-hidden />
                {isJa ? "撮影時の注意" : "Before you shoot"}
            </h2>
            <DashList items={spot.safetyNotes!} small />
            <Sources spot={spot} field="safetyNotes" isJa={isJa} className="mt-3" />
        </section>
    );

    // 人の確認の無い頁の出典に添える断り（人が確かめたと読ませない・CLAUDE.md「AI 照合」）
    const aiNote = aiChecked && (isJa
        ? `（AI 照合 ${dayLabel(aiChecked.checkedAt, true)}）`
        : ` (checked by AI against the source, ${dayLabel(aiChecked.checkedAt, false)})`);

    return (
        <main className="min-h-screen bg-bg pb-10 text-white [text-wrap:pretty] lg:pb-16">
            <div className="mx-auto w-full max-w-[1184px] lg:px-8">
                <div className={`flex flex-col ${hasPhotos ? `${COLS} lg:gap-y-3` : ""}`}>
                    {/* パンくず（構造化データの `BreadcrumbList` と同じ段）。県の段は区画のページが在るときだけ。スマホは写真の下 */}
                    <nav aria-label={isJa ? "パンくずリスト" : "Breadcrumb"}
                         className="order-2 mt-1 flex flex-wrap items-center gap-x-1 px-3 text-sm text-text-3 lg:order-none lg:col-span-2 lg:-ml-1 lg:mt-0 lg:px-0 lg:pt-2">
                        <Link href="/" prefetch={false} className={CRUMB}>{isJa ? "ホーム" : "Home"}</Link>
                        <ChevronRightIcon className="h-4 w-4" aria-hidden />
                        <Link href={ROUTES.SPOTS} prefetch={false} className={CRUMB}>{isJa ? "観光スポット" : "Photo spots"}</Link>
                        {area && (
                            <>
                                <ChevronRightIcon className="h-4 w-4" aria-hidden />
                                <Link href={ROUTES.SPOT_AREA(area.slug)} prefetch={false} className={CRUMB}>{isJa ? area.name : area.nameEn}</Link>
                            </>
                        )}
                        {country && (
                            <>
                                <ChevronRightIcon className="h-4 w-4" aria-hidden />
                                <Link href={country.href} prefetch={false} className={CRUMB}>{isJa ? country.name : country.nameEn}</Link>
                            </>
                        )}
                    </nav>
                    {/* 上の写真（代表写真と、Commons などの写真を横に送れる列）。PC は左 680 の箱に全体を収める */}
                    {hasPhotos && (
                        <div className="order-1 min-w-0 lg:order-none">
                            <SpotHero spot={spot} isJa={isJa} samples={samples}
                                      cover={mapHero ? undefined : cover} coverLarge={mapHero ? undefined : coverLarge} showCoverCredit={!mapHero && needsVisibleCredit(spot)}
                                      onSamplesGone={(urls) => setGoneSamples((prev) => addNew(prev, urls))}
                                      onEmpty={(empty) => { setUnreadable(empty); if (!empty) setGoneSamples(new Set()); }} />
                        </div>
                    )}
                    {hasPhotos && <div className="order-3 mt-1 px-4 lg:order-none lg:mt-0 lg:px-0">{intro}</div>}
                </div>
            </div>

            <div className={`${WRAP} flex flex-col gap-10 ${hasPhotos ? "mt-10 lg:mt-16" : "mt-1 lg:mt-3"} lg:gap-16`}>
                <div className={`contents ${COLS} lg:items-start`}>
                    <div className={`${COLUMN} lg:gap-16`}>
                        {!hasPhotos && <div className="order-1 lg:order-none">{intro}</div>}
                        {!hasPhotos && photosSection(photosOrder)}
                        {charm}
                        {/* 見頃（公式の頁の事実・出典つき）は撮影ガイドの前 */}
                        {visit && <VisitSeasons facts={visit} isJa={isJa} className="order-5 lg:order-none" />}
                        {guide}
                        {hasPhotos && light_("order-2 lg:order-none", false)}
                        {/* 0枚のときは札が1つだけなので、段を分けず左の列に続ける（右の列が長い頁で左の下が大きく空かない） */}
                        {hasPhotos && photos.length === 0 && photosSection(photosOrder)}
                    </div>
                    <div className={`${COLUMN} lg:gap-6`}>
                        {(access || map || hasHoursOrFees(visit)) && (
                            <aside aria-label={isJa ? "行く前に見る" : "Before you go"} data-testid="spot-before-you-go"
                                   className={`order-6 flex flex-col gap-10 lg:order-none lg:gap-6 lg:[&>section+section]:border-t lg:[&>section+section]:border-line lg:[&>section+section]:pt-6 ${LG_CARD}`}>
                                {access}
                                {visit && <VisitHoursFees facts={visit} isJa={isJa} />}
                                {map}
                            </aside>
                        )}
                        {safety}
                        {/* 撮影の決まり（三脚・自撮り棒・ドローン・撮影禁止の範囲）。公式の頁に書いてあることだけ */}
                        {visit && <VisitPhotoRules facts={visit} isJa={isJa} inJapan={spot.region?.country === "日本"} className="order-8 -mt-4 lg:order-none lg:mt-0" />}
                        {!hasPhotos && near("order-12 lg:order-none", 1)}
                        {sky && <NightSky sky={sky} isJa={isJa} className="order-10 lg:order-none" />}
                        <SpotAppCard slug={spot.slug} hasSamples={samples.length > 0} isJa={isJa} className="order-10 lg:order-none" />
                        <SpotTopics topics={topics} isJa={isJa} className="order-13 lg:order-none" />
                    </div>
                </div>
                {!hasPhotos && light_("order-2 lg:order-none", true)}
                {hasPhotos && photos.length > 0 && photosSection(photosOrder)}
                {hasPhotos && near("order-12 lg:order-none", 3)}

                {/* ── 出典と確認日 ── */}
                <section className="order-14 lg:order-none" aria-label={isJa ? "出典と確認日" : "Sources and dates"} data-testid="spot-sources">
                    <Eyebrow>{isJa ? "出典と確認日" : "SOURCES AND DATES"}</Eyebrow>
                    <div className={`mt-3 flex flex-col gap-2 ${COLS}`}>
                        <div className="flex min-w-0 flex-col gap-2">
                            {/* **人が確かめたときだけ。** AI が書いた日を「情報の最終確認」と名乗らない */}
                            {humanChecked && spot.verifiedAt && (
                                <p className="m-0 text-sm text-text-2">
                                    {isJa ? `情報の最終確認: ${dayLabel(spot.verifiedAt, true)}（運営）` : `Last checked: ${dayLabel(spot.verifiedAt, false)} (by our team)`}
                                </p>
                            )}
                            {/* 人の確認の無い頁は出典と照らした日を書く（owner の委任・2026-09-26）。「運営が確かめた」とは名乗らない */}
                            {aiChecked && aiChecked.sources.length === 1 && (
                                <p className="m-0 text-sm text-text-2 wrap-anywhere" data-testid="spot-ai-sources">
                                    {isJa ? "出典: " : "Source: "}
                                    <a href={aiChecked.sources[0].url} target="_blank" rel="noopener noreferrer" className={SOURCE_LINK}>{sourceTitle(aiChecked.sources[0].title)}</a>
                                    {aiNote}
                                </p>
                            )}
                            {aiChecked && aiChecked.sources.length > 1 && (
                                <div className="text-sm text-text-2 wrap-anywhere" data-testid="spot-ai-sources">
                                    <p className="m-0">{isJa ? "出典" : "Sources"}{aiNote}</p>
                                    <ul className="m-0 mt-2 flex flex-col gap-x-10 gap-y-1 p-0 lg:flex-row lg:flex-wrap" style={{ listStyle: "none" }}>
                                        {aiChecked.sources.map((s) => (
                                            <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer" className={SOURCE_LINK}>{sourceTitle(s.title)}</a></li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                            {/* 上の写真の列に混ぜた写真が、どこの誰の写真か。出せた写真だけで書く */}
                            <SampleNote samples={shownSamples} isJa={isJa} />
                        </div>
                        <SampleMonths samples={shownSamples} isJa={isJa} />
                    </div>
                </section>
            </div>
        </main>
    );
}
