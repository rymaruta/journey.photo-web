// lib/data/spotAliases.ts
//
// **観光スポットの頁に出す「ほかの呼び名、関連する場所」。**（2026-12-15・ひゃんさん「観光スポットの一般キーワードで
// 検索されたときにもヒットされるようにして欲しい」）
//
// 台帳の別名（`aliases`）は 8,000 件あり、そのうち約7割（5,551 件）が頁のどこにも書かれていなかった
// （「清水の舞台」「音羽の滝」は清水寺の頁に無い）。頁に無い語では検索に出ない。
// 別名は RSC の中には入っていたが、画面の文には無かった。ここで選んだものを、頁の「魅力」の節に文で出す。
//
// 🔴 **台帳の別名は「ほかの呼び名」だけではない。** 中にある名所（音羽の滝、鏡湖池）、旧称、英語表記、
// 撮影者が打ちがちな綴り（「宮古 浄土ヶ浜」「ネモフィラ 長居」）が混ざる。だから見出しは「別名」と名乗らず
// 「ほかの呼び名、関連する場所」にする（どれに当たっても嘘にならない言い方）。
// 構造化データの `alternateName` には入れない（あちらは「別の名前」の意味で読まれる・英語名だけのまま）。
//
// 出さないもの:
//   - 名前、英語名、読みと同じもの、名前の中に入っているもの（「金閣寺」→「鹿苑寺（金閣寺）」）。新しい語ではない
//   - 日本語で空白を含むもの（「宮古 浄土ヶ浜」など、検索窓のための綴り）。英字の名前（「Lake Louise」）は残す
//   - 地名だけのもの（「兵庫県神戸市」「京都府」）。頁の地域の行に出ている
//   - 同じ語の重なり（折りたたんで比べる）

import type { Spot } from "./spots";
import { foldSpotText } from "../utils/spotListSearch";

/** 頁に出す数の上限（並びは台帳の順＝書いた人が大事と思った順） */
export const SPOT_ALIAS_MAX = 6;

/** 都道府県・市区町村だけでできた語（「兵庫県神戸市」「京都府」「足柄下郡箱根町」） */
const REGION_ONLY = /^(?:.{1,4}?[都道府県])?(?:.{1,8}?[郡])?(?:.{1,8}?[市区町村])?$/u;

/** 英字の名前（空白を含んでもよい）。かな、漢字を含まないもの */
const LATIN_NAME = /^[\p{Script=Latin}\p{Number}\s'’&.,\-–()]+$/u;

export function spotPageAliases(
    spot: Pick<Spot, "name" | "aliases"> & Partial<Pick<Spot, "nameEn" | "reading" | "region">>,
): string[] {
    const name = foldSpotText(spot.name);
    const known = new Set([name, foldSpotText(spot.nameEn), foldSpotText(spot.reading)].filter(Boolean));
    const region = spot.region;
    const regionWords = new Set(
        [region?.country, region?.prefecture, region?.city, `${region?.prefecture ?? ""}${region?.city ?? ""}`]
            .map((x) => foldSpotText(x)).filter(Boolean),
    );
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of spot.aliases ?? []) {
        const alias = raw.trim();
        if (!alias) continue;
        const folded = foldSpotText(alias);
        if (!folded || seen.has(folded) || known.has(folded)) continue;
        // 名前の中に丸ごと入っている語は、頁に既に書いてある
        if (name.includes(folded)) continue;
        const latin = LATIN_NAME.test(alias);
        // 日本語で空白を含むものは、検索窓のための綴り
        if (!latin && /[\s　]/u.test(alias)) continue;
        // 地名だけのもの
        if (regionWords.has(folded) || (!latin && REGION_ONLY.test(alias))) continue;
        seen.add(folded);
        out.push(alias);
        if (out.length >= SPOT_ALIAS_MAX) break;
    }
    return out;
}
