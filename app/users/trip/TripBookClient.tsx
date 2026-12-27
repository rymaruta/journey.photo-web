"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpOnSquareIcon, BookOpenIcon, MapPinIcon } from "@heroicons/react/24/outline";
import { useLocale } from "../../i18n/context";
import { useAuth } from "../../auth/context";
import { useToast } from "../../../lib/hooks/useToast";
import { publicFetch, userFetch } from "../../../lib/utils/api";
import { usablePhotoRows } from "../../../lib/utils/apiRows";
import { publicImageUrl } from "../../../lib/utils/seo";
import { photoOwnTitle } from "../../../lib/utils/photoTitle";
import { getLocalizedParagraphs } from "../../../lib/data/photos";
import { ROUTES } from "../../../lib/routes";
import { shareUrl } from "../../../lib/utils/share";
import { EmptyState, ErrorState, LoadingState } from "../../components/StateViews";
import OfflineBand from "../../components/OfflineBand";
import BackRow from "../../components/BackRow";
import SectionHead from "../../components/SectionHead";
import UserAvatar from "../../components/UserAvatar";
import { PAGE_BOX } from "../../components/spotListShape";
import { toastFailed } from "../../../lib/utils/failedToast";
import { BTN_FILL } from "../../components/buttonStyles";
import { tripName } from "../TripShelf";
import { shortPlace } from "../../../lib/utils/editorialLayout";
import PHOTOS_JSON from "../../data/photos.json";
import {
    coverOf, dateRange, daysLabel, daysOf, distanceText, findTrip, monthDay, placeCount, profileTripPhotos,
    routeStops, sampledStops, shareText, shelfTrips, tripDays, tripDistanceKm, type RouteStop, type Trip, type TripPhoto,
} from "../../../lib/utils/tripBook";
import SpacedParts from "@/app/components/SpacedParts";

/**
 * **旅の一冊**（iOS の `Features/Trips/TripBookView.swift`・板 TripBook・2026-10-21 に Web へ）。
 *
 * 表紙 → 題と数 → たどった場所 → 日ごとのページの順に、下へ流れる1本の読み物。
 * 写真を「並べる」のではなく「読ませる」——ここが一覧との違い。
 * **写真の上には何も載せない**（2026-12-27・板 People_trip）。表紙は写真そのままの比で、題はその下。
 * PC は左に写真、右の列（360）に旅のまとめを留める。
 *
 * - **その人の公開写真だけ**から、プロフィールの棚と同じ規則でまとめる（`profileTripPhotos`・
 *   `shelfTrips`）。一冊は URL の `p`（写真の id）を含む一冊。写真が増えても同じ一冊に着く
 * - サーバーは変えていない。読むのは静的 JSON と公開の口（`GET /photos?userId=`）だけ
 * - **ブロックの関係なら出さない**（見ている人がこの人をブロックしている。プロフィールと同じ一覧で見る）
 * - 色: 眉ラベルと足取りの線は黒地の上なので真鍮。数字は白の等幅数字
 * - 「この一冊を送る」は写真のある画面の主ボタン＝白。共有シート（無ければ URL をコピー）。
 *   **本人の一冊だけに出す**（2026-10-21 判断: iOS にそろえる。iOS は 2026-10-16 に、人の一冊では
 *   出さないと決めた——人の旅を本人の知らない所へ配る口を、見ている人に持たせない）
 */

const display = (s: string) => shortPlace(s) || s;

function staticPhotos(userId: string): TripPhoto[] {
    return (PHOTOS_JSON as TripPhoto[]).filter((p) => p.userId === userId);
}

export default function TripBookClient({ userId, photoId }: { userId: string; photoId: string }) {
    const { locale } = useLocale();
    const isJa = locale !== "en";
    const { showToast } = useToast();
    const { isAuthenticated, userId: viewerId } = useAuth();
    const [photos, setPhotos] = useState<TripPhoto[]>(() => staticPhotos(userId));
    const [resolved, setResolved] = useState(false);
    const [blocked, setBlocked] = useState(false);
    /** 公開の口を読めなかった（「無い」と分ける。読めなかっただけの旅を、削除されたと言わない） */
    const [failed, setFailed] = useState(false);
    const [reload, setReload] = useState(0);

    // 公開の口から最新を読む（ビルド後の写真も一冊に入る）。読めなければ静的のまま
    useEffect(() => {
        if (!userId) { setResolved(true); return; }
        const controller = new AbortController();
        void (async () => {
            try {
                const res = await publicFetch(`/photos?userId=${encodeURIComponent(userId)}`, { signal: controller.signal, cache: "no-store" });
                const rows = res.ok ? usablePhotoRows<TripPhoto>(await res.json(), "GET /photos?userId=") : null;
                if (controller.signal.aborted) return;
                if (rows) setPhotos(rows);
                setFailed(!rows);
            } catch {
                // 回線断: 静的のまま。静的でも組めなければ失敗と言う
                if (controller.signal.aborted) return;
                setFailed(true);
            }
            setResolved(true);
        })();
        return () => controller.abort();
    }, [userId, reload]);

    // ブロックの関係なら出さない（プロフィールと同じ `GET /user/blocks`）。取れなければ出す
    useEffect(() => {
        if (!isAuthenticated || !userId || viewerId === userId) return;
        let cancelled = false;
        void userFetch("/user/blocks")
            .then((res) => (res.ok ? res.json().catch(() => null) : null))
            .then((body: { blockedIds?: unknown } | null) => {
                const ids = body?.blockedIds;
                if (!cancelled && Array.isArray(ids) && ids.includes(userId)) setBlocked(true);
            })
            .catch(() => { /* 取れなければ出す */ });
        return () => { cancelled = true; };
    }, [isAuthenticated, viewerId, userId]);

    const trip = useMemo(
        () => findTrip(shelfTrips(profileTripPhotos(photos, blocked)), photoId),
        [photos, blocked, photoId],
    );
    const ownerName = useMemo(() => {
        const p = photos.find((x) => x.displayName || x.uploaderDisplayName);
        return p?.displayName || p?.uploaderDisplayName || "";
    }, [photos]);
    const profileHref = userId ? ROUTES.USER_PROFILE(userId) : ROUTES.HOME;

    const lang = isJa ? "ja" as const : "en" as const;
    const backLabel = isJa ? "プロフィールに戻る" : "Back to profile";
    // 続けて押しても古い答えが上書きしないよう、読み直している間は「読めていない」に戻す
    const retry = () => { setResolved(false); setReload((n) => n + 1); };

    if (!trip) {
        return (
            <main className={`min-h-screen text-white bg-bg pb-16 ${PAGE_BOX}`}>
                <h1 className="sr-only">{isJa ? "旅の一冊" : "Trip book"}</h1>
                <BackRow href={profileHref} label={backLabel} />
                {!resolved ? (
                    <LoadingState kind="book" locale={lang} testId="trip-book-loading" />
                ) : failed && !blocked ? (
                    <div role="alert">
                        <ErrorState
                            headingLevel={2}
                            title={isJa ? "旅を読み込めませんでした" : "Couldn't load this trip"}
                            safe={isJa ? "前に開いたページは、そのまま見られます。" : "Pages you've opened before are still there."}
                            onRetry={retry}
                            locale={lang}
                        />
                    </div>
                ) : (
                    <EmptyState
                        icon={BookOpenIcon}
                        headingLevel={2}
                        title={isJa ? "この旅は見つかりませんでした" : "This trip wasn't found"}
                        message={isJa ? "写真が非公開になったか、\n削除された可能性があります。" : "Its photos may have been made private or deleted."}
                        action={{ label: isJa ? "プロフィールを見る" : "View profile", href: profileHref }}
                        testId="trip-book-missing"
                    />
                )}
            </main>
        );
    }

    // 本人かどうかはログインが確かめられてから（確かめる前・人の一冊では「送る」を出さない）
    const isMine = isAuthenticated && !!viewerId && viewerId === userId;
    return (
        <Book trip={trip} isJa={isJa} userId={userId} ownerName={ownerName} profileHref={profileHref} showToast={showToast} canShare={isMine}
              top={<>
                  <BackRow href={profileHref} label={backLabel} />
                  {failed && <OfflineBand className="mb-3 lg:mb-6" what={isJa ? "最新の写真を" : "the latest photos"} locale={lang} busy={!resolved} onRetry={retry} testId="trip-book-band" />}
              </>} />
    );
}

/** スマホは写真を画面の端から端まで敷く。PC は角 14 */
const BLEED = "-mx-4 sm:-mx-6 lg:mx-0 lg:rounded-xl overflow-hidden bg-surface-2";

function Book({ trip, isJa, userId, ownerName, profileHref, showToast, canShare, top }: {
    trip: Trip; isJa: boolean; userId: string; ownerName: string; profileHref: string;
    showToast: ReturnType<typeof useToast>["showToast"];
    /** 「この一冊を送る」を出すか（本人の一冊だけ） */
    canShare: boolean;
    /** いちばん上の「プロフィールに戻る」と、最新を読めなかったときの帯 */
    top: React.ReactNode;
}) {
    const cover = coverOf(trip);
    const title = tripName(trip, isJa);
    const distance = tripDistanceKm(trip.photos);
    const stops = sampledStops(routeStops(trip));
    const days = daysOf(trip);

    const share = async () => {
        const url = typeof window !== "undefined" ? window.location.href : "";
        const text = `${shareText(trip, isJa, display)}${ownerName ? (isJa ? `\n撮影: ${ownerName}` : `\nPhotos by ${ownerName}`) : ""}`;
        const r = await shareUrl(url, title, text, "trip");
        if (r === "copied") showToast(isJa ? "リンクをコピーしました" : "Link copied", "success");
        else if (r === "failed") toastFailed(showToast, { ja: "共有できませんでした", en: "Couldn't share" }, isJa ? "ja" : "en");
    };
    const shareButton = (testId: string) => (
        <button type="button" onClick={() => void share()} data-testid={testId}
                className={`${BTN_FILL} w-full inline-flex items-center justify-center gap-2 bg-primary text-ink hover:brightness-95 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
                style={{ touchAction: "manipulation" }}>
            <ArrowUpOnSquareIcon aria-hidden="true" style={{ width: "20px", height: "20px" }} />
            {isJa ? "この一冊を送る" : "Send this trip book"}
        </button>
    );

    return (
        <main className={`min-h-screen text-white bg-bg ${PAGE_BOX}`} data-testid="trip-book">
            {top}
            {/* PC は左の列に表紙と日ごとのページ、右の列にまとめ。まとめが表紙より長いときの余りは2段目が持つ（`1fr`） */}
            <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr] lg:gap-x-10">
                {cover && (
                    <div className={`lg:col-start-1 lg:row-start-1 lg:self-start ${BLEED}`} data-testid="trip-book-cover">
                        <PhotoImage photo={cover} alt={photoAlt(cover, isJa)} priority />
                    </div>
                )}
                <div className="pt-5 lg:pt-0 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:self-start lg:sticky lg:top-[calc(var(--header-h)+24px)]" data-testid="trip-book-summary">
                    {/* 読み上げは「旅の一冊」（英語の表示でも「トリップブック」と読ませない）。<p> の aria-label は読まれないので、見た目の字を隠して別に置く */}
                    <p className="m-0 eyebrow text-accent" data-testid="trip-book-eyebrow">
                        <span aria-hidden="true"><SpacedParts parts={isJa ? ["旅の一冊", "自動でまとまった旅"] : ["TRIP BOOK", "Put together for you"]} /></span>
                        <span className="sr-only">{isJa ? "旅の一冊、自動でまとまった旅" : "Trip book, put together for you"}</span>
                    </p>
                    <h1 className="m-0 mt-2 font-serif text-[32px] leading-[38px] font-bold text-white break-words [word-break:auto-phrase]">{title}</h1>
                    <p className="m-0 mt-2 text-sm text-text-2 tabular-nums">
                        <SpacedParts parts={[dateRange(trip.start, trip.end), daysLabel(tripDays(trip), isJa)]} />
                    </p>
                    {ownerName && (
                        <Link href={profileHref} prefetch={false} data-testid="trip-book-owner"
                              className="mt-3 flex min-h-[44px] w-fit max-w-full items-center gap-3 rounded-md no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              style={{ touchAction: "manipulation" }}>
                            <UserAvatar userId={userId} name={ownerName} className="h-10 w-10 flex-shrink-0" iconClassName="h-6 w-6" />
                            <span className="flex min-w-0 flex-col">
                                <span className="text-xs text-text-3">{isJa ? "撮影" : "Photos by"}</span>
                                <span className="truncate text-base font-semibold text-white">{ownerName}</span>
                            </span>
                        </Link>
                    )}

                    {/* 数（枚・撮影地・移動（直線））。距離は写真の座標を直線でつないだ合計で、道のりではない */}
                    <dl className="m-0 mt-4 grid grid-cols-3 gap-2 border-t border-line pt-4" data-testid="trip-book-stats">
                        <Stat value={String(trip.photos.length)} label={isJa ? "枚" : "Photos"} />
                        <Stat value={String(placeCount(trip.photos))} label={isJa ? "撮影地" : "Places"} />
                        <Stat value={distanceText(distance)} unit={distance === null ? undefined : "km"} label={isJa ? "移動（直線）" : "Distance (straight)"} />
                    </dl>

                    {stops.length > 0 && <Route stops={stops} isJa={isJa} />}
                    {canShare && <div className="mt-6 hidden lg:block">{shareButton("trip-book-share-wide")}</div>}
                </div>

                {/* 日ごとのページ。写真を1枚ずつ大きく（一覧の格子にすると「一冊」にならない） */}
                <div className="pb-10 lg:col-start-1 lg:row-start-2 lg:pb-16">
                    {days.map((d) => (
                        <section key={d.number} aria-labelledby={`trip-day-${d.number}`} className="mt-10 lg:mt-16" data-testid="trip-book-day">
                            <SectionHead
                                id={`trip-day-${d.number}`}
                                className=""
                                eyebrow={<SpacedParts parts={[isJa ? `${d.number}日目` : `DAY ${d.number}`, monthDay(d.day)]} />}
                                title={<>
                                    <span className="sr-only">{isJa ? `${d.number}日目 ${monthDay(d.day)} ` : `Day ${d.number}, ${monthDay(d.day)} `}</span>
                                    {d.place ? display(d.place) : <span aria-hidden="true">{monthDay(d.day)}</span>}
                                </>}
                            />
                            <div className="mt-5 flex flex-col gap-10">
                                {d.photos.map((p) => <Page key={p.id} photo={p} dayPlace={d.place} isJa={isJa} />)}
                            </div>
                        </section>
                    ))}
                </div>
            </div>

            {/* 「この一冊を送る」——下の案内の上に貼る（写真のある画面の主ボタン＝白）。**本人の一冊だけ**。写真に重ならないよう黒い地に置く。
                再生バー（`MiniPlayer`）が出ている間はそのぶん上がる（`--mini-player-h`・2026-10-21 判断）。PC は右の列の中 */}
            {canShare && (
                <div className="sticky z-30 -mx-4 bg-bg px-4 py-3 sm:-mx-6 sm:px-6 lg:hidden" data-testid="trip-book-share-bar"
                     style={{ bottom: "calc(var(--bottom-bar-h, 84px) + var(--mini-player-h, 0px))" }}>
                    {shareButton("trip-book-share")}
                </div>
            )}
        </main>
    );
}

function Stat({ value, unit, label }: { value: string; unit?: string; label: string }) {
    return (
        // 見た目は数が上・札が下。dl の決まり（dt が先）に合わせて、並びは逆順に描く
        <div className="flex flex-col-reverse justify-end gap-0.5 min-w-0">
            <dt className="truncate text-xs text-text-3">{label}</dt>
            <dd className="m-0 whitespace-nowrap">
                <span className="text-3xl font-semibold text-white tabular-nums">{value}</span>
                {unit && <span className="ml-1 text-xs text-text-3">{unit}</span>}
            </dd>
        </div>
    );
}

/**
 * たどった場所（iOS の `route`）。番号の丸 24 を真鍮の細い線でつなぐ（終点だけ真鍮の塗りに墨の数字）。
 * 札は2行（N日目／地名）。**2か所以上のときだけ**（`routeStops`）、4か所まで（`sampledStops`）。移動の距離は上の数が持つ
 */
function Route({ stops, isJa }: { stops: RouteStop[]; isJa: boolean }) {
    const spoken = stops.map((s) => (isJa ? `${s.day}日目 ${display(s.place)}` : `Day ${s.day} ${display(s.place)}`)).join(isJa ? "、" : ", ");
    const half = 50 / stops.length;
    return (
        <section aria-labelledby="trip-route-heading" className="mt-10 lg:mt-8">
            <h2 id="trip-route-heading" className="m-0 eyebrow eyebrow-line text-accent">{isJa ? "たどった場所" : "WHERE THEY WENT"}</h2>
            <div className={`mt-3 rounded-xl bg-surface py-4 ring-1 ring-inset ring-line ${stops.length >= 4 ? "px-1" : "px-2"}`} data-testid="trip-book-route">
                {/* 1枚の図として読ませる（`role="img"` の子は読まれない。`ol` に付けると並びの意味と食い違う） */}
                <div role="img" aria-label={spoken} className="relative flex">
                    {/* 線は最初の丸の中心から最後の丸の中心まで */}
                    <span aria-hidden="true" className="absolute top-3 h-px bg-accent/55" style={{ left: `${half}%`, right: `${half}%` }} />
                    {stops.map((s, i) => (
                        <div key={i} aria-hidden="true" className="relative flex min-w-0 flex-1 flex-col items-center text-center">
                            <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${i === stops.length - 1 ? "bg-accent-fill text-ink" : "bg-surface text-accent ring-1 ring-inset ring-accent"}`}>
                                {i + 1}
                            </span>
                            <span className="mt-2 text-xs text-text-3 tabular-nums">{isJa ? `${s.day}日目` : `Day ${s.day}`}</span>
                            <span className="mt-0.5 line-clamp-2 max-w-full px-0.5 text-xs text-white [word-break:keep-all] wrap-anywhere">{display(s.place)}</span>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}

const photoAlt = (photo: TripPhoto, isJa: boolean): string => {
    const place = (photo.location ?? "").trim();
    return photoOwnTitle(photo, isJa ? "ja" : "en") || (place ? display(place) : (isJa ? "旅の写真" : "Trip photo"));
};

/** 写真1枚を、写真そのままの比で大きく（読み終わる前に高さを取っておく） */
function PhotoImage({ photo, alt, priority = false }: { photo: TripPhoto; alt: string; priority?: boolean }) {
    const ratio = photo.width && photo.height ? photo.width / photo.height : photo.aspectRatio;
    return (
        <picture>
            {photo.srcAvif && <source type="image/avif" srcSet={publicImageUrl(photo.srcAvif)} />}
            <img src={publicImageUrl(photo.src)} alt={alt} decoding="async"
                 {...(priority ? { fetchPriority: "high" as const } : { loading: "lazy" as const })}
                 className="block h-auto w-full object-cover" style={ratio ? { aspectRatio: String(ratio) } : undefined} />
        </picture>
    );
}

/** ページ1枚（写真を大きく → 題 → 一言 → 撮影地（段の頭と違うときだけ）） */
function Page({ photo, dayPlace, isJa }: { photo: TripPhoto; dayPlace: string; isJa: boolean }) {
    const title = photoOwnTitle(photo, isJa ? "ja" : "en");
    const first = getLocalizedParagraphs(photo.description, isJa ? "ja" : "en")[0] ?? "";
    const place = (photo.location ?? "").trim();
    return (
        <article>
            <Link href={ROUTES.PHOTO(photo.id)} prefetch={false}
                  className={`block ${BLEED} focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent`}>
                <PhotoImage photo={photo} alt={photoAlt(photo, isJa)} />
            </Link>
            {title && <h3 className="m-0 mt-3 font-serif text-lg font-bold text-white [word-break:auto-phrase]">{title}</h3>}
            {first && <p className={`m-0 text-base text-text-2 ${title ? "mt-1" : "mt-3"}`} style={{ lineHeight: "26px" }}>{first}</p>}
            {place && place !== dayPlace.trim() && (
                <p className="m-0 mt-2 flex items-center gap-1.5 text-xs text-text-3">
                    <MapPinIcon aria-hidden="true" className="h-3.5 w-3.5 flex-shrink-0" />
                    {display(place)}
                </p>
            )}
        </article>
    );
}
