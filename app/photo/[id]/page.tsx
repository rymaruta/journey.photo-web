import type { Photo } from "@/lib/data/photos";
import { dedupeCameraName } from "../../../lib/utils/cameraName";
import PhotoPageClient from "./PhotoPageClient";
import type { Metadata } from "next";
import { splitStoredDate } from "@/lib/utils/photoDate";
import { ja } from "../../i18n/labels";
import { appItunes, fitTitle, siteConfig, publicImageUrl } from "@/lib/utils/seo";
import { getLocalizedParagraphs } from "@/lib/data/photos";
import { loadAllPhotos } from "@/lib/server/photos";
import { initialRelatedFor } from "@/lib/utils/related";
import { authorShelf } from "@/lib/utils/authorPhotos";
import { withPlaceholderParam } from "../../../lib/server/staticParams";
import { photoAltText } from "../../../lib/utils/photoAlt";
import { metaText } from "@/lib/utils/metaText";
import { metaPlace, titlePlaceTail, descriptionPlaceTail, placeForSentence } from "@/lib/utils/metaPlace";
import { photoTitleFor } from "@/lib/utils/photoTitle";
import { categoryLabel } from "../../../lib/utils/collections";
import { spotLinkForPhoto, spotTimeZoneForPhoto } from "@/lib/data/spotLink";
import { nearbySpotsForPhoto } from "@/lib/data/spotSeo";
import { autoSpotIdForPhoto, ruleSpotIdFor } from "@/lib/server/spotAutoLinks";
import { inspiredSourceFor, toInspiredLink } from "@/lib/utils/inspired";

// 写真データを読み込む関数
async function loadPhoto(id: string): Promise<Photo | null> {
    const photos = await loadAllPhotos();
    return photos.find((p) => p.id === id) || null;
}

// 静的生成用のパラメータ生成関数
export async function generateStaticParams() {
    const photos = await loadAllPhotos();
    // 写真が0件でも1件は返す（空だと output: export がビルドを落とす）
    return withPlaceholderParam(
        photos
            .filter((photo) => photo.published !== false)
            .map((photo) => ({ id: photo.id })),
        "id",
    );
}

// メタデータ生成
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
    const { id } = await params;
    const photo = await loadPhoto(id);
    
    if (!photo) {
        return {
            title: "写真が見つかりません",
            description: "削除されたか、URL が違うかもしれません。",
        };
    }
    
    // **題が無い写真にも、空でない日本語の題を付ける。** タイトルは空にできる
    // （`sanitizeTitle` が空なら属性ごと REMOVE する）ので、公開のまま名前の無い
    // 写真が実在する。日本語のサイトに "Untitled" を出さない（`a287ee3` で潰した
    // 「日本語UIに残る英語」と同じ型）し、「無題」とも名乗らない。
    //
    // 2026-10-18 まで、題が無い写真（欄が無い・空白だけ・
    // 旧い既定値 `{ ja: "無題" }`）は `<title>`・og:title・twitter:title が
    // 「無題｜板橋区」になっていた。いまは撮影地から「板橋区の写真」と組む
    // （`photoTitleFor`。写真ページの読み上げ用の見出しと同じ言い方）
    const pageTitle = photoTitleFor(photo, "ja");
    const descriptionParagraphs = getLocalizedParagraphs(photo.description, "ja");
    // **1行に均す。** 利用者は段落の中でも改行するので、素で入れると
    //  `<meta name="description">` の属性値に生の改行が残る
    //  （実ビルドで写真ページ5枚 × 3メタ）。`app/users/[id]` は
    //  自己紹介に同じ処理を前からしていた
    const ownDescription = metaText(descriptionParagraphs.length > 0
        ? descriptionParagraphs.join(" ")
        : getLocalizedParagraphs(photo.description, "en").join(" "));
    // **説明が無いときに、サイトのキャッチコピーを名乗らない。**
    // 説明を空にした写真が全部**同じ meta description** を持つことになり、
    // しかも「この写真の説明はサイトの宣伝文です」と申告する形になる。
    // 分かっている事実だけで組み立て、それも無ければサイトの説明に落とす。
    //
    // **要素ごとに助詞を分ける。** 最初は「・」で連ねて「〜で撮影した写真。」
    // と書いたが、(a) カテゴリを「で撮影した」の目的語にしてしまう
    // （`風景で撮影した写真`）、(b) 日付だけのときに「2024年で撮影した」と
    // 非文法的になる、(c) **カテゴリの生スラッグがそのまま出る**
    // （`東京・landscape・2024年で…`。実データ30枚中19枚が英語スラッグで、
    // 画面は `app/i18n/labels.ts` の日本語ラベルを出している）——`a287ee3`
    // で潰した「日本語UIに残る英語」を作っていた。
    const year = splitStoredDate(String(photo.date ?? ""))?.y;
    // **鍵はスラッグ**（`categoryLabel`）。生の値で引くと、別名で保存された
    // 写真だけ表に当たらず生のまま出る（説明文に「建物」、飛び先は「建築」）
    const categoryText = categoryLabel(photo.category?.toString(), ja.category.names as Record<string, string>);
    const place = (photo.location ?? "").toString().trim();
    const when = year ? `${year}年に` : "";
    // 撮影地は名前と市区町村まで（住所の全文を題・説明に出さない・`metaPlace.ts`）
    const mp = metaPlace(place);
    const where = mp.head ? `${placeForSentence(mp)}で` : "";
    const what = categoryText ? `${categoryText}の写真。` : "写真。";
    // 場所も日付も無ければ「撮影した」を付けない（`撮影した風景の写真。`
    // は日本語として落ち着かない）
    // **題に撮影地を添える。**
    //
    // 実データ30枚のうち**29枚は題だけ**で、「白鳥と湖」「紅白」「Cafe」の
    // ように**実際に打たれる検索語に当たらない**（撮影地が題に入っているのは
    // 1枚だけ）。写真ページは索引に出せるページの約6割なので、ここが
    // 当たらないと他は誤差になる。
    //
    // **既に題に入っているなら足さない**（「山中湖の朝｜山中湖」を作らない）。
    // 表示は `| Journey Photo 旅フォトギャラリー` が後ろに付いて切られうるが、
    // **切られるのは見た目だけで、検索語との突き合わせは全文で行われる**。
    //
    // **逆向きも見る。** 判定が「題が撮影地を含むか」だけだったので、
    // **撮影地の方が題を含む**回に重ねていた（実ビルド:
    // 「オペラ・ガルニエ｜オペラ・ガルニエ（パリ）」＝サイトで一番長い題）。
    // そのときは**撮影地を出す**——題を丸ごと含んでいるので何も失わず、
    // 「（パリ）」のぶん情報が増える。
    // **2つの枝の順番はどちらでもよい**（変異で確かめた）。両方が真に
    // なるのは「題が撮影地を含む」かつ「撮影地が題で始まる」＝**同じ
    // 文字列のとき**だけで、そのときどちらの枝も同じものを返す。
    // 最初「includes を先に見ないと題＝撮影地で題が消える」と書いたが誤り。
    // 「海」が「…海浜公園」に含まれるような回は、撮影地が題で始まって
    // いないので `startsWith` に掛からない（実データで確認）。
    // **並べ方の決め方は `titlePlaceTail`（`metaPlace.ts`）1つに置く**（画像の `alt` と同じ判断。
    // ここが決めるのは「｜でつなぐ」ことだけ）
    // **題を撮影地から作ったときは「｜撮影地」を足さない**（「板橋区の写真｜板橋区, 日本」を
    // 作らない）。代わりの題は撮影地の先頭だけ（`fallbackPhotoTitle`）なので、撮影地の
    // 全文は題に含まれず、撮影地を足す側に任せると足されてしまう。縛るのは
    // `metadataNoTitle.test.ts`
    //
    // **2026-11-09（Web 入口ページ監査の案A）: 撮影地は「名前＋市区町村」だけを足す。**
    // 撮影地の全文（地図の住所）を足すと、本番で
    // 「ひろめ市場, 追手筋, 追手筋一丁目, 廿代町, 高知市, 高知県, 780-8571, 日本」が題になっていた
    // （題が撮影地の頭と同じ → 撮影地だけを出す枝が、住所をそのまま出した）。
    // 切り方と「題に入っていれば足さない」は `metaPlace.ts` に1つ置く。縛るのは
    // `metadataSearch.test.ts`・`metaPlace.test.ts`
    const tail = pageTitle.fromTitle ? titlePlaceTail(pageTitle.text, mp) : "";
    // **題も撮影地も無い写真は「<投稿者>さんの写真」**（2026-11-11 判断・札 journey.photo-ios#527）。
    // 本番の全頁を辿ると、題・撮影地・説明・カテゴリ・撮影日の無い写真の頁が `<title>` 「写真」で、
    // description がトップと同じ（サイトの説明）だった。名前は頁にも構造化データ（creator）にも出ている公開の値
    const credit = (photo.photographer || photo.displayName || "").toString().trim();
    const bare = !pageTitle.fromTitle && !mp.head && !place;
    const title = tail ? `${pageTitle.text}｜${tail}` : bare && credit ? `${credit}さんの写真` : pageTitle.text;

    // **説明に事実（撮影地・機材）を添える。**
    //
    // 機材名で作例を探す人が実在する（案D の前提）。説明の中央値は59文字で、
    // 検索結果に出る長さ（およそ120文字）に対して余裕がある。機材名は残す
    // （2026-11-09 の監査の案A では、数字の根拠が無いので覆さない）。
    // **住所は切る**（2026-11-09）: 撮影地は住所の全文でなく「名前、県市」まで（`metaPlace.ts`）。
    // **書かれた説明は消さず、事実を括弧で足すだけ**——長い説明には足さない
    // （切られて括弧が開いたまま終わる）。
    // **同じ言葉を二度書かない**（説明に名前・市区町村が入っていれば足さない）。
    // 組み立てた説明（「ひろめ市場（高知市）で撮影した風景の写真。」）は撮影地を含むので、機材だけを足す。
    const camera = dedupeCameraName(photo.exif?.camera);
    const withFacts = (base: string, extra: (string | undefined)[]) => {
        const facts = extra.filter(Boolean).join(" / ");
        return facts && base.length <= 80 ? `${base}（${facts}）` : base;
    };

    const description = (ownDescription
        && withFacts(ownDescription, [descriptionPlaceTail(ownDescription, mp) || undefined, camera]))
        || (place || year ? withFacts(`${where}${when}撮影した${what}`, [camera]) : "")
        || (categoryText ? withFacts(`${categoryText}の写真。`, [camera]) : "")
        // 何も無くても投稿者は分かる。サイトの説明（トップと同じ文）を名乗らない
        || (credit ? withFacts(`${credit}さんが Journey Photo に載せた写真。`, [camera]) : "")
        || siteConfig.description;
    
    // 出すURLはサイトのドメインに揃える（`publicImageUrl`）。同じ配信の
    // 別名で2つに割れていた——実測 138ページ中 69ページが CloudFront の既定ドメイン
    const imageUrl = publicImageUrl(photo.src);
    
    const pageUrl = `${siteConfig.url}/photo/${id}`;
    
    return {
        // サイト名は `fitTitle` が、付けても 33 字（全角換算）に収まるときだけ付ける（2026-11-25）。
        // 利用者が付けた長い題で、後ろのサイト名が題の言葉を切らせないため。
        // 共有カードの題（og:title）には付けない（og:site_name が別に出る）
        title: fitTitle(title),
        description: description,
        keywords: [
            ...(photo.tags || []),
            photo.category || "",
            photo.location || "",
        ].filter(Boolean),
        // **作者を名乗る。** `photographer` は実データ30件中0件なので、
        // これまで `<meta name="author">` は一度も出ていなかった
        // （実ビルドで確認）。表示名（`displayName`）に落として、
        // 投稿者のプロフィールへ `url` で結ぶ——人名で探されたときに
        // 「この30ページは同じ人のもの」と機械に伝わる唯一の線
        authors: (() => {
            const name = photo.photographer || photo.displayName;
            if (!name) return undefined;
            return [photo.userId
                ? { name, url: `${siteConfig.url}/users/${photo.userId}` }
                : { name }];
        })(),
        openGraph: {
            type: "website",
            locale: "ja_JP",
            url: pageUrl,
            siteName: siteConfig.name,
            title: title,
            description: description,
            images: [
                {
                    url: imageUrl,
                    // **実寸を持たないなら寸法を出さない。** 1200x630 を決め打ちして
                    // いた（コミット済みの古い断面では width/height を持つ写真が
                    // 0枚で、**全ページが嘘の寸法を申告していた**。本番の公開写真は
                    // 2026-09-05 の実測で全部持っている）。SNS 側はそれを信じて
                    // 領域を確保するので、共有カードで写真が切れる・伸びる。
                    // 分からないなら黙る方がよい（省略すれば取得側が実寸を見る）。
                    ...(photo.width && photo.height ? { width: photo.width, height: photo.height } : {}),
                    // 共有カードの alt も本体と同じ組み方に寄せる（`photoAlt.ts`）
                    alt: photoAltText(photo, "ja") || photoAltText(photo, "en") || title,
                },
            ],
        },
        twitter: {
            card: "summary_large_image",
            title: title,
            description: description,
            images: [imageUrl],
            creator: siteConfig.twitterHandle,
        },
        alternates: {
            canonical: pageUrl,
            // hreflang は出さない。ja と en が**同じURL**を指していて、
            // 「2言語版がある」と申告しながら中身は1つ、という状態だった。
            // 言語切替の UI は R-1 で削除済みで、別URLの英語版は存在しない。
        },
        // Safari のアプリの帯の「開く」で、アプリへこの写真の URL を渡す（2026-11-20 owner 判断・`appItunes`）
        itunes: appItunes(pageUrl),
    };
}

type PageProps = {
    params: Promise<{ id: string }>;
};

export default async function PhotoPage({ params }: PageProps) {
    const { id } = await params;
    const photos = await loadAllPhotos();
    const photo = photos.find((p) => p.id === id) ?? null;
    // 回遊リンク（同投稿者/同場所/前後）をビルド時に計算して静的HTMLに焼き込む。
    // クライアント取得を待たずにクローラーが内部リンクを辿れるようにする（SEO）。
    // **リンクに要る項目だけ渡す。** 丸ごと渡すと、説明も EXIF もタグも
    // 付いた写真オブジェクトが最大18個、**全写真ページの HTML に**埋め込まれる
    // （RSC ペイロード）。組み立ては `initialRelatedFor` に置いてある
    // ——ここに `map(slimForLinks)` と書くと、**1つ消しても誰も気づかない**
    const initialRelated = photo ? initialRelatedFor(photo, photos, 8) : undefined;
    // 「この写真を見て撮影」の元の写真。**公開の一覧に居るときだけ**（非公開・削除・
    // 絞った写真は居ない）。静的HTMLにも焼く（写真から写真への内部リンクになる）
    const inspired = inspiredSourceFor(photo, photos);
    // 撮影スポット: 本人が選んだ `spotId`、無ければ撮影地の名前と位置から自動で結んだ先
    // （`lib/utils/spotAutoLink.ts`・2026-10-31 判断 journey.photo-ios#425）。
    // `rule` は外した写真でも決まりだけの答え（本人に「外しています・元に戻す」を出すため）
    const rule = photo && !photo.spotId && photo.published !== false ? ruleSpotIdFor(photo) : null;
    // 公開の写真だけ（`rule` と同じ守り。表 `autoLinksFor` も非公開を入れない）
    const auto = photo && photo.published !== false ? autoSpotIdForPhoto(photo) : null;
    const spotId = photo?.spotId || auto || undefined;
    const ruleLink = rule ? spotLinkForPhoto(rule) : null;
    return (
        <PhotoPageClient
            photoId={id}
            initialPhoto={photo ?? undefined}
            initialRelated={initialRelated}
            initialAuthorShelf={photo ? authorShelf(photo, photos) : null}
            // **台帳はここで解く。** 画面へ渡すのは表示に要る項目だけ
            // （`"use client"` から台帳を読むと全文がチャンクに載る）
            spotLink={spotLinkForPhoto(spotId)}
            // 「次のゴールデンアワー」をスポットの土地の時計で言う（台帳はここで解く）
            spotTimeZone={spotTimeZoneForPhoto(spotId)}
            initialInspired={inspired ? toInspiredLink(inspired) : null}
            // 近くの撮影スポット（公開済みの撮影地ガイドを近い順に数件・距離は出さない）。静的HTMLに焼く
            // ＝写真ページから撮影地ガイドへの内部リンク（2026-10-22）
            nearbySpots={photo ? nearbySpotsForPhoto({ ...photo, spotId }) : []}
            spotAuto={ruleLink ? { name: ruleLink.name, off: photo?.spotAuto === "off" } : null}
        />
    );
}
