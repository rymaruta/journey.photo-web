"use client";

import React from "react";
import Link from "next/link";
import { useAuth } from "../auth/context";
import { usePhotos } from "../../lib/hooks/usePhotos";
import { useSavedSpots } from "../../lib/hooks/useSavedSpots";
import { useLocale } from "../i18n/context";
import { MapIcon } from "@heroicons/react/24/outline";
import ListPageHeader from "../components/ListPageHeader";
import WantFlagIcon from "../components/WantFlagIcon";
import { EmptyState, ErrorState, LoadingState } from "../components/StateViews";
import { ROUTES } from "../../lib/routes";
import { signInAskActions } from "../../lib/auth/signupBenefits";
import { collectEntries, collectionPath } from "../../lib/utils/collections";
import type { SpotLink } from "../../lib/data/spotLink";
import { parseSavedKey, dedupeSavedKeys, decodeSavedSlug } from "../../lib/utils/savedSpotKey";
import { loadSpotSearchIndex } from "../../lib/hooks/useSpotSearchIndex";
import SpacedParts from "@/app/components/SpacedParts";

/**
 * 行きたい場所（保存した撮影スポット）の一覧。
 *
 * ## 写真の「保存」とは別のページ
 *
 * `/favorites` は**いいねした写真**。こちらは**行きたい場所**で、
 * 中身も入れ物（`spots#<uid>`）も別。
 *
 * ## 端末の控えと和を取らない
 *
 * `/favorites` はサーバーと `localStorage` の**和**を出す（未ログインでも
 * 押せるいいねを拾うため）。こちらは和を取らない——ログインしているあいだは
 * **サーバーの一覧が唯一の状態**。未ログインのあいだだけ端末の控えを出し
 * （2026-12-16・板 27d）、ログインしたら `useSavedSpots` がアカウントへ移して端末から消す。
 *
 * ## 「まだ」「聞けなかった」「0件」を混ぜない
 *
 * 混ぜると、通信に失敗しただけの人に「保存した場所はまだありません」と
 * 言い切ることになる（この台帳が何度も踏んでいる形）。
 *
 * ## 2種類が同じ一覧に並ぶ
 *
 *  - **公式撮影地ガイド**（`/spots/<slug>`）… 鍵に頭が付く（`SPOT-`）。
 *    見出しは**台帳**（`content/spots.json`）から引く
 *  - **撮影地の集約ページ**（`/location/<スラッグ>`）… これまでの形。
 *    見出しは**写真から**引く（`collectEntries`）
 *
 * 見分けは `lib/utils/savedSpotKey.ts` の1か所だけ。**綴りで判定しない。**
 * 台帳から消えた／下書きに戻ったスポットは、**行ごと消さずにリンクを外す**
 * ——押しても 404 のページへ送らず、それでも「外す」は押せる
 * （消すと、本人が外す手段を失う）。
 *
 * ## 🔴 台帳はここから読まない
 *
 * `content/spots.json` は人が書く棚で、1件ごとに概要・見どころ・季節・
 * アクセス・出典まで持つ。`"use client"` のここから `SPOTS` を読むと
 * **その全文がこのページのチャンクに載る**（台帳に1件入れてビルドして実測）。
 * **受け取るのは解いたあとの `SpotLink` だけ**——解くのは `page.tsx`。
 */
type SpotPreview = Pick<SpotLink, "name" | "region"> & { stage?: SpotLink["stage"] };
export default function SavedSpotsClient({ spots, embedded = false }: { spots: Record<string, SpotPreview>; embedded?: boolean }) {
    const { locale } = useLocale();
    const en = locale === "en";
    const { isAuthenticated, loading: authLoading } = useAuth();
    const { photos, loaded } = usePhotos();
    const { slugs, pending, failed, retry, toggle, busy } = useSavedSpots(isAuthenticated, authLoading);
    // プロフィールは公開の頁。台帳の全文をクライアントに入れたり、全員のプロフィールの HTML に載せたりしない。
    // 名前だけの索引を、本人が「行きたい場所」の札を開いたときにだけ取りに行く。
    const [spotPreviews, setSpotPreviews] = React.useState<Record<string, SpotPreview> | null>(null);
    React.useEffect(() => {
        if (!embedded || spotPreviews || !slugs.some((key) => parseSavedKey(key).kind === "spot")) return;
        let active = true;
        void loadSpotSearchIndex().then((rows) => {
            if (!active || !rows) return;
            const preview: Record<string, SpotPreview> = {};
            for (const row of rows) preview[row.s] = { name: row.n, region: row.g ?? "" };
            // 名前だけの索引には公開の状態が無い。「公式」の印をこちらで作らない（`stage` を入れない）。
            setSpotPreviews(preview);
        });
        return () => { active = false; };
    }, [embedded, spotPreviews, slugs]);
    const availableSpots = embedded ? (spotPreviews ?? {}) : spots;


    /**
     * 保存したスラッグ → 見出しと枚数。
     *
     * **見出しも枚数も集約ページの関数から引く**（`collectEntries`）。
     * サーバーはスラッグしか返さない（`likes.getMyLikes` が「写真の中身は
     * 返さない」としているのと同じ）ので、名前をここで別に作ると
     * **飛んだ先の見出しと食い違う**——チップと飛び先の字が違う、という
     * 形は `pickRepresentative` のコメントが名指しで避けている。
     */
    const entries = React.useMemo(() => {
        const bySlug = new Map(collectEntries(photos, "location").map((e) => [e.slug, e]));
        // **保存した順（新しい順）を保つ。** 枚数順に並べ替えない
        return dedupeSavedKeys(slugs).map((key) => {
            const parsed = parseSavedKey(key);
            if (parsed.kind === "spot") {
                // 台帳に無い＝公開条件を満たさない／下書きに戻った
                // ＝そのページは作られていない（＝リンク先が無い）
                const sp = availableSpots[parsed.slug];
                return {
                    key,
                    kind: "spot" as const,
                    // **名前が作れないときは鍵そのものを出す。** スラッグの無い
                    // 壊れた鍵（`SPOT-`）でも行が消えないようにする——消すと
                    // サーバーには残ったまま、本人が外す手段を失う
                    label: sp?.name || decodeSavedSlug(parsed.slug) || key,
                    href: sp ? `${ROUTES.SPOTS}/${parsed.slug}` : null,
                    note: sp ? sp.region : "",
                    // 「公式」と名乗るのは人が確かめた行だけ。下書きは「下書き」
                    stage: sp?.stage ?? null,
                };
            }
            const entry = bySlug.get(parsed.slug);
            return {
                key,
                kind: "location" as const,
                label: entry?.label ?? decodeSavedSlug(parsed.slug),
                href: collectionPath("location", parsed.slug),
                // 一覧がまだ届いていない間は「0枚」と言い切らない
                note: entry ? `${entry.count}${en ? "" : "枚"}` : (loaded ? "" : "…"),
                stage: null,
            };
        });
    }, [photos, slugs, en, loaded, availableSpots]);

    const guest = !authLoading && !isAuthenticated;
    if (guest && entries.length === 0) {
        // 端末に何も無い未ログイン。アカウントに入れた人がログインし忘れて「消えた」と思わないよう、ログインも並べる
        return (
            <Shell locale={locale} embedded={embedded}>
                <EmptyState
                    icon={WantFlagIcon}
                    title={en ? "No places yet" : "まだ行きたい場所がありません"}
                    message={en
                        ? "Tap “Want to go” on a place to add it here. Sign in to see the places in your account."
                        : "観光スポットのページで「行きたい場所に入れる」を押すと、ここに並びます。アカウントに入れた場所は、ログインすると出ます。"}
                    // 新規登録も並べる（札 journey.photo-ios#630、2026-11-15 判断で新規登録が主）
                    {...signInAskActions(locale, ROUTES.SAVED_SPOTS)}
                />
            </Shell>
        );
    }

    return (
        // **数を出すのは、聞けたときだけ。** 失敗した回に件数を出すと
        // 「保存した場所 0 件」と言い切ることになる（このファイルの
        // docstring が「混ぜない」と書いている当の形）。
        // **数えるのは描く一覧そのもの**（`entries`）——生の `slugs` で
        // 数えると、畳んだぶん・壊れた値のぶんだけ行数と食い違う
        <Shell locale={locale} count={pending || failed ? null : entries.length} embedded={embedded} guest={guest}>
            {guest && <GuestNote en={en} />}
            {pending ? (
                // 読み込み中は行と同じ形の灰の骨格（iOS `JPLoadingState(kind: .rows)`・0.3 秒より早ければ出さない）
                <LoadingState kind="places" locale={locale === "en" ? "en" : "ja"} testId="saved-spots-loading" />
            ) : failed ? (
                // **失敗した回に「まだありません」と言わない。** 何が起きたか → もう一度（`/favorites` と同じ形）。
                // 件数も出さない（`Shell` の `count` が null）
                <div role="alert">
                    <ErrorState
                        title={en ? "Couldn't load your saved spots" : "行きたい場所を読み込めませんでした"}
                        safe={en ? "The places you saved are still there." : "入れた場所は、そのまま残っています。"}
                        onRetry={retry}
                        locale={locale === "en" ? "en" : "ja"}
                    />
                </div>
            ) : entries.length === 0 ? (
                // iOS: 何が無いか（見出し）→ どうすれば埋まるか → 一手「撮影スポットを探す」（地図のタブ＝Web は /map）
                <EmptyState
                    icon={WantFlagIcon}
                    title={en ? "No places yet" : "まだ行きたい場所がありません"}
                    message={en
                        ? "Tap “Want to go” on a place to add it here."
                        : "観光スポットのページで「行きたい場所に入れる」を押すと、ここに並びます。"}
                    action={{ label: en ? "Find photo spots" : "観光スポットを探す", href: ROUTES.MAP }}
                />
            ) : (
                <ul className="flex flex-col gap-2">
                    {entries.map(({ key, kind, label, href, note, stage }) => (
                        <li
                            key={key}
                            className="flex items-center gap-3 rounded-xl bg-surface ring-1 ring-line px-4 py-3"
                        >
                            {/* **見出しが引けないときはスラッグを出す。**
                                「不明な場所」のような、こちらで作った言葉を
                                置かない。引けないのは、その撮影地の写真が
                                非公開になった／まだ届いていない（`loaded` が
                                false）／台帳からそのスポットが下りたとき */}
                            <Row href={href} label={label} note={note}
                                 badge={kind !== "spot" || stage === null ? null
                                     : stage === "published" ? (en ? "Official" : "公式")
                                         : (en ? "Draft" : "下書き")} />
                            <button
                                type="button"
                                onClick={() => void toggle(key)}
                                // **1件でも書き込み中なら、全部押させない。**
                                // `busy === slug` だけを見ていたので、行Aの
                                // 処理中に行Bを押すと `toggle` が `false` を
                                // 返して**何も起きない**（押せるのに無反応）
                                disabled={busy !== null}
                                aria-label={en ? `Remove ${label}` : `「${label}」を外す`}
                                className="shrink-0 rounded-full px-3 py-1.5 text-xs bg-surface ring-1 ring-white/15 text-white/70 hover:bg-white/15 hover:text-white disabled:opacity-60 transition"
                                style={{ touchAction: "manipulation", minHeight: 44 }}
                            >
                                {en ? "Remove" : "外す"}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </Shell>
    );
}

/**
 * 一覧の1行の中身。**リンクが無いときは素の行にする**
 * （台帳から下りたスポットへ送っても 404 になるだけ）。
 */
function Row({ href, label, note, badge }: { href: string | null; label: string; note: string; badge: string | null }) {
    /**
     * 🔴 **公式スポットの地域名は、名前と同じ行に置かない。**
     *
     * 一度は撮影地の「3枚」と同じ枠（`shrink-0`）に入れていたが、
     * 地域名は自由長なので**縮む側が名前だけ**になる。320px で実測:
     *
     *     「高屋神社（天空の鳥居）」  名前の枠 85px（切れる）／地域 76px
     *     「国営ひたち海浜公園」      名前の枠 63px（切れる）／地域 99px
     *
     * 名前が読めないと、どのスポットか分からない。**地域は次の行へ。**
     * 撮影地の「3枚」は短く長さも決まっているので、今までどおり同じ行。
     */
    const stacked = badge !== null;
    const inner = (
        <span className="min-w-0 flex-1 flex flex-col justify-center">
            <span className="flex items-center min-w-0">
                <span className="truncate text-sm font-semibold">{label}</span>
                {badge && (
                    <span className="ml-2 shrink-0 rounded-full bg-chip text-chip-text" style={{ fontSize: "12px", padding: "2px 8px" }}>
                        {badge}
                    </span>
                )}
                {note && !stacked && (
                    <span className="ml-2 shrink-0 text-xs text-white/60 tabular-nums">{note}</span>
                )}
            </span>
            {note && stacked && (
                <span className="truncate text-xs text-white/60" style={{ marginTop: "2px" }}>{note}</span>
            )}
        </span>
    );
    const style = { touchAction: "manipulation", minHeight: 44, display: "flex", alignItems: "center" } as const;
    if (!href) return <div className="flex-1 min-w-0" style={style}>{inner}</div>;
    return (
        <Link href={href} prefetch={false} className="flex-1 min-w-0 hover:text-white" style={style}>
            {inner}
        </Link>
    );
}

/**
 * 未ログインで端末の控えを出しているときの一行（板 27d）。どこに残っているかと、登録すると何が変わるか。
 * 主の一手は新規登録（真鍮・黒地の上）、ログインは控えめな字
 */
function GuestNote({ en }: { en: boolean }) {
    const { action, secondaryAction } = signInAskActions(en ? "en" : "ja", ROUTES.SAVED_SPOTS);
    return (
        <div className="mb-3 rounded-xl bg-surface ring-1 ring-line px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="saved-spots-guest-note">
            <p className="m-0 flex-1 min-w-[12rem] text-text-2" style={{ fontSize: "13px", lineHeight: "18px" }}>
                {en ? "Saved on this device. Sign up to see them on your other devices too."
                    : "この端末に残っています。新規登録すると、ほかの端末でも見られます。"}
            </p>
            <span className="flex items-center">
                <Link href={action.href} prefetch={false} className="inline-flex items-center min-h-[44px] px-2 text-link font-semibold hover:text-white"
                      style={{ fontSize: "14px", touchAction: "manipulation" }}>
                    {action.label}
                </Link>
                <Link href={secondaryAction.href} prefetch={false} className="inline-flex items-center min-h-[44px] px-2 text-text-2 hover:text-white"
                      style={{ fontSize: "13px", touchAction: "manipulation" }}>
                    {secondaryAction.label}
                </Link>
            </span>
        </div>
    );
}

/**
 * 見出し。**マイページの札の中（`embedded`）では題を出さない**——札の名前「行きたい場所」がそのまま題で、
 * 同じ語の見出しが中にもう一度出ていた（2026-11-04 判断・棚卸し 11）。iOS の札の中は
 * 眉「すべての行きたい場所 · N」＋右に「地図で見る」だけ。単独の頁（`/saved-spots`）は
 * 他の一覧の頁と同じ型（眉 → 明朝の題 → 一行）に、同じ行を足す。
 *
 * 「地図で見る」は黒地の上の手がかりなので真鍮（owner の好み）。件数は聞けたときだけ（`count`）
 */
function Shell({ locale, count, children, embedded = false, guest = false }: {
    locale: "ja" | "en"; count?: number | null; children: React.ReactNode; embedded?: boolean;
    /** 未ログインで端末の控えを出しているとき。地図はログインしてから（地図の頁はログインを求める）なので口を出さない */
    guest?: boolean;
}) {
    const en = locale === "en";
    const Root = embedded ? "section" : "main";
    const known = typeof count === "number";
    const mapRow = known && count > 0 && !guest && (
        <div className="flex items-center gap-2 mb-2" data-testid="saved-spots-maprow">
            <p className="m-0 eyebrow text-accent eyebrow-line flex-1 min-w-0">
                <SpacedParts parts={en ? ["All places", count] : ["すべての行きたい場所", count]} />
            </p>
            <Link
                href={ROUTES.SAVED_SPOTS_MAP}
                prefetch={false}
                aria-label={en ? "View saved places on a map" : "行きたい場所を地図で見る"}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 text-accent hover:text-white font-semibold"
                style={{ minWidth: 44, minHeight: 44, fontSize: "13px", touchAction: "manipulation" }}
            >
                <MapIcon className="w-4 h-4" aria-hidden="true" />
                {en ? "View on map" : "地図で見る"}
            </Link>
        </div>
    );
    return (
        <Root className={embedded ? "w-full text-white" : "p-4 sm:p-6 md:p-8 min-h-screen text-white bg-bg max-w-5xl mx-auto w-full pb-28"}>
            {!embedded && (
                <ListPageHeader
                    eyebrow={en ? "WANT TO GO" : "行きたい場所"}
                    title={en ? "Want to go" : "行きたい場所"}
                    description={en ? "Spots you saved." : "保存した観光スポット。"}
                />
            )}
            {mapRow}
            {children}
        </Root>
    );
}
