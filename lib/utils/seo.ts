// lib/utils/seo.ts
// SEO設定と構造化データ生成用のユーティリティ
import { spacelessName } from "./nameVariants";
import { personNodeId } from "./personId";
import { metaText } from "./metaText";
import { signedUrlExpiry } from "./signedImage";
import { titleWidth } from "./titleWidth";
import { displayTitle, photoOwnTitle, photoTitleFor } from "./photoTitle";

/**
 * 公開する画像URLを、**サイトのドメインに揃える**。
 *
 * 保存されている値は CloudFront の既定ドメインのことがあり（`api-user/src/upload.ts` の `canonicalUploadUrl`。
 * **これから上がる写真も**）、そのまま出すと、同じ写真が検索エンジンに2つのホストの別々の画像に見える。
 * 移行を流しても次の投稿からまた割れるので、出す側で揃えるこの関数が恒常的な受け皿になる。
 *
 * ストーリーの動画も同じ規則で揃える。**揃えるのは自分の配信ドメインだけ**（知らないホストは触らない）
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
    // 🔴 **署名つき URL のホストは書き換えない**（2026-10-18 判断・札 #294）。
    // 署名（canned policy）は**ホストを含む URL 全体**に掛かっている。CloudFront は
    // 届いた URL と照らすので、`d1s3….cloudfront.net` で署名した URL を
    // `journey-photo.com` に揃えると、同じ配信の別名でも**必ず 403**になる
    // ——絞った写真が本人の画面で全部割れる。署名つきは本人向けの画面にしか出ず、
    // 検索・OGP に載せるものではないので、揃える理由も無い
    if (signedUrlExpiry(v) !== null) return v;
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
    // **この値を読むのは `Organization.logo` だけ**（正方形のアイコン＝ロゴ）。
    // og:image には使わない——検索結果で「写真ではなくアイコン」に見える。そちらは下の `SHARE_IMAGE`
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
    // **既定を "prod" にしない**——注入し忘れた staging のビルドが「許可する側の robots.txt」を出し、重複コンテンツになる。
    // 逆の取り違えは scripts/deploy-static-site.js の assertRobotsMatchesTarget が止める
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

/** トップの題と説明。**サイト名「Journey Photo」は owner が決めるので変えない** */
export const HOME_TITLE = "Journey Photo | 旅の写真と観光スポットのフォトギャラリー";
export const HOME_DESCRIPTION = `${siteConfig.description}観光スポットの見どころと、季節ごとの撮影の案内も載せています。`;

/**
 * **サイトの代表画像（共有カード・検索結果の1枚）**。投稿に左右されない固定の1枚（札 journey.photo-ios#432）。
 * 黒地にワードマーク・明朝の見出し・真鍮の眉ラベル、右に銀山温泉の写真（運営者がサイトに投稿したもの）。
 * **差し替えるときは名前も変える**（SNS は画像を URL で覚える）。前の `journey-photo.jpg` は、
 * すでに共有された投稿が指しているので残す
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
 * **トップの構造化データ**（ImageGallery）。**代表の1枚（`primaryImageOfPage`・`image` の先頭）は固定の代表画像**
 * ——og:image だけ固定にしても、ここの先頭が選ばれうる（#432）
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
    // **説明はこのページの言語で1本だけ**（無いときだけもう一方）。2言語を `/` で繋いだ文字列は、
    // どちらの言語としても読めない。題の別言語は `alternateName` が持つ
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

    // **2枚目以降も機械に見せる**（1投稿に複数枚）。表紙（`contentUrl`）との役割が混ざらない `associatedMedia` で。
    // **題も説明も持たせない**——表紙が名乗っている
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
    // **`license` と `acquireLicensePage` は出さない（2026-11-25 owner 承認）。** 投稿写真の著作権は投稿者のもので、
    // 出すと使ってよい写真に見える。作者・表示の文字・著作権の表示は残す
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

    // 作者。`photographer` が無ければ `displayName`（creditText と同じ値）。
    // **`author` も出し、`url` でプロフィールへ結ぶ**——名前だけでは同姓同名と区別が付かない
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
    
    // dateCreated は「撮った日」、datePublished（公開日）は登録日時。
    // **createdAt にフォールバックしない**——分からないなら黙る（嘘を機械可読で配らない）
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
 * **Safari のアプリの帯（Smart App Banner）に渡す値**（札 journey.photo-ios#666）。`app-argument` は頁の canonical と同じ URL。
 * Next は `itunes` を**オブジェクトごと差し替える**ので、canonical を書く頁は必ずここを通して `itunes` も一緒に書く
 * （`app/__tests__/smartAppBanner.test.ts` が突き合わせる）。URL が無いときは App ID だけ
 */
export function appItunes(url?: string | null): { appId: string; appArgument?: string } {
    return url ? { appId: siteConfig.iosAppId, appArgument: url } : { appId: siteConfig.iosAppId };
}

/** App Store のアプリの頁（`siteConfig.iosAppId` から組む。`AppInstallCard` の `APP_STORE_URL` と同じ） */
export const APP_STORE_PAGE_URL = `https://apps.apple.com/jp/app/id${siteConfig.iosAppId}`;

/**
 * サイト全体の構造化データ（Organization）。**全ページに出す**（`app/layout.tsx`）——名前の似た別のサービスと混ぜて
 * 説明されていたため（札 journey.photo-ios#525）。`sameAs` に足すのは、実在を確かめた公式の頁だけ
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

/** ItemList 構造化データを生成（一覧ページ用）。**そのページに実際に並んでいるリンクだけ**を渡す */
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
 * ログイン後に使う画面のメタデータ（各セグメントの layout.tsx から使う）。
 * 持たせないとルートのものを継承し、canonical がトップページを指す
 */
/**
 * フィードの場所（`<link rel="alternate" type="application/rss+xml">`）。
 * **`alternates` を書くページは、必ずこれを混ぜること**——Next は `alternates` を**オブジェクトごと差し替える**ので、
 * 子が canonical だけ書くとフィードの宣言が消える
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


/** 配下に複数ページを持つセグメント用。canonical は持たせない（子のページも同じ URL を正規だと名乗ることになる） */
/**
 * 「検索結果に出す」ページの robots。**`robots` はオブジェクトごと差し替わる**ので、子が手書きすると
 * `app/layout.tsx` の googleBot の指定（`max-image-preview: large` など）が消える。**ここから引く**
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
 * 検索に出すか出さないかで分かれるページの robots。**三項で `undefined` を返さず、ここを通す**
 * ——Next は、キーが在れば値が `undefined` でも親を上書きする
 */
export function pageRobots(indexable: boolean) {
    return indexable ? INDEXABLE_ROBOTS : NOINDEX_FOLLOW_ROBOTS;
}

export function noindexMetadata(title: string) {
    return {
        title,
        // canonical は出さない。書くと子のページにも継承され、省くとルートの canonical を継承する。
        // null を渡すと <link rel="canonical"> 自体が出なくなる
        alternates: { canonical: null },
        robots: { index: false, follow: true },
    };
}
