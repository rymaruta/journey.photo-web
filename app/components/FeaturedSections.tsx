"use client";

import type { Photo } from "../../lib/data/photos";
import { featuredGroups } from "../../lib/utils/featured";
import { collectionPath } from "../../lib/utils/collections";
import HomePhotoGrid from "./home/HomePhotoGrid";
import SectionHead from "./SectionHead";
import type { Locale } from "../../lib/data/photos";

/**
 * **運営が選んだ写真を、カテゴリごとに出す**（ログイン後のホームの「おすすめ」）。
 *
 * owner:「写真いちらんもいいけど、カテゴリごとのおすすめとかもほしい」
 * 「今週のおすすめなど」。選び方は**手で決める**（アプリの管理画面の
 * 「おすすめ」。Web の `/admin` は 2026-12-21 に消した）。
 *
 * 眉「運営が選んだ写真」、見出しは分類の名前（風景など）。以前はタブ「おすすめ」のすぐ下に
 * 見出し「おすすめ」が重なり、何が並んでいるかは小さい字だった（2026-12-26 の板 Home_user_sp_featured）。
 *
 * **1枚も選ばれていなければ、何も出さない。** 空の見出しだけが残る形は
 * 「準備中」と同じで、見る人の時間を取るだけ。
 *
 * **絞り込み中は出さない**（呼ぶ側の判断）——絞った結果の上に、
 * 絞りと関係ない写真が並ぶと何を見ているか分からなくなる。
 */
type Props = {
    photos: readonly Photo[];
    categoryNames: Record<string, string>;
    locale: Locale;
};

export default function FeaturedSections({ photos, categoryNames, locale }: Props) {
    const groups = featuredGroups(photos, categoryNames);
    const isJa = locale !== "en";
    return (
        <>
            {groups.map((g) => (
                <section key={g.slug} aria-labelledby={`featured-${g.slug}`} data-testid="featured-group">
                    {/* **そのカテゴリの全部へ行ける。** 選んだ写真は数枚なので、もっと見たい人の行き先が無いと行き止まりになる */}
                    <SectionHead id={`featured-${g.slug}`} eyebrow={isJa ? "運営が選んだ写真" : "Picked by our team"} title={g.label}
                                 href={collectionPath("category", g.slug)} moreLabel={isJa ? "すべて見る" : "See all"} />
                    <HomePhotoGrid gridId={`featured-${g.slug}`} photos={g.photos} locale={locale} layout="column" moreLabel={isJa ? "写真をもっと見る" : "Show more photos"} />
                </section>
            ))}
        </>
    );
}
