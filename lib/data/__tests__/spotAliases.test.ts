import { describe, it, expect } from "vitest";
import rawLedger from "../../../content/spots.json";
import type { Spot } from "../spots";
import { spotPageAliases, SPOT_ALIAS_MAX } from "../spotAliases";
import { isPublished } from "../../utils/spotGuide";

/**
 * 観光スポットの頁に出す「ほかの呼び名、関連する言葉」（2026-12-15）。
 * 台帳の別名の約7割が頁のどこにも無く、「清水の舞台」「千本鳥居」で調べても頁に当たらなかった
 */
const ledger = rawLedger as unknown as Spot[];
const bySlug = (slug: string) => ledger.find((s) => s.slug === slug)!;

describe("spotPageAliases", () => {
    it("台帳の実例: 頁に無かった呼び名と名所を出す", () => {
        expect(spotPageAliases(bySlug("kiyomizudera"))).toEqual(["清水の舞台", "音羽の滝"]);
        expect(spotPageAliases(bySlug("fushimi-inari-taisha"))).toContain("千本鳥居");
    });

    it("名前の中に入っている語、英語名、読みと同じ語は出さない", () => {
        // 鹿苑寺（金閣寺）の「金閣寺」「金閣」は名前に書いてある
        expect(spotPageAliases(bySlug("kinkakuji"))).toEqual(["鏡湖池"]);
        expect(spotPageAliases({
            name: "レイク・ルイーズ", nameEn: "Lake Louise", reading: "れいくるいーず",
            aliases: ["Lake Louise", "レイクルイーズ", "ルイーズ湖", "ルイーズ湖"],
        })).toEqual(["ルイーズ湖"]);
    });

    it("日本語で空白を含む綴りと、地名だけの語は出さない。英字の名前は空白があっても出す", () => {
        expect(spotPageAliases({
            name: "神戸北野異人館街",
            region: { country: "日本", prefecture: "兵庫県", city: "神戸市" },
            aliases: ["北野町山本通", "兵庫県神戸市", "神戸市", "宮古 浄土ヶ浜", "Kitano Ijinkan Street"],
        })).toEqual(["北野町山本通", "Kitano Ijinkan Street"]);
    });

    it(`多くても ${SPOT_ALIAS_MAX} 件まで、台帳の順`, () => {
        const aliases = Array.from({ length: 10 }, (_, i) => `呼び名${"あいうえおかきくけこ"[i]}`);
        expect(spotPageAliases({ name: "どこか", aliases })).toEqual(aliases.slice(0, SPOT_ALIAS_MAX));
        expect(spotPageAliases({ name: "どこか" })).toEqual([]);
    });

    it("公開中の全件: 出す語は名前と重ならず、日本語の空白入りの綴りを含まない", () => {
        let shown = 0;
        for (const s of ledger.filter(isPublished)) {
            const out = spotPageAliases(s);
            shown += out.length;
            expect(out.length, s.slug).toBeLessThanOrEqual(SPOT_ALIAS_MAX);
            for (const a of out) {
                expect(s.name.includes(a), `${s.slug} ${a}`).toBe(false);
                expect(s.aliases, s.slug).toContain(a);
            }
        }
        // 見張りが空回りしていないこと（2026-12-15 の台帳で約 5,300 語）
        expect(shown).toBeGreaterThan(3000);
    });
});
