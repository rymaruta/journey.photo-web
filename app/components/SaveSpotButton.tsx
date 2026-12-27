"use client";

import { flushSpotWants, queueSpotWant } from "../../lib/utils/spotWants";
import WantFlagIcon from "./WantFlagIcon";
import { useAuth } from "../auth/context";
import { useSavedSpots, type SavedSpots } from "../../lib/hooks/useSavedSpots";
import { useToast } from "../../lib/hooks/useToast";
import { ROUTES, signupWithNext } from "../../lib/routes";
import { spotSavedKey } from "../../lib/utils/savedSpotKey";
import { GUEST_SPOTS_MAX, guestSpotsFullParts } from "../../lib/utils/guestSpots";
import { track, WISH_VIA } from "../../lib/utils/analytics";
import { CheckIcon, ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { HIT_44 } from "./chipStyles";
import { BTN_FILL, BTN_LINE } from "./buttonStyles";

/**
 * 撮影スポットを「行きたい場所」に保存するボタン。
 *
 * **写真の「保存」とは別物。** あちらは写真を、こちらは場所を保存する
 * （サーバーの入れ物も別 ＝ `spots#<uid>`）。
 *
 * ## 保存できるのは2種類（`kind`）
 *
 *  - `location` … 撮影地の集約ページ（`/location/<スラッグ>`）。**これまでの形**
 *  - `spot` … 公式撮影地ガイド（`/spots/<スラッグ>`）。鍵に頭が付く
 *
 * **鍵の作り方はここに書かない**——`lib/utils/savedSpotKey.ts` 1つが持つ
 * （同じ規則が2か所にあると、片方だけ直したときに静かにずれる）。
 * **API は1行も変えていない**：サーバーは「`#` を含まない文字列」を
 * 受けるだけで、種別を知らない。
 *
 * ## 3つの状態を混ぜない
 *
 *  - **まだ分からない**（ログイン確認中・取得中）… 押させない。`false` に
 *    倒すと「行きたい」に見えてから「保存済み」に変わり、その一瞬に押すと
 *    解除ではなく保存が飛ぶ
 *  - **未ログイン** … 押せる。**この端末に入れて**、「新規登録」と「行きたい場所を見る」を添えた
 *    知らせを出す（2026-12-16・板 27d）。登録したらアカウントへ移る（`useSavedSpots`）。
 *    以前（#432）は押すと登録の頁へ送り、登録のあとで1回だけ保存していた。検索から来た人が、
 *    試す前に登録を求められて止まっていた
 *  - **ログイン済み** … 押せる
 *
 * ## 形（`variant`）
 *
 *  - `pill` … 丸い札（今日の一問の答え・地図のスポットの札）。印は板の旗（`WantFlagIcon`）。
 *    2026-12-02（札 journey.photo-ios#799）まで、ここだけ heroicons のしおりで、同じ「行きたい」の印が画面ごとに割れていた
 *  - `primary` … 観光スポットの頁の主ボタン「行きたい場所に入れる」（2026-12-26・板 Spot_detail）。高さ 50・全幅。
 *    写真のある頁は白、無い頁は真鍮（`tone`）。入れたあとは線のボタンにチェックで「行きたい場所に入っています」（押すと外す）。
 *    読めなかった回は、入っているか分からないので「入れる」と言わず、同じ場所に「もう一度読み込む」を出す
 *  - `tile` … 撮影地のページの行動の札。**高さ 44・角 12・旗の印を字の左**、
 *    入れたあとは真鍮 16% の地と塗った旗（2026-12-02 判断・下の `TILE`）。
 *    **並べる親は `grid grid-cols-3`**（`flex-1` だと、外箱で包んだ側だけ
 *    内側の余白ぶん狭くなる——実測 82 / 96 / 96px）。外箱は作らず、失敗の断りは
 *    行の下に1段ぶち抜きで出す（`col-span-full`＝格子の列数によらず全幅・細い列に押し込まない。写真の詳細は2列で並べる）。
 *    🔴 **断りには `order-last` が要る。** 格子は前の空きへ戻って詰めないので、
 *    「行きたい」の直後に3列ぶんの断りがあると、地図とシェアが3段目へ落ちる
 *    （Chromium 実測: 1段目は「行きたい」だけ）。DOM の順は変えない＝読み上げの順も同じ。
 *    ⚠️ **Tab の順は見た目と逆になる**: 失敗中は「行きたい」が押せないので、行の最初の
 *    止まり先が2段目の「再試行」→ 1段目の地図・シェア。意図した形（断りは対象の直後に
 *    読ませる）。揃えるには失敗の状態を親へ持ち上げて格子の外に出す作り替えが要る
 *    字は iOS と同じ短い文言（`Want to go`）で、読み込み中も字を変えない
 *    （「読み込み中…」は狭い列で溢れる。まだ分からないことは押せない＋`aria-busy` で伝える）
 *
 *  - `icon` … ホームのフォロー中の写真の下の印だけの旗（札 journey.photo-ios#796・2026-12-02）。見た目 24・当たり 44、
 *    真鍮の線の旗、入れたら真鍮の塗りの旗（板 05「行きたいを選んだ縁」と同じ真鍮）。名前は読み上げ（`aria-label`）が持つ
 *
 * ## 一覧に何個も並べるときは `spots` を渡す
 *
 * このボタンは自分で `useSavedSpots`（`GET /user/spots`）を引く。ホームのフォロー中のように**写真ごとに並べる**と、
 * 1枚ごとに同じ一覧を引きに行く。並べる側が1回だけ引いた `useSavedSpots` の答えを `spots` で渡すと、ボタンは引かない
 *
 * ## 大きさは px で書く
 *
 * 以前は 640px 未満で root が 14px になり、`w-11` が 38.5px に縮んでいた（2026-10-30 束 0a で外した）
 * （台帳 `96eb86db`）。指で押す的は 44px を保つ。
 */
export default function SaveSpotButton({
    slug,
    name,
    locale,
    kind = "location",
    variant = "pill",
    image,
    place,
    spots,
    tone = "white",
    className = "",
}: {
    slug: string;
    name: string;
    locale: "ja" | "en";
    /** 既定は撮影地（これまでの形）。公式ガイドのスポットは `"spot"` */
    kind?: "location" | "spot";
    /** 見た目。既定は撮影地ページの丸い札（上の注記） */
    variant?: "pill" | "primary" | "tile" | "trip" | "icon";
    /**
     * `primary` の塗り。写真のある画面は白、写真の無い画面は真鍮（主ボタンの決まり）。
     * `line` は、すぐ上に主の操作がある所（今日の一問の答え）。入れる前から高さ 44 の線のボタン
     */
    tone?: "white" | "brass" | "line";
    /** `primary` の幅（既定は親の幅いっぱい） */
    className?: string;
    /** 並べる側が1回だけ引いた行きたい場所（上の「一覧に何個も並べるとき」）。渡すとこのボタンは引かない */
    spots?: SavedSpots;
    /** 未ログインで入れたとき端末に残す絵（小さい版）と地名。登録の頁と行きたい場所の一覧に出す。無ければ名前だけ */
    image?: string;
    place?: string;
}) {
    const en = locale === "en";
    const { isAuthenticated, loading: authLoading } = useAuth();
    // 渡されたときは自分では引かない（未ログインとして呼ぶと、聞きに行かずに空を返す）
    const own = useSavedSpots(isAuthenticated && !spots, authLoading);
    const { slugs, isSaved, toggle, busy, failed, retry } = spots ?? own;
    const { showToast } = useToast();

    // **保存の鍵。** 撮影地はスラッグそのまま、公式スポットは頭を付ける
    const key = kind === "spot" ? spotSavedKey(slug) : slug;
    const saved = isSaved(key);
    const working = busy === key;
    // 写真の頁の「撮影地」の札（`trip`）も格子に直接並ぶ升なので、並べ方は `tile` と同じ扱い
    const trip = variant === "trip";
    const tile = variant === "tile" || trip;
    const base = trip ? TRIP_TILE : tile ? TILE : BTN;
    // 印: どの形も板の旗（`WantFlagIcon`・2026-12-02 判断・札 journey.photo-ios#799）。以前は観光スポットの札がハート、丸い札がしおりだった。
    // 丸い札は、入れたあと真鍮の縁と塗りの旗（白い塗りにすると、隣の主ボタンと並んで主が2つに見える）
    // タイルの印は縮ませない（狭い列で字に押されて幅0まで潰れた・英語の 320px）
    const iconClass = trip ? TRIP_ICON : tile ? TILE_WANT_ICON : "w-5 h-5";
    const tileOff = trip ? "" : TILE_OFF;
    const tileOn = trip ? "" : TILE_ON;
    const tileText = trip ? TRIP_TEXT : TILE_TEXT;
    const tileMinH = trip ? TRIP_MIN_H : TILE_MIN_H;
    // 英語も形によらず「Want to go」（アプリと同じ・2026-12-02。以前の丸い札は「Save to want-to-go」だった）
    const wantLabel = en ? "Want to go" : "行きたい";

    const guest = !authLoading && !isAuthenticated;

    const onClick = async () => {
        const adding = saved === false;
        // 端末に入れる人の次の一手（入れた知らせと、上限の知らせで同じ）
        const signupAction = { label: en ? "Sign up" : "新規登録する", href: signupWithNext(window.location.pathname, WISH_VIA) };
        const listAction = { label: en ? "See list" : "行きたい場所を見る", href: ROUTES.SAVED_SPOTS };
        // 数えるのは「保存する」側だけ（外すのは行きたいの合図ではない）。送るのは種別だけで slug は送らない
        if (adding) track("wish_tap", { signed_in: guest ? 0 : 1, kind });
        const ok = await toggle(key, guest ? { name, ...(image ? { image } : {}), ...(place ? { place } : {}) } : undefined);
        if (!ok) {
            // 起きた事を太字で、次にする事をその下に小さく（2段）
            if (guest && adding && slugs.length >= GUEST_SPOTS_MAX) {
                const full = guestSpotsFullParts(en);
                showToast(full.title, "error", 6000, signupAction, listAction, full.detail);
            } else {
                showToast(en ? "Couldn't update" : "更新できませんでした", "error", undefined, undefined, undefined,
                    en ? "Please try again." : "もう一度お試しください。");
            }
            return;
        }
        // みんなの「行きたい」に数える（2026-11-11・撮影スポットを払うの②）。撮影スポットだけ・入れたときだけ。
        // 頁で1回押すだけなのでその場で送る（端末のでたらめな ID・利用者の ID は送らない）。未ログインでも数える
        if (adding && kind === "spot") {
            queueSpotWant(slug);
            void flushSpotWants();
        }
        if (guest && adding) {
            // 板 27d: 入ったことと、端末に残ることと、登録すれば持ち歩けることを1つの知らせで。
            // 戻り先は今の頁（登録の頁は端末のいちばん新しい1件を上に載せる・`via=wish`）
            showToast(
                en ? "Added to Want to go" : "行きたい場所に入れました",
                "success",
                6000,
                signupAction,
                listAction,
                en ? "Saved on this device. Sign up to see it on your other devices too." : "この端末に残ります。新規登録すると、ほかの端末でも見られます",
            );
            return;
        }
        showToast(
            saved
                ? (en ? `Removed ${name}` : `「${name}」を行きたい場所から外しました`)
                : (en ? `Added ${name} to Want to go` : `「${name}」を行きたい場所に入れました`),
            "success",
        );
    };

    if (variant === "icon") {
        // 印だけの旗（ホームのフォロー中の写真の下）。失敗した回は押せない形にして、読み上げで理由を言う
        const unknown = saved === undefined;
        return (
            <button
                type="button"
                onClick={failed ? retry : onClick}
                disabled={(unknown && !failed) || working}
                aria-pressed={unknown ? undefined : saved}
                aria-busy={(unknown && !failed) || working}
                aria-label={failed
                    ? (en ? `Couldn't load your saved spots. Retry (${name})` : `行きたい場所を読み込めませんでした。もう一度（${name}）`)
                    : (en ? `Want to go: ${name}` : `行きたい（${name}）`)}
                data-testid="feed-wish"
                className={ICON_BTN}
                style={{ touchAction: "manipulation", minWidth: 44, minHeight: 44 }}
            >
                {saved
                    ? <WantFlagIcon filled className="text-accent" style={ICON_STYLE} />
                    : <WantFlagIcon className="text-accent" style={ICON_STYLE} />}
            </button>
        );
    }

    if (variant === "primary") {
        const focus = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg active:scale-[0.98] transition";
        const box = `inline-flex items-center justify-center gap-2 ${className || "w-full"} ${focus}`;
        // 線のボタンでも、主ボタンの場所では高さ 50・字 16（入れた前後で頁が動かない）
        const second = tone === "line";
        const line = { minHeight: second ? 44 : 50, fontSize: second ? 15 : 16, lineHeight: "22px", touchAction: "manipulation" } as const;
        if (failed) {
            return (
                <div className={className}>
                    <p role="alert" className="m-0 mb-3 flex items-start gap-2">
                        <ExclamationTriangleIcon className="mt-px h-4 w-4 flex-shrink-0 text-text-3" aria-hidden />
                        <span>
                            <span className="block text-sm font-semibold text-white">{en ? "Couldn't load your saved spots" : "行きたい場所を読み込めませんでした"}</span>
                            <span className="mt-0.5 block text-xs text-text-2">{en ? "The places you added are still there." : "入れてある場所は消えていません。"}</span>
                        </span>
                    </p>
                    <button type="button" onClick={retry} style={line}
                            aria-label={en ? `Load your saved spots again (${name})` : `行きたい場所をもう一度読み込む（${name}）`}
                            className={`${BTN_LINE} inline-flex w-full items-center justify-center hover:bg-white/5 ${focus}`}>
                        {en ? "Try again" : "もう一度読み込む"}
                    </button>
                </div>
            );
        }
        const unknown = saved === undefined;
        return (
            <button type="button" onClick={onClick} disabled={unknown || working}
                    aria-pressed={unknown ? undefined : saved} aria-busy={unknown || working} style={line}
                    className={`${box} disabled:opacity-50 ${saved || second
                        ? `${BTN_LINE} hover:bg-white/5`
                        : `${BTN_FILL} ${tone === "brass" ? "bg-accent-fill" : "bg-primary"} text-ink hover:brightness-110`}`}>
                {saved
                    ? <CheckIcon className="h-5 w-5 flex-shrink-0 text-accent" aria-hidden />
                    : <WantFlagIcon className="h-5 w-5 flex-shrink-0" />}
                <span className="whitespace-nowrap">{saved
                    ? (en ? "On your Want to go list" : "行きたい場所に入っています")
                    : (en ? "Add to Want to go" : "行きたい場所に入れる")}</span>
            </button>
        );
    }

    const button = (
            <button
                type="button"
                onClick={onClick}
                // **まだ分からない間と書き込み中は押させない**
                disabled={saved === undefined || working}
                // `aria-pressed` は**真偽が決まっているときだけ**。
                // 分からない間に `false` を渡すと「押されていない」と読み上げる
                aria-pressed={saved === undefined ? undefined : saved}
                aria-busy={saved === undefined || working}
                className={tile
                    ? `${base} min-w-0 ${saved ? tileOn : tileOff} disabled:opacity-60`
                    : `${base} ${saved ? "bg-accent-soft ring-accent" : "ring-line-strong hover:bg-white/10"} disabled:opacity-60`}
                // 丸い札は入れた前後で字を変えない（幅が動かない）ので、状態は読み上げの名前が言う
                aria-label={tile || saved === undefined ? undefined : saved
                    ? (en ? "On your Want to go list. Press to remove" : "行きたい場所に入っています。押すと外します")
                    : (en ? "Add to Want to go" : "行きたい場所に入れる")}
                style={{ touchAction: "manipulation", minHeight: tile ? tileMinH : 44 }}
            >
                <WantFlagIcon filled={saved === true} className={`${iconClass} ${!tile && saved ? "text-accent" : ""}`} />
                {tile ? (
                    <span className={tileText}>{trip ? wantLabel : saved ? (en ? "Saved" : "保存済み") : wantLabel}</span>
                ) : wantLabel}
            </button>
    );

    /* 取りに行って失敗した回は、黙って「行きたい」と出さない
       （押すと既に保存済みのものをもう一度保存することになる）。
       `/favorites` が同じ場面で同じ断りを出している */
    const alert = failed ? (
        <p role="alert" className={tile ? `col-span-full order-last m-0 text-xs text-danger ${trip ? "px-4 border-t border-line" : ""}` : "text-xs text-danger"}>
            {en ? "Couldn't load your saved spots. " : "行きたい場所を読み込めませんでした。"}
            {/* 2026-12-21 判断: 文の中の下線のボタンは、見た目の行の高さを変えずに押せる所だけ 44（`HIT_44`） */}
            <button onClick={retry}
                    className={tile ? "underline text-white/80 hover:text-white min-h-[44px] px-1" : `underline text-white/80 hover:text-white ${HIT_44}`}>
                {en ? "Try again" : "もう一度"}
            </button>
        </p>
    ) : null;

    // タイルは親の格子に直接並ぶ（外箱で包むと等分が崩れる・上の注記）
    if (tile) return <>{button}{alert}</>;
    return (
        <div className="flex flex-col items-start gap-1">
            {button}
            {alert}
        </div>
    );
}

/** 印だけの旗（`icon`）。見た目 24・当たり 44（板 03「押せるものは 44」）。写真の下の黒地なので真鍮。形は札と同じ板の旗（`WantFlagIcon`） */
const ICON_BTN = "inline-flex items-center justify-center rounded-full disabled:opacity-60 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent active:scale-95 transition";
const ICON_STYLE = { width: 24, height: 24, strokeWidth: 1.8 } as const;

/** 丸い札（44・線）。**縁と地は状態ごとに付ける**（ここに置くと、生成される CSS の順で入れた側が負ける） */
const BTN =
    "inline-flex items-center justify-center gap-2 rounded-full px-[20px] text-[15px] leading-[20px] font-semibold text-white whitespace-nowrap " +
    "ring-1 ring-inset focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] transition";

/**
 * **撮影地のページの行動の札**（行きたい・地図で見る・シェア）。2026-12-02 判断（owner「Web の観光スポットの頁は推奨で」・
 * 案の模型の「4 Web の観光スポットの頁」）: **高さ 44・角 12・印 18 を字の左・字 14 semibold**。地は白 8%（白 8% の縁）で、
 * 「行きたい」を入れたあとは真鍮 16% の地（板 Components 01「行動の札 白 8% の地、印だけ真鍮」）。
 * 以前は iOS の `actionLabel` に合わせた 64・印を字の上に積む形で、頁の頭の高さを取っていた。
 * 高さは `TILE_MIN_H`（呼ぶ側の style に渡す）。面は状態ごとに付ける（上の `BTN` と同じ理由）
 */
export const TILE =
    "inline-flex items-center justify-center gap-1.5 " +
    "rounded-xl px-1.5 font-semibold ring-1 ring-inset ring-line " +
    "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] transition";
/** 行動の札の高さ（板の副ボタン 44） */
export const TILE_MIN_H = 44;
/** 札の字（14 semibold・折らない） */
export const TILE_TEXT = "whitespace-nowrap text-[14px] leading-[20px]";
/** タイルの印（18・縮ませない）。「行きたい」の旗は真鍮（`TILE_WANT_ICON`） */
export const TILE_ICON = "w-[18px] h-[18px] flex-shrink-0";
/** 「行きたい」の旗（真鍮。黒地の札の上だけ） */
export const TILE_WANT_ICON = `${TILE_ICON} text-accent`;
/** 押していない: 白 8% の地に白い字 */
export const TILE_OFF = "bg-white/8 text-white hover:bg-white/15";
/** 入れたあと: 真鍮 16% の地に白い字（旗は塗りの真鍮） */
export const TILE_ON = "bg-accent/16 text-white hover:bg-accent/24";

/**
 * **写真の頁の「撮影地」の札の下の段**（行きたい、地図で見る、経路を調べる・板 Photo_detail の4・2026-12-26）。
 * 360 より狭い画面では印を字の上に置く（横に並べると字が隣の升に重なった）。
 * 札の中を線で区切った升で、縁も地も持たない。高さ 48・字 15 semibold の白・印は真鍮 18。
 * 入れたあとは旗が塗りになる（字は変えない）
 */
export const TRIP_TILE =
    "inline-flex w-full items-center justify-center gap-1.5 px-1 max-[359px]:flex-col max-[359px]:gap-0.5 max-[359px]:py-2 hover:bg-white/5 " +
    "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent transition-colors";
export const TRIP_MIN_H = 48;
export const TRIP_TEXT = "whitespace-nowrap text-white text-[15px] leading-[20px] font-semibold";
export const TRIP_ICON = "w-[18px] h-[18px] flex-shrink-0 text-accent";
