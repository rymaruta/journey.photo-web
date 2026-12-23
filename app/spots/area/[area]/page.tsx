import AreaBackToMap from "@/app/components/AreaBackToMap";
import type { Metadata } from "next";
import SpotIndexClient from "@/app/components/SpotIndexClient";
import { spotAreas, spotIndexItemsForArea, visibleSpotsInArea } from "@/lib/data/spotLink";
import { isPublished } from "@/lib/utils/spotGuide";
import { spotCheckedClaim } from "@/lib/data/spotPageMeta";
import { withPlaceholderParam } from "@/lib/server/staticParams";
import { appItunes, siteConfig, shareOgImage } from "@/lib/utils/seo";
import SpotTopicPage from "@/app/components/SpotTopicPage";
import { TopicChips, Lang } from "@/app/components/SpotTopicLists";
import { overseasView, areaStructuredData, spotTwitterMeta, cityLinksForPrefecture, areaIntro, topicCards, areaTitle, areaDescriptionLead } from "@/lib/data/spotTopics";
import { topicPageMetadata, spotListRobots, areaListMembers } from "@/lib/server/spotListIndexable";
import { overseasCountries } from "@/lib/data/overseasCountries";
import { OVERSEAS_SLUG } from "@/lib/data/prefectures";
import TopicFold from "@/app/components/TopicFold";
import Link from "next/link";
import { foodArea, foodHeading } from "@/lib/data/localFood";
import { ROUTES } from "@/lib/routes";

/** JSON-LD を `<script>` に埋める形（`SpotTopicPage.tsx` と同じ。`</script>` で閉じられないように） */
const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");

// 静的エクスポート: 列挙した区画のみ生成し、それ以外は 404
export const dynamicParams = false;

/**
 * **都道府県ごとの撮影スポット一覧。**
 *
 * 🔴 `/spots` に全件を並べると、台帳が伸びたぶんだけ索引が重くなる
 * （実測は `lib/data/spotLink.ts` の `SpotArea` の注記）。HTML は
 * `no-cache`（毎回たしかめる） で配るので、**訪問のたびに落ちるバイト**になる。
 * だから `/spots` は県の一覧にし、スポットはこのページに分ける。
 *
 * **公開できるスポットが1件も無い県のページは作らない**（`spotAreas` が
 * 0件の県を返さない）——押しても何も無いリンクを作らないのと同じ理由。
 *
 * ⚠️ `/spots/area/<x>` は `/spots/<slug>` と**同じ親の下**にある。
 * `area` という `slug` のスポットを台帳に入れると
 * `out/spots/area.html` がディレクトリとぶつかる。見張りは
 * `lib/data/__tests__/spotsLedger.test.ts` の予約スラッグの項。
 */
export function generateStaticParams() {
    const areas = spotAreas().map((a) => ({ area: a.slug }));
    // 0件だと `output: export` がビルドを落とすので、1件は返す
    return withPlaceholderParam(areas, "area");
}

/**
 * **1件しか無い県は検索に出さない。** そのページは中身がスポット1件の
 * 紹介と同じになり、個別ページ（固有の本文を持つ側）と食い合う。
 * `CLAUDE.md` の撮影地の線（`MIN_INDEXABLE_LOCATION` ＝ 2枚）と同じ考え方。
 *
 * 2026-12-06 判断: robots とサイトマップは、さらに狭い線（質の基準に届く観光スポットが3件以上・`spotListIndexable`）で決める。
 * この数は題と説明の言い方（「N選」と名乗るか）だけに使う
 */
const MIN_INDEXABLE_AREA = 2;

export async function generateMetadata({ params }: { params: Promise<{ area: string }> }): Promise<Metadata> {
    const { area } = await params;
    // 海外は国の一覧の頁になった（2026-10-11）ので、題・説明・OGP も国の一覧の中身から作る
    // （「海外の撮影スポット814選」と名乗ると、スポットの並ばない頁と食い違う）
    if (area === OVERSEAS_SLUG) return topicPageMetadata(overseasView());
    const found = spotAreas().find((a) => a.slug === area);
    if (!found) return { robots: { index: false, follow: true } };

    // **人が確かめた件数で検索に出すかを決める。** 下書きしか無い県のページは
    // 建てるが `noindex`。題も「N選」と名乗らない（運営が調べたと読める）
    const indexable = found.publishedCount >= MIN_INDEXABLE_AREA;
    const drafts = found.count - found.publishedCount;
    // **「検索に出すか」と「下書きと名乗るか」は別の条件。** 確かめた1件だけの県は
    // noindex だが下書きではない——同じ条件で分けると「（下書き・1件）」と嘘を名乗る
    // （下書きを建てなくなった 2026-09-25 に、公開済み4県が全部これになった）
    // 「N選」「運営が調べた」に数えるのは**人が確かめた件数だけ**。下書きは別に数える
    // 🔴 行ごとに `spotAreaOf` で絞らない（下の説明の注記）。並べるスポットは1回だけ取る
    const spots = visibleSpotsInArea(found.slug);
    // 名所の名前はテーマの頁と同じ並び（`topicCards`・写真のあるものが先）から取る。画面の一覧は台帳の順のまま。
    // **公開済みの行だけ**から取る——N（`publishedCount`）と同じ線。下書きを建てる設定（`BUILD_DRAFT_SPOTS`）に
    // 戻したとき、下書きの名所が題に載ったり、下書きの写真だけで「写真と」と名乗ったりしないように
    const cards = topicCards(spots.filter(isPublished));
    // 2026-11-23（#701・owner OK）: 「岡山県の写真と観光スポット55選｜備中松山城、醍醐桜ほか」。
    // テーマの頁と同じくサイト名の template を外した完全な形（下の `title: { absolute }`）
    const title = indexable
        ? areaTitle(found.name, found.publishedCount, cards)
        : drafts === 0
            ? `${found.name}の観光スポット（${found.publishedCount}件）`
            : `${found.name}の観光スポット（下書き、${found.count}件）`;
    const description = indexable || drafts === 0
        // 2026-11-23（#701）: 頭を「〇〇の観光スポットN か所を写真で紹介。A、B、Cなど。」に（検索語の「写真」と名所の名前）
        ? areaDescriptionLead(found.name, found.publishedCount, cards)
            + (drafts > 0 ? `ほかに下書き${drafts}件。` : "")
            // 2026-10-11: 「アクセスまで、運営が調べて」は実態と違った（アクセスは出典つきで数件・
            // 人が確かめたのは数件で多くは AI 照合）。在るもの（見どころ・撮影の光）と確かめ方を書く
            + "見どころと、月ごとの日の出、日の入りなど撮影の光をまとめています。"
            // 🔴 行ごとに `spotAreaOf` で絞らない——1行ごとに台帳全体の見える判定をやり直し、
            // 1ページ約9秒・build で 60 秒超えになった（2026-10-15・`visibleSpotsInArea` の注記）
            + spotCheckedClaim(spots)
        : `${found.name}で写真を撮りに行ける場所のガイドの下書き（${found.count}件）。`
            + "運営がまだ確認していない情報を含みます。";
    const url = `${siteConfig.url}/spots/area/${found.slug}`;
    // 代表写真（2026-10-16）。共有したときに県の頁だけ絵が無かった
    const { ogImage } = areaStructuredData(found, spots);
    return {
        // 検索に出す県の題はサイト名を付けない（テーマの頁と同じ・`areaTitle`）
        title: indexable ? { absolute: title } : title,
        description,
        alternates: { canonical: url },
        itunes: appItunes(url),
        // 2026-12-06 判断: 検索に載せるかは、質の基準に届く観光スポットが3件以上並ぶかで決める（`spotListIndexable`。
        // サイトマップも同じ関数）。上の `indexable`（公開2件以上）は題と説明の言い方だけに使う
        robots: await spotListRobots(areaListMembers(found.slug)),
        openGraph: {
            type: "website", url, siteName: siteConfig.name,
            locale: siteConfig.locale.ja, title, description,
            // 写真が無ければサイトの固定の代表画像（2026-10-31 #432）
            images: [ogImage ?? shareOgImage()],
        },
        // og:image と同じ1枚（レイアウトの新着写真を残さない・2026-10-22）
        twitter: spotTwitterMeta(title, description, ogImage?.url),
    };
}

export default async function SpotAreaPage({ params }: { params: Promise<{ area: string }> }) {
    const { area } = await params;
    // 🔴 **海外は国の一覧にする**（2026-10-11）。814件を1頁に並べると約1.3MB で、HTML は
    // 訪問のたびに落ちる。スポットは国の頁（`/spots/area/overseas/<国>`）に分けた。URL はそのまま
    if (area === OVERSEAS_SLUG) {
        return <SpotTopicPage view={overseasView()} eyebrow={{ ja: "海外", en: "Outside Japan" }} countries={overseasCountries()} />;
    }
    const found = spotAreas().find((a) => a.slug === area);
    // パンくずと並べたスポットの `ItemList`（2026-10-16・切り口の頁と同じ形。県の頁だけ無かった）
    const cityLinks = found ? cityLinksForPrefecture(found.slug) : [];
    const inArea = found ? visibleSpotsInArea(found.slug) : [];
    const ld = found ? areaStructuredData(found, inArea) : null;
    // 郷土料理とお土産の頁（2026-11-23・案 B の試作）。建っている県だけ入口を出す
    const food = found ? foodArea(found.slug) : undefined;
    return (
        <>
            {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld.breadcrumb) }} />}
            {ld?.itemList && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld.itemList) }} />}
            {/* 地図から来たときだけ（マウント後・サーバーの HTML には出さない） */}
            {found && <AreaBackToMap slug={found.slug} name={found.name} />}
            <SpotIndexClient
                spots={spotIndexItemsForArea(area)}
                area={found ? { name: found.name, nameEn: found.nameEn } : undefined}
                // その県の台帳から数えた事実の導入文（2026-11-11・#527）
                intro={found ? areaIntro(inArea) : undefined}
            >
                {/* 市区町村で探す（2026-11-05・5件以上の市区町村の頁。HTML の本文に出るのでクロールの入口になる）。
                    2026-11-10 案A: 文字の札は開け閉めの段に畳む（リンクは HTML に全部残る・URL は変えない） */}
                {found && cityLinks.length > 0 && (
                    <section className="mt-10" data-testid="area-city-links">
                        <div className="border-t border-line">
                            <TopicFold id="area-by-city" title={<Lang ja={`${found.name}の市区町村で探す`} en={`Cities in ${found.nameEn}`} />} count={cityLinks.length}>
                                <TopicChips links={cityLinks} />
                            </TopicFold>
                        </div>
                    </section>
                )}
                {/* 旅のお供（2026-11-23）: 郷土料理とお土産の頁へ。料理の名前は頁の先頭の4品 */}
                {found && food && (
                    <section className="mt-10" aria-labelledby="area-food" data-testid="area-food-link">
                        <div className="border-t border-line pt-6">
                            <p aria-hidden="true" className="m-0 mb-1.5 eyebrow text-accent"><Lang ja="郷土料理" en="Local food" /></p>
                            <h2 id="area-food" className="m-0 font-serif font-bold text-white" style={{ fontSize: "22px", lineHeight: "1.3" }}>
                                <Lang ja="旅のお供" en="Local food" />
                            </h2>
                            <Link href={ROUTES.FOOD(found.slug)} prefetch={false}
                                  className="mt-3 flex flex-col gap-1 rounded-xl border border-line bg-surface p-4 hover:border-line-strong min-h-[44px]">
                                <span className="font-serif font-bold text-white" style={{ fontSize: "17px" }}>{foodHeading(found.name, food)}</span>
                                <span className="text-text-2" style={{ fontSize: "13px", lineHeight: "20px" }}>
                                    {food.dishes.slice(0, 4).map((d) => d.name).join("、")}など。郷土料理{food.dishes.length}品{food.souvenirs.length > 0 && `、お土産${food.souvenirs.length}品`}
                                </span>
                            </Link>
                        </div>
                    </section>
                )}
            </SpotIndexClient>
        </>
    );
}
