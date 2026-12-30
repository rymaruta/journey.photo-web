// lib/utils/seo.ts
// SEO設定と構造化データ生成用のユーティリティ
import { spacelessName } from "./nameVariants";
import { personNodeId } from "./personId";
import { metaText } from "./metaText";
import { titleWidth } from "./titleWidth";
import { displayTitle, photoOwnTitle, photoTitleFor } from "./photoTitle";

/**
 * 公開する画像URLを、**サイトのドメインに揃える**。
 *
 * **同じ写真が2つのホストで出ていた。** 実ビルド（2026-09-12）:
 *
 *     sitemap-images.xml の <image:loc>  30件 = journey-photo.com 19 + d1s3….cloudfront.net 11
 *     og:image                           138ページ = 69 + 69
 *
 * どちらも**同じ CloudFront ディストリビューション**（`EYRLTGCPOS9E4`）の
 * 別名で、返るバイトは同一。それでも検索エンジンには**別々の画像**に見える
 * ので、画像検索の評価が2つに割れ、しかも半分は正規のドメインではない側に
 * 付く（実データの30枚で 19 / 11 に割れている。下の「訂正」も読むこと）。
 *
 * **保存済みのデータは書き換えない。** 移行（`scripts/normalize-image-urls.js`）
 * も用意してあるが、本番のDBを触るのは owner の判断で、しかも**出す側で
 * 揃えれば SEO の問題はそれで解ける**（宣言するURLが1つになる）。
 * ここは「出すときに揃える」側。
 *
 * **訂正（2026-09-13・コードを読んで確かめた）。** 「保存側は直ったので
 * これは後片付け」は**写真の本体URLには当てはまらない**:
 *
 *     api-user/src/upload.ts   `canonicalUploadUrl(publicUrl, CLOUDFRONT_URL)`
 *     api/src/upload.ts        `${CLOUDFRONT_URL}/${key}`
 *     deploy-api.yml           本番の cloudfrontUrl は CloudFront の既定ドメイン
 *
 * ＝**これから上がる写真も既定ドメインで保存される**。直っているのは
 * ビルドが作る派生（`generate-thumbnails.js` は `PUBLIC_BASE_URL` を優先）
 * の方だけ。つまり移行を1回流しても、次の投稿からまた割れる
 * ——**出す側で揃えるこの関数が、恒常的な受け皿**になる。
 *
 * **画像以外にも使う。** ストーリーの動画（`<video src>`）も同じ
 * `/uploads/**` から同じ配信で出るので、同じ規則で揃える
 * （別名の関数は作らない——同じ規則を2つの名前で持たない）。
 *
 * **揃えるのは自分の配信ドメインだけ。** 知らないホストは触らない
 * （曲のアートワークなど、別のところから来るURLがある）。
 */
const CDN_HOST = (() => {
    try {
        return new URL(process.env.NEXT_PUBLIC_CLOUDFRONT_URL || "").host;
    } catch {
        return "";
    }
})();

export function publicImageUrl(src: string | undefined): string {
    const v = (src ?? "").trim();
    if (!v) return "";
    const base = process.env.NEXT_PUBLIC_SITE_URL || "https://journey-photo.com";
    if (!/^https?:\/\//i.test(v)) return `${base}${v.startsWith("/") ? "" : "/"}${v}`;
    try {
        const u = new URL(v);
        if (CDN_HOST && u.host === CDN_HOST) {
            const site = new URL(base);
            u.protocol = site.protocol;
            u.host = site.host;
            return u.toString();
        }
        return v;
    } catch {
        return v;
    }
}

export const siteConfig = {
    name: "Journey Photo | 旅フォトギャラリー",
    // owner の判断（2026-09-20）: 「作品集」の声をやめ、眺めるのが主役の言葉に。
    // 「見るだけでもOK」のような許可・招待の言い方は入れない（読む人が何も
    // 求められていないと感じる順番にする）。検索語（旅行写真・風景・フォトギャラリー）は残す
    description: "旅の写真を、気軽に眺めて、気軽に載せられるフォトギャラリー。国内外の旅行写真、風景、街、食べ物、日常のひとこまが集まっています。",
    descriptionEn: "A travel photography gallery capturing journeys, landscapes, and everyday moments.",
    url: process.env.NEXT_PUBLIC_SITE_URL || "https://journey-photo.com",
    // **写真が1枚も無いときの落とし先。** 以前ここに
    // `/images/og-image.jpg` と書いてあったが、そのファイルは
    // **リポジトリにもビルド成果物にも存在しない**（git の全履歴にも
    // 一度も現れない）。16ページがこの URL を OGP 画像として出しており、
    // トップを SNS に貼っても画像が出なかった。
    // 2026-10-31: 共有カード・検索結果の1枚は固定の代表画像（下の `SHARE_IMAGE`）に替えた。
    // **この値を読むのは `Organization.logo` だけ**（正方形のアイコン＝ロゴとして正しい）。
    // og:image には使わない——正方形のアイコンは検索結果で「写真ではなくアイコン」に見える
    ogImage: "/icon-512.png",
    twitterHandle: "@JourneyPhoto",
    // iOS アプリ（App Store「Journey Photo — 旅の写真」）の App ID。
    // Safari のページ上部に「アプリで開く／入手」の帯（Smart App Banner）を出すのに使う
    // （`app/layout.tsx` の `itunes`）。2026-09-28 から公開中（2026-10-07 に iTunes の検索の口で確かめた）
    iosAppId: "6814335283",
    author: "Journey Photo",
    // `en` は落とした。参照していたのは `og:locale:alternate` だけで、
    // 英語版の URL は存在しない（言語切替は `6d72bfb` で削除済み）
    locale: {
        ja: "ja_JP",
    },
    // 環境名（prod / staging）。ビルド時に注入する。robots.txt の出し分けに使う。
    //
    // **既定を "prod" にしない。** ここが最後まで残っていた「本番への
    // フォールバック」で、よりによってクロール許可の切り替えだった。
    // 注入し忘れたビルドは「許可する側の robots.txt」を出すので、
    // staging の内容が本番と同じURLの重複コンテンツとして拾われる。
    // 未設定なら prod ではない扱い＝全面拒否に倒す。
    //
    // 逆側（本番なのに拒否を出してしまう取り違え）は、
    // scripts/deploy-static-site.js の assertRobotsMatchesTarget が
    // アップロード直前に止める。
    envName: process.env.NEXT_PUBLIC_ENV_NAME || "",
    // 計測（すべて公開情報・ページソースに出る値）。未設定なら何も出さない。
    // 既定値は置かない。以前は本番の GA4 ID が既定だったため、
    // staging のアクセスが本番の解析に混ざる状態だった。
    gaId: process.env.NEXT_PUBLIC_GA_ID || "",                       // GA4 測定ID（公開情報）
    plausibleDomain: process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN || "", // Plausible を使う場合のドメイン（GA未使用時）
    gscVerification: process.env.NEXT_PUBLIC_GSC_VERIFICATION || "", // Google Search Console のメタタグ確認トークン
    // 問い合わせ先（プライバシーポリシーに掲載）。AdSense の審査では連絡手段が見られる。
    contactEmail: process.env.NEXT_PUBLIC_CONTACT_EMAIL || "",
    // AdSense のパブリッシャーID（ca-pub-...）。設定するまで広告タグは出力しない。
    adsenseClientId: process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID || "",
    bingVerification: process.env.NEXT_PUBLIC_BING_VERIFICATION || "", // Bing の msvalidate.01
};

/**
 * トップの題と説明（2026-11-18・検索から人を呼ぶ）。
 * 題は「Journey Photo | 旅フォトギャラリー」で「観光スポット」の語が無く、観光スポットの頁（約4,500か所）を持つことが
 * 検索結果から分からなかった。**サイト名「Journey Photo」は owner が決めるので変えず**、後ろの言い方だけ替える。
 * 説明は owner の文（`siteConfig.description`・2026-09-20）の後ろに、観光スポットの1文を足す
 */
export const HOME_TITLE = "Journey Photo | 旅の写真と観光スポットのフォトギャラリー";
export const HOME_DESCRIPTION = `${siteConfig.description}観光スポットの見どころと、季節ごとの撮影の案内も載せています。`;

/**
 * **サイトの代表画像（共有カード・検索結果の1枚）**——2026-10-31 判断（札 journey.photo-ios#432 の 4）。
 *
 * それまでトップ・`/map`・`/q`・404 などは `resolveOgImage`（ビルド時の**一番新しい公開写真**）を
 * og:image・twitter:image に出していた。結果、トップの共有カードと Google の検索結果に、そのとき
 * 最新の利用者の投稿（2026-10-31 はスーパーのぶどう・値札つき）がそのまま出ていた。
 * サイトの顔は**投稿に左右されない固定の1枚**にする。
 *
 * 画像は `public/images/og/share-ginzan.jpg`（1200×630）。黒地にワードマーク・明朝の見出し・
 * 真鍮の眉ラベル（真鍮と字は黒地の上だけ、写真の上には何も置かない）、右に銀山温泉の写真。
 * 写真は運営者がサイトに投稿したもの（2026-12-29 owner。前は Wikimedia Commons の別の人の写真だった）。
 * **差し替えるときは名前も変える**（SNS は画像を URL で覚える）。前の `journey-photo.jpg` は、
 * すでに共有された投稿が指しているので残す。
 */
export const SHARE_IMAGE = {
    path: "/images/og/share-ginzan.jpg",
    width: 1200,
    height: 630,
    alt: "Journey Photo — 旅の写真を、気軽に眺める。",
    /** 右の写真の出し手（構造化データの `creditText` と `creator`。Search Console が `creator` を求める） */
    photoCredit: "Journey Photo",
} as const;

/** 代表画像の絶対 URL（og:image・twitter:image） */
export function shareImageUrl(): string {
    return `${siteConfig.url}${SHARE_IMAGE.path}`;
}

/** `openGraph.images` にそのまま渡す形（寸法つき） */
export function shareOgImage() {
    return { url: shareImageUrl(), width: SHARE_IMAGE.width, height: SHARE_IMAGE.height, alt: SHARE_IMAGE.alt };
}

/** 共有カード（Open Graph）。画像を渡さなければサイトの代表画像 */
export function openGraphOf({ url, title, description, image = shareOgImage(), type = "website" }: {
    url: string;
    title: string;
    description: string;
    image?: { url: string; width?: number; height?: number; alt?: string };
    type?: "website" | "article";
}) {
    return {
        type, locale: siteConfig.locale.ja, url, siteName: siteConfig.name,
        title, description, images: [image],
    };
}

/** 共有カードと X のカードを、同じ題・説明・画像で。**子の頁はどちらも書くこと**（書かない方は親の値が残る） */
export function shareCards(card: Parameters<typeof openGraphOf>[0]) {
    const openGraph = openGraphOf(card);
    return {
        openGraph,
        twitter: {
            card: "summary_large_image" as const, title: card.title, description: card.description,
            images: [openGraph.images[0].url], creator: siteConfig.twitterHandle,
        },
    };
}

/** 構造化データの `ImageObject`（トップの `primaryImageOfPage` など） */
export function shareImageObject() {
    return {
        "@type": "ImageObject",
        contentUrl: shareImageUrl(),
        url: shareImageUrl(),
        width: SHARE_IMAGE.width,
        height: SHARE_IMAGE.height,
        caption: SHARE_IMAGE.alt,
        creditText: SHARE_IMAGE.photoCredit,
        creator: { "@type": "Organization", name: SHARE_IMAGE.photoCredit, url: siteConfig.url },
    };
}

/**
 * **トップの構造化データ**（ImageGallery）。ギャラリーの写真の並びは残し、
 * **代表の1枚（`primaryImageOfPage`・`image` の先頭）は固定の代表画像**にする。
 * Google は「代表として選ぶ画像」を `primaryImageOfPage`・主な対象の `image`・og:image から取るので、
 * og:image だけ固定にしても、ここの先頭（新着の投稿）が選ばれうる（2026-10-31・#432）
 */
export function generateHomeStructuredData(
    photos: Parameters<typeof generateStructuredData>[0],
) {
    const gallery = generateStructuredData(photos);
    const primary = shareImageObject();
    return {
        ...gallery,
        primaryImageOfPage: primary,
        thumbnailUrl: primary.contentUrl,
        image: [primary, ...gallery.image],
    };
}

/**
 * 写真の作者（`Person`）。写真ページの `creator` / `author` と、ギャラリー（`ImageGallery`）の各画像の
 * `creator` が**同じ作り**になるよう1か所に置く。作者名が無ければ `null`（空の作者を名乗らない）。
 */
export function photoCreatorNode(photo: { photographer?: string; displayName?: string; userId?: string }): Record<string, unknown> | null {
    const credit = photo.photographer || photo.displayName;
    if (!credit) return null;
    const person: Record<string, unknown> = { "@type": "Person", name: credit };
    // 空白を詰めた別表記も添える（「丸田 竜平」→「丸田竜平」）。プロフィールの `Person` と同じ規則
    const alt = spacelessName(credit);
    if (alt) person.alternateName = alt;
    if (photo.userId) {
        const profileUrl = `${siteConfig.url}/users/${photo.userId}`;
        person.url = profileUrl;
        // `/users/<id>` の `Person` と同じ節点だと名乗る
        person["@id"] = personNodeId(profileUrl);
    }
    return person;
}

/**
 * 構造化データ（JSON-LD）を生成 - ギャラリーページ用
 */
export function generateStructuredData(
    photos: Array<{
        id: string;
        title?: string | { ja?: string; en?: string };
        src: string;
        location?: string;
        /** 作者（写真ページの `creator` と同じ決め方: `photographer` → `displayName`） */
        photographer?: string;
        displayName?: string;
        userId?: string;
    }>,
    // タグ・撮影地・カテゴリのページも同じ関数を使う。渡さないと
    // **約35個のURLが「自分はトップページだ」と申告する**（name も
    // description も url も siteConfig 直書きだった）。
    // 正しい値は CollectionPage.tsx が既に組み立てている。
    page?: { name?: string; description?: string; url?: string },
) {
    return {
        "@context": "https://schema.org",
        "@type": "ImageGallery",
        name: page?.name || siteConfig.name,
        description: page?.description || siteConfig.description,
        url: page?.url || siteConfig.url,
        image: photos
            .filter((photo) => photo.id && photo.src)
            .map((photo) => {
                const imageUrl = publicImageUrl(photo.src);
                return {
                    "@type": "ImageObject",
                    "@id": `${siteConfig.url}/photo/${photo.id}`,
                    contentUrl: imageUrl,
                    // **`@id` が写真ページと同じなので、名前も写真ページと揃える**
                    // （`photoTitleFor`）。生の題のままだと、題の無い写真が `""`、
                    // 旧い既定値の写真が「無題」を名乗り、同じ `@id` について
                    // 写真ページの `ImageObject.name`（「<撮影地>の写真」）と食い違う
                    name: photoTitleFor(photo, "ja").text,
                    // 作者。Search Console の「画像メタデータ」は `creator` を推奨している。
                    // 写真ページと同じ節点（`@id`）なので、同じ作者を名乗る（`photoCreatorNode`）
                    ...(photoCreatorNode(photo) ? { creator: photoCreatorNode(photo) } : {}),
                };
            }),
    };
}

/**
 * 個別写真ページ用の構造化データを生成
 */
export function generatePhotoStructuredData(photo: {
    id: string;
    title?: string | { ja?: string; en?: string };
    description?: string | { ja?: string[]; en?: string[] };
    src: string;
    thumbSrc?: string;
    tags?: string[];
    photographer?: string;
    displayName?: string;
    /** 投稿者。`author` をその人のプロフィールへ結ぶのに使う */
    userId?: string;
    license?: string;
    copyrightOwner?: string;
    copyrightYear?: string;
    location?: string;
    coords?: { lat: number; lng: number };
    /** 座標が地名から引いたおおよその値（街の中心）なら true。GeoCoordinates には出さない */
    geoApprox?: boolean;
    /** 撮影日（EXIF 由来）。dateCreated はこちらを使う */
    date?: string;
    createdAt?: string;
    updatedAt?: string;
    width?: number;
    height?: number;
    /** 2枚目以降（1投稿に複数枚）。表紙は `src` */
    extraImages?: readonly { src: string }[];
}, locale: "ja" | "en" = "ja") {
    const titleOf = (loc: "ja" | "en") =>
        typeof photo.title === "string" ? photo.title : photo.title?.[loc] || "";
    const descOf = (loc: "ja" | "en") => {
        if (typeof photo.description === "string") return photo.description;
        const arr = photo.description?.[loc];
        return Array.isArray(arr) ? arr.join(" ") : "";
    };
    const other: "ja" | "en" = locale === "ja" ? "en" : "ja";
    // 「無題」（旧い既定値）は題として扱わない（`photoTitle.ts`）
    const title = photoOwnTitle(photo, locale);
    const altTitle = displayTitle(titleOf(other));
    // **説明はこのページの言語で1本だけ。**
    //
    // 以前は日英を `" / "` で併記していた（「両言語のクエリで拾えるように」）。
    // 実ビルドの JSON-LD はこうなっていた:
    //
    //     description: "北海道にも春が訪れ… / Spring has come to Hokkaido…"
    //
    // 同じページの `<meta name="description">` は**日本語だけ**を出して
    // いる。schema.org の
    // `description` は「そのものの説明」で、2言語を `/` で繋いだ文字列は
    // どちらの言語としても読めない。`locale` は `ja` 固定で英語ページは
    // 存在しないので（`og:locale:alternate` も同じ理由で撤去済み）、
    // このページの言語を出し、無いときだけもう一方に落とす。
    //
    // **英語がサイトから消えたわけではない**——写真ページは `sr-only` の
    // 英語ブロックを静的HTMLに持つ（実ビルドで28/30）。そこをどうするかは
    // 別の判断として残している。
    //
    // **題の別言語は捨てていない**——`alternateName` が持つ（あちらは
    // 「別の呼び名」を置く正しい場所で、混ぜ物にならない）。
    // 1行に均す（`metaText` の説明を参照）。JSON-LD の description と
    // caption、画像サイトマップの caption がここから出る
    const description = metaText(descOf(locale) || descOf(other));

    const imageUrl = publicImageUrl(photo.src);

    const structuredData: Record<string, unknown> = {
        "@context": "https://schema.org",
        "@type": "ImageObject",
        "@id": `${siteConfig.url}/photo/${photo.id}`,
        contentUrl: imageUrl,
        // 名前が無い写真は実在する（`sanitizeTitle` は空なら属性ごと消す）。
        // `""` を出すと、同じページのパンくずが出す名前と食い違う。
        // **「無題」とも名乗らない**——撮影地から「板橋区の写真」と組む
        // （`photoTitleFor`。パンくず・`<title>` と同じ決め方）
        name: photoTitleFor(photo, locale).text,
        ...(altTitle && altTitle !== title ? { alternateName: altTitle } : {}),
        // **説明が無いときにサイトのキャッチコピーを名乗らない。**
        // 「この写真の説明はサイトの宣伝文です」と機械可読で配ることになり、
        // 説明を空にした写真が全部同じ description を持つ。分からないなら
        // 黙る（撮影日で採ったのと同じ判断）
        ...(description ? { description } : {}),
        ...(description ? { caption: description } : {}),
        url: `${siteConfig.url}/photo/${photo.id}`,
        representativeOfPage: true,
    };

    // **2枚目以降も機械に見せる**（1投稿に複数枚）。
    //
    // 複数枚にすると `/photo/<id>` のページ数は減るが、**画像の数は減らさない**
    // ——owner に「ページ数は減っても画像の数は減らない」と言って始めた分。
    // `associatedMedia` は「このものに結び付いたメディア」で、表紙
    // （`contentUrl` ＋ `representativeOfPage: true`）との役割が混ざらない。
    //
    // **題も説明も持たせない。** この投稿の題・説明は表紙が名乗っていて、
    // 同じ文字列を N 回並べても機械に新しいことは伝わらない（`@id` の無い
    // 無名の節点を増やすだけ＝`eee01816` で潰した形）。URL だけを出す。
    if (photo.extraImages && photo.extraImages.length > 0) {
        structuredData.associatedMedia = photo.extraImages
            .filter((i) => typeof i?.src === "string" && i.src)
            .map((i) => ({
                "@type": "ImageObject",
                "@id": `${siteConfig.url}/photo/${photo.id}#${publicImageUrl(i.src)}`,
                contentUrl: publicImageUrl(i.src),
            }));
    }

    // Google 画像検索向けメタデータ（データがある項目だけ出力）
    if (photo.thumbSrc) {
        structuredData.thumbnailUrl = publicImageUrl(photo.thumbSrc);
    }
    if (photo.tags && photo.tags.length > 0) {
        structuredData.keywords = photo.tags.join(", ");
    }
    // **`license` と `acquireLicensePage` は出さない（2026-11-25 判断・owner 承認）。**
    //
    // Google 画像検索は `license` があると「ライセンス可能」の印を付け、
    // `acquireLicensePage` を「使用許可の取り方が分かる頁」として案内する。
    // 投稿写真の著作権は投稿者のもの（利用条件「5. 投稿された内容の権利」）で、
    // このサイトは他人の写真の使用を許していない（「他人の写真は、その人のもの」）。
    // 2026-10-28 に Search Console の「画像メタデータ」の指摘に合わせて規約の頁を
    // license として出していたが、使ってよい写真に見えるのでやめた。
    // 作者（creator と author）、表示の文字（creditText）、著作権の表示（copyrightNotice）は残す。
    // 権利表記（自由文OKのフィールド）
    const credit = photo.photographer || photo.displayName;
    if (credit) structuredData.creditText = credit;
    // 著作権表示。自由文の license（URL でないもの）・明示の権利者が無ければ、投稿者の名前で
    // 「© 名前」と出す（規約どおり著作権は投稿者にある）
    const copyright = photo.license && !/^https?:\/\//.test(photo.license)
        ? photo.license
        : (photo.copyrightOwner
            ? `© ${photo.copyrightYear ?? ""} ${photo.copyrightOwner}`.replace(/\s+/g, " ").trim()
            : (credit ? `© ${credit}` : ""));
    if (copyright) structuredData.copyrightNotice = copyright;

    // 作者。photographer だけを見ていたため、実データ（30件中0件）では
    // 一度も出力されていなかった。creditText 側は displayName に落ちているので、
    // 同じ値を使う（「クレジットはあるのに作者は空」という状態をやめる）。
    //
    // **`author` も出す。そして `url` でプロフィールへ結ぶ。**
    //
    // 一度は `creator` だけだった。`creator` も正しい語だが、**人名で
    // 探されたときに効くのは「この30ページは同じ人のもの」と機械に
    // 言えること**で、そのための標準の語は `author`（`ImageObject` は
    // `CreativeWork` なので両方使える）。しかも名前を書くだけでは
    // **同姓同名と区別が付かない**——`url` を添えて初めて
    // 「`/users/<id>` に居るその人」という一つの実体を指せる。
    //
    // 実測（2026-09-12・実ビルド）: 写真ページ30枚はどれも表示名を5回
    // 出しているのに、**構造化データでは `creator` の名前だけ**で、
    // プロフィールへ結ぶものが1つも無かった（`author` も
    // `<meta name="author">` も無し）。
    const person = photoCreatorNode(photo);
    if (person) {
        structuredData.creator = person;
        structuredData.author = person;
    }
    
    if (photo.location) {
        const contentLocation: Record<string, unknown> = {
            "@type": "Place",
            name: photo.location,
        };
        
        // **おおよその座標は「撮影地点」として出さない。** 画面では
        // 「地図で見る」を消したのに、構造化データにだけ街の中心を
        // GeoCoordinates として書くと、検索エンジンにはそこで撮ったと伝わる
        if (photo.coords && !photo.geoApprox) {
            contentLocation.geo = {
                "@type": "GeoCoordinates",
                latitude: photo.coords.lat,
                longitude: photo.coords.lng,
            };
        }
        
        structuredData.contentLocation = contentLocation;
    }
    
    if (photo.width && photo.height) {
        structuredData.width = photo.width;
        structuredData.height = photo.height;
    }
    
    // dateCreated は「撮った日」。createdAt（登録日時）を入れていたため、
    // ページ本文が 2024-10-12 と表示している写真の構造化データが
    // 2026-04-12 を申告していた（実データで約1年半のずれ）。
    // datePublished（公開日）は登録日時のままでよい。
    // **createdAt にフォールバックしない。** 撮影日を持つのは30枚中8枚で、
    // 残りは「撮った日」としてアップロード日を申告していた。
    // 本文側（PhotoPageClient）も同じ理由で行ごと出さないようにしてある。
    // 分からないなら黙る方が、嘘を機械可読で配るより良い。
    if (photo.date) structuredData.dateCreated = photo.date;
    if (photo.createdAt) structuredData.datePublished = photo.createdAt;

    if (photo.updatedAt) {
        structuredData.dateModified = photo.updatedAt;
    }

    return structuredData;
}

/** サイトを運営する組織の節点の `@id`（WebSite の `publisher` が指す） */
export const ORGANIZATION_ID = `${siteConfig.url}/#organization`;

/**
 * **Safari のアプリの帯（Smart App Banner）に渡す値**（2026-11-20 owner 判断・札 journey.photo-ios#666）。
 *
 * `<meta name="apple-itunes-app" content="app-id=…, app-argument=…">` になる。`app-argument` は
 * アプリが入っている人が帯の「開く」を押したときにアプリへ渡る URL で、**頁の正規の URL（canonical）と同じもの**を渡す。
 * Next のメタデータは `itunes` を**オブジェクトごと差し替える**ので、canonical を書く頁は必ずここを通して
 * `itunes` も一緒に書く（`app/__tests__/smartAppBanner.test.ts` が突き合わせる）。URL が無いときは App ID だけ
 */
export function appItunes(url?: string | null): { appId: string; appArgument?: string } {
    return url ? { appId: siteConfig.iosAppId, appArgument: url } : { appId: siteConfig.iosAppId };
}

/** App Store のアプリの頁（`siteConfig.iosAppId` から組む。`AppInstallCard` の `APP_STORE_URL` と同じ） */
export const APP_STORE_PAGE_URL = `https://apps.apple.com/jp/app/id${siteConfig.iosAppId}`;

/**
 * サイト全体の構造化データ（Organization）を生成。**全ページに出す**（`app/layout.tsx`）。
 *
 * 2026-11-11 判断（journey.photo-ios#525）: Google の AI の概要で、名前の似た別のサービスと
 * 混ぜて説明されていた（owner の検索画面で確認）。「Journey Photo とは何か」を機械に
 * はっきり渡すため、トップだけでなく全ページに出し、短い名前・別表記・App Store の頁
 * （`sameAs`＝同じ実体を指す外のURL）を持たせ、WebSite の `publisher` から `@id` で結ぶ。
 * 公式の SNS は、実在を確かめたものだけ `sameAs` に足す（未確認の口は置かない）。
 */
export function generateOrganizationStructuredData() {
    return {
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": ORGANIZATION_ID,
        name: SITE_SHORT_NAME,
        alternateName: SITE_ALTERNATE_NAMES.filter((n) => n !== SITE_SHORT_NAME),
        url: siteConfig.url,
        description: siteConfig.description,
        // **実在するファイルを指す。** ここも `/images/og-image.jpg`
        // （リポジトリにもビルド成果物にも無い）を指していた。ロゴは
        // 「一番新しい写真」では意味が通らないのでアイコンを使う
        // （パスは `siteConfig.ogImage` の1か所から引く。512×512 の正方形）
        logo: {
            "@type": "ImageObject",
            url: `${siteConfig.url}${siteConfig.ogImage}`,
            width: 512,
            height: 512,
        },
        sameAs: [APP_STORE_PAGE_URL],
    };
}

/**
 * BreadcrumbList構造化データを生成
 */
export function generateBreadcrumbStructuredData(items: Array<{ name: string; url: string }>) {
    return {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: items.map((item, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: item.name,
            item: item.url,
        })),
    };
}

/**
 * ItemList 構造化データを生成（一覧ページ用）。
 *
 * 項目は**そのページに実際に並んでいるリンクだけ**を渡す（画面に無いものを
 * 構造化データにだけ載せない）。形は `generateBreadcrumbStructuredData` と同じ
 * `ListItem`（`position` は1から）。
 */
export function generateItemListStructuredData(
    name: string,
    items: Array<{ name: string; url: string }>,
) {
    return {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name,
        numberOfItems: items.length,
        itemListElement: items.map((item, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: item.name,
            url: item.url,
        })),
    };
}

/** サイトの短い名前（Organization の `name`） */
export const SITE_SHORT_NAME = "Journey Photo";

/**
 * 検索結果の題の上限（全角換算。半角は 0.5）。観光スポット・テーマ・食べ物の頁と同じ 33。
 * 2026-11-25: 「今日の日の出」47頁と教科書の頁が、後ろのサイト名を含めて 33 を超えていた（札の SEO の観点 M1）
 */
export const TITLE_MAX_WIDTH = 33;

/** ルートの `title.template`（`app/layout.tsx` の「%s | Journey Photo」）が後ろに付けるサイト名 */
export const SITE_TITLE_SUFFIX = ` | ${SITE_SHORT_NAME}`;

/**
 * 頁の題（metadata の `title`）。サイト名を付けても 33 に収まるときは題をそのまま返し、
 * ルートの template にサイト名を付けさせる。超えるときは `title.absolute` で返し、サイト名を付けない
 * （サイト名は検索結果の上の行に別に出るので、題の中で探される語を切らせない）
 */
export function fitTitle(title: string): string | { absolute: string } {
    return titleWidth(`${title}${SITE_TITLE_SUFFIX}`) <= TITLE_MAX_WIDTH ? title : { absolute: title };
}

/** 頁に出る `<title>` の文字（`fitTitle` の結果と、ルートの template を当てたもの） */
export function renderedTitle(title: string | { absolute: string } | null | undefined): string {
    if (title == null) return "";
    return typeof title === "string" ? `${title}${SITE_TITLE_SUFFIX}` : title.absolute;
}

/** サイト名の別表記（WebSite・Organization の `alternateName`） */
export const SITE_ALTERNATE_NAMES = [SITE_SHORT_NAME, "journeyphoto", "ジャーニーフォト"];

/**
 * WebSite構造化データを生成（検索ボックス用）
 */
export function generateWebSiteStructuredData() {
    return {
        "@context": "https://schema.org",
        "@type": "WebSite",
        // **サイト名は短い名前だけ**（2026-11-25）。Google のサイト名の文書は「短く、広く知られた名前」を
        // `name` に、ほかの呼び方を `alternateName` に置くよう書いている。以前は題と同じ
        // 「Journey Photo | 旅フォトギャラリー」で、説明つきの長い名前を申告していた。Organization の `name` とそろう
        name: SITE_SHORT_NAME,
        // **サイト名の表記ゆれ**（2026-11-11 判断 journey.photo-ios#525）。
        // 「<名前> journeyphoto」のように詰めて・カナで探す人がいる。本文に隠し語を
        // 置くのではなく、Google のサイト名の決まりどおり WebSite の
        // `alternateName` で申告する。`name` と同じものは入れない。
        // 前の名前「Journey Photo | 旅フォトギャラリー」も、呼び方の1つとして残す
        alternateName: [...SITE_ALTERNATE_NAMES.filter((n) => n !== SITE_SHORT_NAME), siteConfig.name],
        url: siteConfig.url,
        // 運営は下の Organization（2026-11-11 判断 journey.photo-ios#525）
        publisher: { "@id": ORGANIZATION_ID },
        description: siteConfig.description,
        potentialAction: {
            "@type": "SearchAction",
            target: {
                "@type": "EntryPoint",
                urlTemplate: `${siteConfig.url}/?q={search_term_string}`,
            },
            "query-input": "required name=search_term_string",
        },
    };
}

/**
 * ログイン後に使う画面（お気に入り・アップロード・管理など）のメタデータ。
 *
 * これらは "use client" のページで metadata を持てないため、ルートの
 * メタデータをそのまま継承していた。結果として **canonical がトップページを
 * 指し**、検索エンジンには「/favorites はトップと同じページ」と申告していた。
 * 中身も（ログインしないと何も出ないので）検索結果に出す価値が無い。
 *
 * 各セグメントの layout.tsx から使う。
 */
/**
 * フィードの場所（`<link rel="alternate" type="application/rss+xml">`）。
 *
 * **`alternates` を書くページは、必ずこれを混ぜること。**
 * Next のメタデータは `alternates` を**オブジェクトごと差し替える**ので、
 * ルートのレイアウトに書いても、子が `alternates: { canonical }` を返した
 * 瞬間に消える——実際、トップページがそうで**フィードの宣言が
 * どのページにも出ていなかった**（実ビルドの141枚中、出ていたのは
 * 404 の2枚だけ）。`INDEXABLE_ROBOTS` が同じ理由で同じ形にしてある
 * （あちらは `/users/<id>` が googlebot の指定を落とした）。
 */
export const FEED_ALTERNATE = {
    types: { "application/rss+xml": [{ url: `${siteConfig.url}/feed.xml`, title: siteConfig.name }] },
};

export function appPageMetadata(path: string, title: string) {
    return {
        title,
        alternates: { canonical: `${siteConfig.url}${path}` },
        itunes: appItunes(`${siteConfig.url}${path}`),
        // 検索結果に出さない。リンクは辿ってよい（サイト内の回遊は残す）
        robots: { index: false, follow: true },
    };
}


/**
 * 配下に複数ページを持つセグメント用。canonical は持たせない。
 *
 * レイアウトのメタデータは子のページにも継承される。canonical を書くと
 * /user/upload も /user/drafts も「/user が正規URL」と名乗ることになり、
 * しかも /user というページは存在しない——存在しないURLを正規URLとして
 * 申告する形になる（撮影地ページの二重エンコードで踏んだのと同じ形）。
 */
/**
 * 「検索結果に出す」ページの robots。
 *
 * **`robots` はキー単位ではなくオブジェクトごと差し替わる。**
 * `app/layout.tsx` が `googleBot: { "max-image-preview": "large" … }` を
 * 持っているのに、子が `robots: { index: true, follow: true }` とだけ書くと
 * **その拡張が消える**——実測で、`index, follow` なのに `googlebot` の
 * meta が無いのは `/users/<id>` だけだった。写真を検索に出すサイトで
 * 画像プレビューの拡大許可を落とすのは痛い。継ぐのではなく**ここから引く**。
 */
export const INDEXABLE_ROBOTS = {
    index: true,
    follow: true,
    googleBot: {
        index: true,
        follow: true,
        "max-video-preview": -1,
        "max-image-preview": "large",
        "max-snippet": -1,
    },
} as const;

/** 検索に出さないページの robots（リンクは辿らせる） */
export const NOINDEX_FOLLOW_ROBOTS = { index: false, follow: true } as const;

/**
 * 検索に出すか出さないかで分かれるページの robots。**出す側は必ず `INDEXABLE_ROBOTS`。**
 *
 * 2026-10-22（本番と GSC で確認）: スポット・県・季節・テーマ・タグ・撮影地のページが
 * `robots: indexable ? undefined : { index: false, … }` と書いていた。Next のメタデータ結合は
 * **キーが在れば値が `undefined` でも親を上書きする**ので、出す側で `max-image-preview: large` を含む
 * googlebot の指定がまるごと消えていた（`/users/<id>` で踏んだのと同じ形）。三項で `undefined` を返さず、ここを通す
 */
export function pageRobots(indexable: boolean) {
    return indexable ? INDEXABLE_ROBOTS : NOINDEX_FOLLOW_ROBOTS;
}

export function noindexMetadata(title: string) {
    return {
        title,
        // canonical は出さない。
        //
        // 書くと子のページにも継承され、/user/upload も /user/drafts も
        // 「/user が正規URL」と名乗る（しかも /user というページは無い）。
        // かといって省くと、ルートの canonical をそのまま継承して
        // 「これはトップページです」と申告する——どちらも嘘になる。
        // null を渡すと <link rel="canonical"> 自体が出なくなる。
        // 検索結果に出さないページなので、これでよい。
        alternates: { canonical: null },
        robots: { index: false, follow: true },
    };
}
