"use client";

import { useEffect, useSyncExternalStore } from "react";
import { APP_STORE_URL } from "./AppInstallCard";
import { canInstallAppUA } from "../../lib/utils/appBanner";
import { subscribeToUrl } from "../../lib/hooks/useUrlSearch";

/**
 * **観光スポットの頁から、アプリのその観光スポットの画面を開く**（2026-11-18・札 rymaruta/journey.photo-ios#545 の段2
 * 「Web に来た人をアプリへつなぐ」）。
 *
 * iPhone で見ている人だけ。押すと、アプリが入っていればアプリのその観光スポットの画面、入っていなければ App Store の頁。
 *
 * 2026-11-29 判断: 押す所はアプリの札の「アプリで開く」（`SpotNext`）の1つだけにした。前は行動の札の下に「アプリで保存」の
 * ボタンも出していたが、iPhone では同じ行き先のボタンが2つ並んでいた。アプリは開くだけで保存はしない（保存はアプリの
 * 観光スポットの画面の「行きたい」）ので、押す前に分かる言葉の「アプリで開く」を残した。数えるのは今までどおり
 * `app_store_click`（placement=spot_open_app）。App Store へ直に行く札のボタンは spot_detail
 *
 * ## しくみ（2026-11-18 判断）
 *
 *  - iOS は `/.well-known/apple-app-site-association`（`public/` にある）に書いた道のリンクを、アプリで開く
 *  - 🔴 **同じドメインの中のリンクは、Safari がアプリで開かない**（Apple の決まり: 今見ているサイトと同じドメインへの
 *    リンクは、利用者がそのまま Safari で見たいと見なす）。だから **もう一方のホスト**へリンクする
 *    （journey-photo.com を見ていれば www.journey-photo.com、www を見ていれば journey-photo.com）。
 *    どちらも同じ CloudFront から同じ頁と同じ AASA が出る（2026-11-18 に curl で確かめた）
 *  - アプリが入っていない人には、そのリンクがそのまま Safari で開く。頁は `?app=save` を見て App Store へ移す
 *    （`useAppFallback`）。`location.replace` なので、戻ると元の頁
 *  - 本番のホストでないとき（staging・手元）は、もう一方のホストが無いので App Store へ直に
 *
 * 押す回数（アプリの人が Web からこの観光スポットを「行きたい」に入れるまで）:
 * 4回以上（スマートバナーの「開く」→ アプリのホーム → 探して開く → 行きたい）→ 2回（アプリで開く → 行きたい）
 */
export const APP_PARAM = "app";
export const APP_PARAM_SAVE = "save";

const PROD_HOSTS: Record<string, string> = {
    "journey-photo.com": "www.journey-photo.com",
    "www.journey-photo.com": "journey-photo.com",
};

/** 押した先。もう一方の本番のホストの同じ頁に `?app=save`。本番でなければ App Store */
export function appOpenHref(host: string, slug: string): string {
    return appOpenHrefFor(host, `/spots/${encodeURIComponent(slug)}`);
}

/**
 * アプリで開ける頁の道（`appPathFor` の答え）を、もう一方の本番のホストの `?app=save` 付きの URL にする。
 * 本番でなければ App Store（もう一方のホストが無い）
 */
export function appOpenHrefFor(host: string, path: string): string {
    const other = PROD_HOSTS[host];
    if (!other) return APP_STORE_URL;
    return `https://${other}${path}${path.includes("?") ? "&" : "?"}${APP_PARAM}=${APP_PARAM_SAVE}`;
}

/** アプリに渡せる id・綴り（アプリの `PathID.isSafe` と同じ: 英数字と - _、128 字まで） */
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;
/** `/spots/` の下の、観光スポットではない頁（季節の一覧）。AASA でも外している */
const SPOT_LISTS = new Set(["sakura", "momiji", "snow"]);
/** `/users/` の下の、人ではない頁。AASA でも外している */
const NOT_PEOPLE = new Set(["search", "trip"]);

/**
 * **いま見ている頁を、アプリのどの画面で開けるか**（2026-12-16・札 journey.photo-ios#545 の第2段・デザインの頁25 案1）。
 * アプリが受ける形（`public/.well-known/apple-app-site-association` の `applinks` と、アプリの `SiteLink.parse`）だけを返す:
 *
 *  - 写真の頁 `/photo/<id>`（トップの写真の窓 `/?photo=<id>` も、この形にして渡す）
 *  - 人の頁 `/users/<id>`・`/users?id=<id>`
 *  - プロフィールの QR `/qr?t=<合図>`
 *  - 観光スポットの頁 `/spots/<slug>`
 *
 * それ以外（一覧・検索・設定など）は null。アプリに受ける画面が無い頁でアプリを開くと、ホームが出るだけになる
 */
export function appPathFor(pathname: string, search: string): string | null {
    const segments = pathname.split("/").filter(Boolean);
    const query = new URLSearchParams(search);
    const safe = (value: string | null): value is string => value !== null && SAFE_ID.test(value);
    if (segments.length === 0) {
        const photo = query.get("photo");
        return safe(photo) ? `/photo/${photo}` : null;
    }
    if (segments.length === 1) {
        if (segments[0] === "users") {
            const id = query.get("id");
            return safe(id) ? `/users?id=${id}` : null;
        }
        if (segments[0] === "qr") {
            const pass = query.get("t");
            return safe(pass) ? `/qr?t=${pass}` : null;
        }
        return null;
    }
    if (segments.length !== 2) return null;
    const [kind, value] = segments;
    if (!safe(value)) return null;
    if (kind === "photo") return `/photo/${value}`;
    if (kind === "users" && !NOT_PEOPLE.has(value)) return `/users/${value}`;
    if (kind === "spots" && !SPOT_LISTS.has(value)) return `/spots/${value}`;
    return null;
}

/**
 * いま見ている頁をアプリで開く先。アプリを入れられる iPhone（iOS 17 以上）で、本番のホストで、
 * アプリに受ける画面がある頁のときだけ。ほかは空
 */
export function appOpenHereHref(ua: string, host: string, pathname: string, search: string): string {
    if (!canInstallAppUA(ua) || !PROD_HOSTS[host]) return "";
    const path = appPathFor(pathname, search);
    return path ? appOpenHrefFor(host, path) : "";
}

const readHere = () =>
    appOpenHereHref(navigator.userAgent, window.location.hostname, window.location.pathname, window.location.search);

/**
 * **いま見ている頁をアプリで開く先**（上の帯 `AppTopBanner` とヘッダーの「アプリ」`HeaderAppLink` が使う）。
 * アプリを入れられる iPhone で、本番のホストで、アプリに受ける画面がある頁のときだけ。ほかは空（App Store へ）。
 * 頁を移る（`<Link>`・戻る・進む）たびに読み直す（`subscribeToUrl`）。静的な HTML と最初の描画は空
 */
export function useAppOpenHereHref(): string {
    return useSyncExternalStore(subscribeToUrl, readHere, () => "");
}

/** iPhone（と iPod）か。アプリは iPhone 用（iPad・Mac・Android には出さない＝「スマホで見ている人」） */
export function isIPhone(ua: string): boolean {
    return /iPhone|iPod/.test(ua);
}

/**
 * アプリが入っていなくて、`?app=save` のリンクが Safari で開いたとき、App Store へ移す。
 * iPhone でなければ移さず、印だけ URL から消す（共有などで渡った人を App Store へ飛ばさない）。
 * 2026-12-16: 写真・人・QR の頁からも開くので、全部の頁に出る `AppOpenFallback`（`app/layout.tsx`）から呼ぶ
 */
export function useAppFallback() {
    useEffect(() => {
        const url = new URL(window.location.href);
        if (url.searchParams.get(APP_PARAM) !== APP_PARAM_SAVE) return;
        if (isIPhone(navigator.userAgent)) {
            window.location.replace(APP_STORE_URL);
            return;
        }
        url.searchParams.delete(APP_PARAM);
        window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }, []);
}

/**
 * iPhone で見ているときの「アプリで開く」先（`appOpenHref`）。iPhone でなければ空。
 * 端末とホストは水和のあとで読む（静的な HTML は全員に同じものを出す）。観光スポットの頁のアプリの札が使う
 */
export function useAppOpenHref(slug: string): string {
    return useSyncExternalStore(
        () => () => {},
        () => (isIPhone(navigator.userAgent) ? appOpenHref(window.location.hostname, slug) : ""),
        () => "",
    );
}

/** 全部の頁で `useAppFallback` を走らせるだけの部品（描くものは無い・`app/layout.tsx`） */
export function AppOpenFallback(): null {
    useAppFallback();
    return null;
}
