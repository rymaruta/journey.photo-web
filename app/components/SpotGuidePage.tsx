// app/components/SpotGuidePage.tsx（サーバーコンポーネント）
//
// **公式撮影地ガイド `/spots/<slug>` の本体。**
//
// 🔴 **ここが `/location/*` と決定的に違う点**:
//
//     /location/<スラッグ>   写真が0枚だと `notFound()`（ページごと存在しない）
//     /spots/<slug>          **台帳に在れば存在する**。写真は0枚でよい
//                            （ただし質の基準に届かない頁は検索に出さない・2026-12-05・`spotPageIndexable`）
//
// owner:「ユーザーの投稿が0枚でも、その撮影地について十分な情報を得られ、
// 実際に行って撮影したくなるページ」。**写真の枚数を完成条件にしない。**

import { notFound } from "next/navigation";
import SpotGuideClient from "./SpotGuideClient";
import { spotCoverImage } from "@/lib/data/spotImages";
import { spotSamples, coverImageObject, spotCoverSeoSource, spotSeoImage } from "@/lib/data/spotSamples";
import { loadAllPhotos } from "@/lib/server/photos";
import { autoLinksFor } from "@/lib/server/spotAutoLinks";
import { photosLinkedTo } from "@/lib/utils/spotAutoLink";
import { photoCreators } from "@/lib/utils/photoCreators";
import { SPOTS } from "@/lib/data/spots";
import { visibleSpots, isPublished } from "@/lib/utils/spotGuide";
import { slimForGrid, photosNearPoint } from "@/lib/utils/related";
import { collectionPath, slugify } from "@/lib/utils/collections";
import { spotAreaOf } from "@/lib/data/spotLink";
import { spotBreadcrumb, spotStructuredData, spotLinkedPhoto, sameAreaSpots, sameAreaLabel, spotPageUrl, nearbySpotsForSpot } from "@/lib/data/spotSeo";
import { generateBreadcrumbStructuredData } from "@/lib/utils/seo";
import { lightCalendar } from "@/lib/utils/lightCalendar";
import { spotSky } from "@/lib/utils/spotSky";
import { topicLinksForSpot, spotCountryRef } from "@/lib/data/spotTopics";
import { visitFactsFor, visitFactsStructuredData, visitView } from "@/lib/data/spotVisitFacts";
import { spotPageGuides } from "@/lib/data/spotGuideFacts";

/** 「この近くで撮られた写真」に出す枚数（3列で2段） */
const SPOT_NEAR_PHOTOS = 6;

/** JSON-LD を `<script>` に埋める形（`SpotPage.tsx` と同じ。`</script>` で閉じられないように） */
const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");

export default async function SpotGuidePage({ slug }: { slug: string }) {
    const spot = visibleSpots(SPOTS).find((s) => s.slug === slug);
    // **建てる条件を満たさないものはページを作らない**（`draft`・情報不足）。
    // `review`（運営未確認の下書き）は `BUILD_DRAFT_SPOTS` が true のときだけ建つ——帯と noindex はクライアント側と
    // `generateMetadata` が付ける
    if (!spot) notFound();

    const photos = await loadAllPhotos();
    // そのスポットの写真。本人が選んだ `spotId`、無ければ撮影地の名前と位置から自動で結んだもの
    // （`photosLinkedTo`・2026-10-31 判断 journey.photo-ios#425。写真のデータは書き換えない）
    const { photos: mine, hasAuto } = photosLinkedTo(photos, spot.spotId, autoLinksFor(photos));

    // 近くの観光スポット（2026-12-16・デザインの板 頁25 の案5）。手で選んだものを先に、残りを座標で近い順に
    // （半径 10km・5件まで・県の境は見ない・`nearbySpotsForSpot`）。距離つき
    const nearby = nearbySpotsForSpot(spot);
    // この近くで撮られた写真（2026-12-16・同じ案）。スポットの座標から 5km の内の公開の写真を近い順に6枚まで。
    // 「みんなの写真」に出した写真は重ねない。おおよその座標（地名から引いた）の写真は入れない（`photosNearPoint`）
    const nearPhotos = spot.coords
        ? photosNearPoint(spot.coords, photos, { exclude: new Set(mine.map((p) => p.id)), limit: SPOT_NEAR_PHOTOS })
        : [];

    /**
     * 同じ場所を指す集約ページ。**`/location/*` は維持**（役割が違う）。
     * 台帳の正式名が、写真に書かれた撮影地と同じ綴りなら道を出す
     * ——**無ければ出さない**（行った先が404になるリンクを置かない）。
     */
    const locSlug = slugify(spot.name, "location");
    const hasLocationPage = photos.some(
        (p) => p.published !== false && slugify(p.location ?? "", "location") === locSlug,
    );
    const locationPath = hasLocationPage ? collectionPath("location", locSlug) : null;

    // `draftedBy`（下書きを書いた主体）は台帳の中だけに持つ。props は RSC
    // ペイロードとして HTML に埋まるので、鍵ごと落とす（`undefined` を入れると
    // 鍵は `"$undefined"` として残る）
    const { draftedBy: _omitted, ...rest } = spot;
    void _omitted;
    // 代表写真。台帳に無ければ Commons の写真（サイト内に置いた縮小版）で埋める
    const cover = spotCoverImage(spot);
    // 2026-11-29 判断（集客の計画の案6）: 多くの頁で同じ季節と時間帯の文は、その場所の座標から計算した事実に替える
    // （`spotPageGuides`）。替えるのは本文だけで、題と説明（`generateMetadata`）は元の台帳を読む
    const guides = spotPageGuides(rest);
    const spotForClient = { ...rest, ...guides, ...(cover ? { coverImage: cover } : {}) };

    // 検索に読ませる形（観光地・パンくず）と、同じ県のほかのスポット
    const area = spotAreaOf(spot);
    // 観光地の構造化データは**人が確かめた行だけ**（下書きを建てる設定のとき、noindex の
    // ページから「確かな場所」として読ませない）
    // 作例（Wikimedia Commons の自由に使える写真）。代表写真と同じ写真は2度出さない
    const samples = spotSamples(spot, { exclude: [cover?.sourceUrl] });
    // 構造化データ（検索に「この場所の写真」として渡す）には、**画面に出している作例を全部**入れる
    // （作者・ライセンス・出典つき。2026-10-03 のレビュー: 自動で選んだ作例が抜けていた。
    // 画面に出す以上、出典の表示は構造化データでも同じにそろえる）
    // 代表写真は作者・ライセンスつきの ImageObject で渡す（2026-10-11）。
    // 2026-10-22: URL は横 1,200px 以上の版があればそれ（Commons の 1280px・`spotCoverSeoSource`）、寸法つき。
    // 代表写真が 1,200 に届かず、届く作例があれば、その作例を先頭にする（`spotSeoImage`・OGP と同じ1枚）
    const coverSeo = spotCoverSeoSource(spot);
    const coverImage = cover && coverSeo ? coverImageObject(cover, coverSeo.url, coverSeo) : undefined;
    const seoImage = spotSeoImage(spot, samples);
    const lead = seoImage?.from === "sample" ? seoImage.sample : undefined;
    // 代表写真も確かめた作例も無いときは、このスポットに結ばれた利用者の公開写真（OGP と同じ1枚・2026-10-31 #432）。
    // サイトの固定の代表画像はここには入れない——観光地の `image` は「この場所の写真」として読まれる
    const linked = seoImage ? undefined : spotLinkedPhoto(spot, photos);
    // 行く前に知りたい事実（見頃・アクセス・時間と料金・撮影の決まり）。出典の揃った行だけ（札 #527 の案 2・2026-11-11）
    const visit = visitFactsFor(spot.slug);
    // 開いている時間は、毎日同じ時刻の事実があるときだけ観光地の構造化データに足す（`visitFactsStructuredData`）
    const placeData = isPublished(spot)
        ? { ...spotStructuredData(spot, { image: coverImage ?? linked?.url, samples, lead }), ...visitFactsStructuredData(visit) }
        : null;
    // 海外のスポットは 海外 → 国 → スポット（区画の一覧は国の一覧になった・2026-10-11）
    const country = spotCountryRef(spot);
    const breadcrumbData = generateBreadcrumbStructuredData(spotBreadcrumb(spot, area, country));
    // 同じ県の一覧は、上の「近くの観光スポット」に出したものを重ねない
    const sameArea = sameAreaSpots(spot, SPOTS, 6, new Set(nearby.map((n) => n.slug)));
    const sameAreaName = sameAreaLabel(spot, area);
    // 光の時刻の節の月別の表。決めた年で計算してページに書き込む（ビルドの結果を日付で変えない）
    const light = lightCalendar(spot.coords, spot.region?.country, spot.timeZone);
    // 方角の振れ幅・天の川・新月（2026-10-11）。新月はビルドした月の1日から13か月分（2026-11-29 判断・同じ月の反映で HTML を変えない）
    const sky = spotSky(spot.coords, spot.region?.country, spot.timeZone);

    return (
        <>
            {placeData && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(placeData) }} />}
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbData) }} />
            <SpotGuideClient
                spot={spotForClient}
                photos={mine.map(slimForGrid)}
                creators={photoCreators(mine)}
                autoNote={hasAuto}
                nearby={nearby}
                nearPhotos={nearPhotos.map(slimForGrid)}
                locationPath={locationPath}
                area={area ? { slug: area.slug, name: area.name, nameEn: area.nameEn } : null}
                sameArea={sameArea.length > 0 && sameAreaName ? { label: sameAreaName, spots: sameArea } : null}
                pageUrl={spotPageUrl(spot)}
                light={light}
                sky={sky}
                samples={samples}
                topics={topicLinksForSpot(spot)}
                country={country}
                visit={visit ? visitView(visit) : null}
            />
        </>
    );
}
