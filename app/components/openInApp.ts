"use client";

import { useEffect, useSyncExternalStore } from "react";
import { APP_STORE_URL } from "./AppInstallCard";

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
    const other = PROD_HOSTS[host];
    if (!other) return APP_STORE_URL;
    return `https://${other}/spots/${encodeURIComponent(slug)}?${APP_PARAM}=${APP_PARAM_SAVE}`;
}

/** iPhone（と iPod）か。アプリは iPhone 用（iPad・Mac・Android には出さない＝「スマホで見ている人」） */
export function isIPhone(ua: string): boolean {
    return /iPhone|iPod/.test(ua);
}

/**
 * アプリが入っていなくて、`?app=save` のリンクが Safari で開いたとき、App Store へ移す。
 * iPhone でなければ移さず、印だけ URL から消す（共有などで渡った人を App Store へ飛ばさない）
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
