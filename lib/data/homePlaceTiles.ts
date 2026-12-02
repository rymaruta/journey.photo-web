// lib/data/homePlaceTiles.ts
//
// **ホームの「場所から探す」の札の台帳**（札 journey.photo-ios#796・2026-12-02 owner「ホームの案いいね！」）。
//
// 6つの県に、県を代表する観光スポットの作例を1枚ずつ持たせる。写真と出典は案の頁（ホームの案）と同じもの。
// 利用者の写真は使わない（他人の写真はその人のもの。札の絵に勝手に使わない）。
//
// ## 画像の置き方（2026-12-02 判断）
//
// Wikimedia への直リンクはしない。観光スポットの代表写真（`content/spot-images.json` の `local`）と同じく、
// **サイトの中に縮小版を置く**（`public/images/home-places/<県>.jpg`・横 480・高さ 360・位置情報なし）。
// 札は 1 枚 120px 前後なので、代表写真の 960px 版をそのまま読ませると最初の画面が重くなる（1 枚 130〜190KB → 35〜60KB）。
//   - 北海道・京都・沖縄・長野 … 代表写真の縮小版（`public/images/spots/<スラッグ>.jpg`）と同じ写真を 480×360 に切った
//   - 東京・石川 … 代表写真が案と別の写真なので、案の写真（作例 `content/spot-samples.json` の同じファイル）を縮めて置いた
//
// ## 出典
//
// CC BY・CC BY-SA は作者とライセンスの表示が使う条件。画面（`PlaceTiles`）は札の下の「写真の出典」に
// 作者・ライセンス・出典のページを必ず出す。県の件数は台帳から数える（`homeSpotEntryData` の値をサーバーが渡す）。
//
// 🔴 **日付で古くなる事実は書かない**（CLAUDE.md「手入れの要る事実は書かない」）。ここにあるのは写真と出典だけ。

import type { TopicCredit } from "./spotTopics";

export type HomePlaceTile = {
    /** 県のスラッグ（`lib/data/prefectures.ts`・`ROUTES.SPOT_AREA` の行き先） */
    pref: string;
    /** 札に出す短い名前（「北海道」「京都」） */
    label: string;
    /** 読み上げと出典に出す県の正式な名前 */
    prefName: string;
    /** 英語の表示（`lib/data/prefectures.ts` の `nameEn` と同じ） */
    labelEn: string;
    /** 写っている観光スポットの名前（出典の行に出す） */
    spot: string;
    /** サイトの中の画像（横 480・高さ 360） */
    src: string;
    /** 出典（`TopicCreditLine` がそのまま描く形。`sourceUrl` は Commons のファイルのページ） */
    credit: TopicCredit;
};

/** 並びは案のとおり（北海道・京都・沖縄・東京・長野・石川） */
export const HOME_PLACE_TILES: readonly HomePlaceTile[] = [
    {
        pref: "hokkaido", label: "北海道", prefName: "北海道", labelEn: "Hokkaido", spot: "四季彩の丘", src: "/images/home-places/hokkaido.jpg",
        credit: { author: "Captain76", license: "Public domain",
            sourceUrl: "https://commons.wikimedia.org/wiki/File:%E5%9B%9B%E5%AD%A3%E5%BD%A9%E3%81%AE%E4%B8%98-01.JPG" },
    },
    {
        pref: "kyoto", label: "京都", prefName: "京都府", labelEn: "Kyoto", spot: "神護寺", src: "/images/home-places/kyoto.jpg",
        credit: { author: "663highland", license: "CC BY 2.5", licenseUrl: "https://creativecommons.org/licenses/by/2.5",
            sourceUrl: "https://commons.wikimedia.org/wiki/File:Jingoji_Kyoto_Kyoto15s3s4500.jpg" },
    },
    {
        pref: "okinawa", label: "沖縄", prefName: "沖縄県", labelEn: "Okinawa", spot: "川平湾", src: "/images/home-places/okinawa.jpg",
        credit: { author: "Tokyo-Good", license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
            sourceUrl: "https://commons.wikimedia.org/wiki/File:Kabira-Bay-Kabira-park-2019.jpg" },
    },
    {
        pref: "tokyo", label: "東京", prefName: "東京都", labelEn: "Tokyo", spot: "千鳥ヶ淵", src: "/images/home-places/tokyo.jpg",
        credit: { author: "Aimaimyi", license: "CC BY-SA 3.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0",
            sourceUrl: "https://commons.wikimedia.org/wiki/File:Chidorigafuchi_-01.jpg" },
    },
    {
        pref: "nagano", label: "長野", prefName: "長野県", labelEn: "Nagano", spot: "御射鹿池", src: "/images/home-places/nagano.jpg",
        credit: { author: "TAKAO_Tsushima", license: "CC BY 4.0", licenseUrl: "https://creativecommons.org/licenses/by/4.0",
            sourceUrl: "https://commons.wikimedia.org/wiki/File:Mishaka_pond.jpg" },
    },
    {
        pref: "ishikawa", label: "石川", prefName: "石川県", labelEn: "Ishikawa", spot: "兼六園", src: "/images/home-places/ishikawa.jpg",
        credit: { author: "Raita Futo from Tokyo, Japan", license: "CC BY 2.0", licenseUrl: "https://creativecommons.org/licenses/by/2.0",
            sourceUrl: "https://commons.wikimedia.org/wiki/File:Kenroku-en_Garden_(50154363381).jpg" },
    },
];

/** 札に出す1枚（台帳＋その県の観光スポットの件数） */
export type HomePlaceCard = HomePlaceTile & { count: number };

/**
 * 台帳に県の件数を添える。**件数が取れない県（台帳に1件も無い県）は札から外す**
 * ——押した先が空の頁にならないように。件数は `homeSpotEntryData().areas`（ホームの下の文字リンクと同じ値）
 */
export function homePlaceCards(areas: ReadonlyArray<readonly [slug: string, count: number]>): HomePlaceCard[] {
    const counts = new Map(areas.map(([slug, n]) => [slug, n]));
    return HOME_PLACE_TILES
        .map((t) => ({ ...t, count: counts.get(t.pref) ?? 0 }))
        .filter((t) => t.count > 0);
}
