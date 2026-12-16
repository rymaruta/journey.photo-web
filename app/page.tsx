import type { Metadata } from "next";
import { appItunes, siteConfig, generateHomeStructuredData, FEED_ALTERNATE, shareOgImage, shareImageUrl, HOME_TITLE, HOME_DESCRIPTION } from "../lib/utils/seo";
import { loadAllPhotos } from "../lib/server/photos";
import GalleryPageClient from "./GalleryPageClient";
import HomeSpotEntry from "./components/HomeSpotEntry";
import HomeJapanMap from "./components/HomeJapanMap";
import { homeSeasonalSpots } from "../lib/data/spotTopics";
import { homeSpotEntryData, homeMapTopSpots } from "../lib/data/homeSpotEntry";
import { homePlaceCards } from "../lib/data/homePlaceTiles";
import { homeHero, homeStats } from "../lib/data/homeHero";
import { siteHeroSetting } from "../lib/data/siteHero";
import { homeFirstSeats } from "../lib/server/homeFirstSeats";
import { cognitoConfig } from "../lib/auth/config";
import { SIGNED_IN_HINT_CSS, signedInHintScript } from "../lib/utils/signedInHint";

// OGP 画像は**固定の代表画像**（`SHARE_IMAGE`・2026-10-31 #432）。利用者の最新の投稿
// （2026-10-31 はスーパーのぶどう）が共有カードと Google の検索結果に出ていた
export async function generateMetadata(): Promise<Metadata> {
    return {
        title: { absolute: HOME_TITLE },
        description: HOME_DESCRIPTION,
        keywords: [
            "旅行写真", "旅フォト", "旅の写真", "旅行記", "フォトギャラリー",
            "風景写真", "スナップ写真", "海外旅行", "国内旅行",
            "travel photography", "photo gallery", "journey", "landscape",
        ],
        alternates: {
            canonical: siteConfig.url,
            // **`alternates` はオブジェクトごと差し替わる。** ここで
            // `canonical` だけ書くと、レイアウトのフィード宣言が消える
            // （実際そうなっていて、フィードはどのページからも辿れなかった）
            ...FEED_ALTERNATE,
        },
        // Safari のアプリの帯の「開く」で、アプリへこの頁の URL を渡す（2026-11-20 owner 判断・`appItunes`）
        itunes: appItunes(siteConfig.url),
        openGraph: {
            type: "website",
            locale: "ja_JP",
            url: siteConfig.url,
            siteName: siteConfig.name,
            title: HOME_TITLE,
            description: HOME_DESCRIPTION,
            images: [shareOgImage()],
        },
        // 子が `twitter` を書かないとルートの値が残る。ここでも同じ1枚を明示する
        twitter: {
            card: "summary_large_image",
            title: HOME_TITLE,
            description: HOME_DESCRIPTION,
            images: [shareImageUrl()],
            creator: siteConfig.twitterHandle,
        },
    };
}

export default async function Page() {
    // 実データはビルド時に生成される app/data/photos.json 側にある。
    // lib/data/photos の既定エクスポート（BASE_PHOTOS）は空配列なので、
    // そのまま渡すと構造化データの image が常に空になっていた。
    const photos = await loadAllPhotos();
    // 代表の1枚（`primaryImageOfPage`・`image` の先頭）は固定の代表画像。ギャラリーの並びはそのあと
    const structuredData = generateHomeStructuredData(photos.filter((p) => p.published !== false));
    const entry = homeSpotEntryData();
    const now = new Date();
    const hero = homeHero(now);

    const hint = signedInHintScript(cognitoConfig.clientId);
    return (
        <>
            {/* ログインしていそうな端末では、描く前にログインの前のホームを隠して骨組みを出す（ちらつき止め・`lib/utils/signedInHint.ts`）。
                クローラーには控えが無いので、下の HTML はそのまま見える */}
            <style dangerouslySetInnerHTML={{ __html: SIGNED_IN_HINT_CSS }} />
            {hint && <script dangerouslySetInnerHTML={{ __html: hint }} />}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c").replace(/>/g, "\\u003e") }}
            />
            {/* Organization はルートのレイアウトが全ページに出す（2026-11-11・二重に出さない） */}
            {/* いまの季節の撮影スポット（数件）は**ビルド時に選んで焼く**（`homeSeasonalSpots`）。
                台帳はクライアントへ渡さない——渡すのは名前・場所・写真の場所だけ */}
            {/* 2026-11-29 判断: ビルドの日を渡すが、使うのは日本の年と月だけ（季節と並びは月で変わる・`homeSeasonalSpots`）。
                同じ月の中の反映では HTML は変わらない */}
            <GalleryPageClient
                seasonalSpots={homeSeasonalSpots(new Date())}
                // 観光スポットを地図から探す（2026-11-09）。2026-12-02（札 journey.photo-ios#796）からホームの下のほうの行
                // 「日本地図から探す」の中に畳む（閉じていても HTML に在る）。県のスラッグと件数だけを渡す（下の文字リンクの一覧と同じ値）
                entryMap={<HomeJapanMap areas={entry.areas} tops={homeMapTopSpots()} />}
                // 場所から探す（6県の札・2026-12-02）。写真と出典は台帳、件数は上と同じ値
                placeCards={homePlaceCards(entry.areas)}
                // 最初の画面の季節の写真と数（2026-12-16・デザインの板 頁27）。写真は季節の候補から、数は台帳から数える。
                // 渡すのは名前・写真の場所・出典・数だけ（台帳はクライアントへ渡さない）
                hero={hero}
                // 大きな写真の管理者の設定（固定かランダム。ビルドで読む・既定は「夕暮れの棚田」を固定）
                heroSetting={siteHeroSetting()}
                stats={homeStats()}
                // 「今週の5枚」の「今週」を、載る前に決める時刻（載ったあとは見ている日に合わせ直す）
                builtAt={now.getTime()}
                // 最初の1枚の席（利用者の写真がまだ無い季節の観光スポット）。最初の画面の写真の所は外す
                firstSeats={homeFirstSeats(now, photos, { skip: hero ? [hero.href.replace(/^\/spots\//, "")] : [] })}
            />
            {/* 撮影スポットを県から探す（2026-11-09・SEO の入口）。写真の並びの下・フッターの上。県・国の頁への文字リンクを
                最初から HTML に出す（ホーム → 県・国 → スポットの2クリック）。ホームの上部は変えない。
                渡すのは県のスラッグ・件数と国の2文字・名前・件数だけ（台帳はクライアントへ渡さない） */}
            <HomeSpotEntry data={entry} />
        </>
    );
}
