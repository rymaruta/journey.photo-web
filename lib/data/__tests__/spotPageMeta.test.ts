import { describe, it, expect } from "vitest";
import rawLedger from "../../../content/spots.json";
import type { Spot } from "../spots";
import { spotPageTitle, spotPageDescription, spotCheckedClaim, spotWhere, titleWidth, SPOT_TITLE_MAX, isClosureSeasonText, SPOT_DESCRIPTION_TARGET, SPOT_DESCRIPTION_MAX } from "../spotPageMeta";
import { SEASON_JA } from "../spotTopics";
import { isPublished } from "../../utils/spotGuide";

/**
 * 撮影地ページの title・description と、地域のページの「どう確かめたか」の1文（2026-10-11）。
 * 🔴 宣伝文は事実だけ: 載っていない項目・していない確認を書かない
 */
const ledger = rawLedger as unknown as Spot[];
const base = ledger.find((s) => s.slug === "himeji-castle")!;

describe("title（2026-10-22: 検索される型「〈名所〉 写真／撮影／撮影地」に合わせる）", () => {
    const himeji = { name: "姫路城", region: { country: "日本", prefecture: "兵庫県", city: "姫路市" } };

    it("名前のすぐ後に「の写真と撮影の案内」、収まれば地名。枚数とサイト名は付けない", () => {
        const t = spotPageTitle(himeji, { samples: 5, cover: true, light: true });
        // 🔴 2026-12-05: 「作例」は中の言葉なので題に出さない（枚数は説明の「写真N枚」）
        expect(t).toBe("姫路城の写真と撮影の案内（兵庫県 姫路市）");
        expect(t).not.toContain("Journey Photo");
        expect(titleWidth(t)).toBeLessThanOrEqual(SPOT_TITLE_MAX);
    });

    it("🔴 題に「作例」を書かない・写真が1枚も無ければ「写真」と名乗らない", () => {
        expect(spotPageTitle(himeji, { samples: 0, cover: true, light: true })).toBe("姫路城の写真と撮影の案内（兵庫県 姫路市）");
        expect(spotPageTitle(himeji, { samples: 2, cover: false })).toBe("姫路城の写真と撮影の案内（兵庫県 姫路市）");
        expect(spotPageTitle(himeji, { samples: 0, cover: false, light: true })).toBe("姫路城の観光スポット情報（兵庫県 姫路市）");
        expect(spotPageTitle(himeji, {})).toBe("姫路城の観光スポット情報（兵庫県 姫路市）");
    });

    it("短くする規則: 地域を落とし、「の写真」は最後まで残す", () => {
        const abukuma = { name: "あぶくま洞", region: { country: "日本", prefecture: "福島県", city: "田村市" } };
        expect(spotPageTitle(abukuma, { samples: 5, cover: true })).toBe("あぶくま洞の写真と撮影の案内（福島県 田村市）");
        const longer = { name: "国営ひたち海浜公園 みはらしの丘", region: { country: "日本", prefecture: "茨城県", city: "ひたちなか市" } };
        // 地名まで入れると 33 を超える → 地名を落とす
        expect(spotPageTitle(longer, { samples: 5, cover: true })).toBe("国営ひたち海浜公園 みはらしの丘の写真と撮影の案内");
        const opera = { name: "オペラ・ガルニエ（パレ・ガルニエ）", region: { country: "フランス", prefecture: "イル・ド・フランス", city: "パリ" } };
        expect(spotPageTitle(opera, { cover: true })).toBe("オペラ・ガルニエ（パレ・ガルニエ）の写真と撮影の案内");
        // 名前そのものが長い → 「〇〇の写真」（写真は落とさない）
        expect(spotPageTitle({ name: "あ".repeat(40), region: undefined }, { samples: 3 })).toBe(`${"あ".repeat(40)}の写真`);
        expect(spotPageTitle({ name: "あ".repeat(40), region: undefined }, {})).toBe(`${"あ".repeat(40)}の観光スポット情報`);
    });

    it("2026-12-21: 見どころがある頁は「〇〇の見どころと写真、撮影の案内」。収まらなければ地域、次に見どころを落とす", () => {
        const sights = ["白い天守"];
        expect(spotPageTitle({ ...himeji, highlights: sights }, { samples: 5, cover: true })).toBe("姫路城の見どころと写真、撮影の案内（兵庫県 姫路市）");
        // 見どころが無い・写真が無い頁は今までどおり
        expect(spotPageTitle({ ...himeji, highlights: [] }, { samples: 5, cover: true })).toBe("姫路城の写真と撮影の案内（兵庫県 姫路市）");
        expect(spotPageTitle({ ...himeji, highlights: sights }, {})).toBe("姫路城の観光スポット情報（兵庫県 姫路市）");
        const longer = { name: "国営ひたち海浜公園", region: { country: "日本", prefecture: "茨城県", city: "ひたちなか市" }, highlights: sights };
        expect(spotPageTitle(longer, { cover: true })).toBe("国営ひたち海浜公園の見どころと写真、撮影の案内");
        // 見どころを足すと 33 を超え、今までの題なら収まる名前（全角 22）は今までの題に戻る
        const long22 = { name: "あ".repeat(22), region: undefined, highlights: sights };
        expect(spotPageTitle(long22, { cover: true })).toBe(`${"あ".repeat(22)}の写真と撮影の案内`);
    });

    it("全角換算の長さ（半角は 0.5）", () => {
        expect(titleWidth("ab")).toBe(1);
        expect(titleWidth("あa")).toBe(1.5);
    });

    it("海外は州ではなく国と都市", () => {
        expect(spotWhere({ region: { country: "スペイン", prefecture: "カタルーニャ州", city: "バルセロナ" } })).toBe("スペイン バルセロナ");
        expect(spotWhere({ region: { country: "日本", prefecture: "京都府", city: "宮津市" } })).toBe("京都府 宮津市");
    });

    it("公開中の全件: 写真があれば必ず名前のすぐ後に「写真」を含み、上限を超えるのは名前そのものが長いときだけ。無ければ「写真」を含まない", () => {
        for (const s of ledger.filter(isPublished)) {
            const t = spotPageTitle(s, { samples: 5, cover: true, light: true });
            expect(t.startsWith(`${s.name}の写真`) || t.startsWith(`${s.name}の見どころと写真`), s.slug).toBe(true);
            if (t !== `${s.name}の写真`) expect(titleWidth(t), s.slug).toBeLessThanOrEqual(SPOT_TITLE_MAX);
            const none = spotPageTitle(s, {});
            expect(none.replace(s.name, ""), s.slug).not.toContain("写真");
        }
    });

    it("ページはサイトの template を外し、title と description に同じ事実を渡す", async () => {
        const fs = await import("node:fs");
        const path = await import("node:path");
        const src = fs.readFileSync(path.join(__dirname, "../../../app/spots/[slug]/page.tsx"), "utf8");
        expect(src).toMatch(/title: \{ absolute: title \}/);
        expect(src).toMatch(/spotPageTitle\(spot, facts\)/);
        expect(src).toMatch(/spotPageDescription\(spot, facts\)/);
    });
});

describe("description（名前の次に紹介文の最初の1文・押す理由はその後ろ・2026-11-11 #527）", () => {
    const plain = { ...base, seasonalGuide: undefined, timeOfDayGuide: undefined };

    it("頭に「〇〇の写真と撮影の案内。」、すぐ後に紹介文の最初の1文（何か・どこか）、写真の枚数・光の表はその後ろ", () => {
        const d = spotPageDescription(plain, { light: true, samples: 5, cover: true });
        // 2026-11-09: 約120字に収める。紹介文は文ごとに入れ、収まらない文は入れない（途中で切らない）
        // 2026-12-05: 枚数は頁の上の写真の列の枚数（代表写真1枚＋作例5枚）を「写真N枚」で言う
        const [s1, s2] = base.summary!.split("。");
        expect(d).toBe(`姫路城の写真と撮影の案内。${s1}。写真6枚、月ごとの日の出と日の入り、ゴールデンアワー。${s2}。`);
        // 🔴 2026-11-11（#527）: 「〈名所〉とは」「〈名所〉 場所」に、検索結果の頭（約100字）で答える
        expect(d.indexOf(s1)).toBe("姫路城の写真と撮影の案内。".length);
        expect(d.indexOf(s1)).toBeLessThan(d.indexOf("写真6枚"));
        expect(d).not.toContain("作例");
    });

    it("無いものは書かない（写真が無ければ枚数も「写真」の名乗りも書かない）", () => {
        const [s1, s2, s3] = base.summary!.split("。");
        // 代表写真だけの頁は「写真1枚」
        expect(spotPageDescription(plain, { samples: 0, cover: true })).toBe(`姫路城の写真と撮影の案内。${s1}。写真1枚。${s2}。${s3}。`);
        const none = spotPageDescription(plain, { samples: 0, cover: false });
        expect(none).toBe(`姫路城の観光スポット情報。${s1}。${s2}。${s3}。`);
        expect(none).not.toContain("作例");
    });

    it("季節ごとの景色は在る季節だけを春夏秋冬の順で・計算の要約（方角・天の川）は紹介文の2文目より前", () => {
        const d = spotPageDescription(
            { ...base, seasonalGuide: [{ season: "winter", text: "氷柱" }, { season: "spring", text: "桜" }] as unknown as Spot["seasonalGuide"], timeOfDayGuide: [{ time: "morning", text: "順光" }] as unknown as Spot["timeOfDayGuide"] },
            { samples: 1, computed: "日の入りは6月が西北西寄り、12月が西南西寄り" },
        );
        const [s1, s2] = base.summary!.split("。");
        expect(d).toBe(`姫路城の写真と撮影の案内。${s1}。写真1枚、季節ごとの景色（春、冬）、時間帯ごとの撮り方。日の入りは6月が西北西寄り、12月が西南西寄り。${s2}。`);
    });

    it("🔴 閉鎖・運休・見学できない季節は並べない（公開中の台帳の実例で）", () => {
        const closed = ledger.filter(isPublished).flatMap((s) => (s.seasonalGuide ?? [])
            .filter((g) => isClosureSeasonText(g.text)).map((g) => ({ s, season: g.season })));
        expect(closed.length, "台帳に閉鎖の季節が1件も無い（見張りが空回りしている）").toBeGreaterThan(3);
        for (const { s, season } of closed) {
            const d = spotPageDescription(s, { samples: 1 });
            const m = /季節ごとの景色（([^）]*)）/.exec(d);
            const listed = m ? m[1].split("・") : [];
            // 同じ季節に閉鎖でない案内もあれば並べてよい
            const open = (s.seasonalGuide ?? []).some((g) => g.season === season && !isClosureSeasonText(g.text));
            if (!open) expect(listed, `${s.slug} ${season}`).not.toContain(SEASON_JA[season]);
        }
        const akita = ledger.find((s) => s.slug === "akitainu-no-sato");
        if (akita && isPublished(akita)) expect(spotPageDescription(akita, {})).not.toMatch(/季節ごとの景色（[^）]*冬/);
    });

    it("「撮影に向く」のような価値判断の言い方はしない", () => {
        for (const s of ledger.filter(isPublished).slice(0, 300)) {
            expect(spotPageDescription(s, { samples: 1 }), s.slug).not.toMatch(/向く季節|おすすめの季節/);
        }
    });

    it("下書きは頭でそう名乗る", () => {
        expect(spotPageDescription({ ...base, status: "review" }, {}).startsWith("【下書き、運営未確認】")).toBe(true);
    });
});

describe("description の長さ（2026-11-09: 約120字・文の途中で切らない）", () => {
    const len = (t: string) => [...t].length;
    const plain = { ...base, seasonalGuide: undefined, timeOfDayGuide: undefined };
    // 短い紹介文に差し替えた行は公開の条件を外れて下書きの印が付くので、本文だけを比べる
    const body = (d: string) => d.replace(/^【下書き、運営未確認】/, "");
    const full = { samples: 5, cover: true, light: true, computed: "日の入りは6月が西北西寄り、12月が西南西寄り。天の川の中心は2〜10月の夜。" };

    it("公開中の全行で、上限（140字）を超えず、文の終わりで終わる", () => {
        const rows = ledger.filter(isPublished);
        expect(rows.length, "台帳が空（見張りが空回りしている）").toBeGreaterThan(100);
        for (const s of rows) {
            const d = spotPageDescription(s, full);
            expect(len(d), s.slug).toBeLessThanOrEqual(SPOT_DESCRIPTION_MAX);
            expect(d, s.slug).toMatch(/[。…]$/);
        }
    });

    it("全行の約9割が約120字（目標）に収まる・160字超は0", () => {
        const rows = ledger.filter(isPublished);
        const lens = rows.map((s) => len(spotPageDescription(s, full)));
        expect(lens.filter((n) => n > 160)).toHaveLength(0);
        const within = lens.filter((n) => n <= SPOT_DESCRIPTION_TARGET).length / lens.length;
        expect(within, "目標内の割合").toBeGreaterThan(0.9);
    });

    it("紹介文の最初の1文は必ず入る（長ければ列挙・計算の要約を先に落とす）", () => {
        const long1 = `${"あ".repeat(100)}です。次の文です。`;
        const d = spotPageDescription({ ...plain, summary: long1 }, full);
        expect(d).toContain(`${"あ".repeat(100)}です。`);
        expect(d).not.toContain("次の文です");
        expect(d).not.toContain("日の入りは"); // 計算の要約は収まらないので落ちる
        expect(len(d)).toBeLessThanOrEqual(SPOT_DESCRIPTION_MAX);
    });

    it("最初の1文だけで上限を超えるときは、読点で区切って「…」で終える（文の途中で切らない）", () => {
        const huge = `${"い".repeat(60)}、${"う".repeat(60)}、${"え".repeat(60)}です。`;
        const d = spotPageDescription({ ...plain, summary: huge }, {});
        expect(len(d)).toBeLessThanOrEqual(SPOT_DESCRIPTION_MAX);
        expect(d.endsWith("…")).toBe(true);
        expect(d).not.toContain("え");
    });

    it("🔴 水増ししない: 紹介文も列挙も無ければ頭の1文だけ・紹介文が短ければ短いまま", () => {
        expect(body(spotPageDescription({ ...plain, summary: undefined }, {}))).toBe("姫路城の観光スポット情報。");
        const d = body(spotPageDescription({ ...plain, summary: "城です。" }, { samples: 1, cover: true }));
        expect(d).toBe("姫路城の写真と撮影の案内。城です。写真2枚。");
    });

    it("計算の要約は、収まるときだけ入る（紹介文の最初の1文より後）", () => {
        const short = body(spotPageDescription({ ...plain, summary: "城です。" }, { computed: "日の入りは6月が西北西寄り" }));
        expect(short).toBe("姫路城の観光スポット情報。城です。日の入りは6月が西北西寄り。");
    });
});

describe("🔴 文章に「撮りどき」を使わない（2026-10-22 owner）", () => {
    it("title・description に出ない（季節・時間帯・光の表・作例がそろった行でも）", () => {
        for (const s of ledger.filter(isPublished).slice(0, 300)) {
            const facts = { samples: 5, cover: true, light: true, computed: "日の入りは6月が西北西寄り" };
            expect(spotPageTitle(s, facts), s.slug).not.toContain("撮りどき");
            expect(spotPageDescription(s, facts), s.slug).not.toContain("撮りどき");
        }
    });
});

describe("🔴 題と説明に「作例」を出さない（中の言葉・2026-12-05）", () => {
    it("公開中の全行で、写真がそろった形でも title・description に「作例」が無い", () => {
        const rows = ledger.filter(isPublished);
        expect(rows.length).toBeGreaterThan(100);
        for (const s of rows) {
            const facts = { samples: 5, cover: true, light: true };
            expect(spotPageTitle(s, facts), s.slug).not.toContain("作例");
            // 紹介文（出典の文）は「最古の作例」のような美術の言い方を含みうるので、紹介文を差し替えて組み立てだけを見る
            expect(spotPageDescription({ ...s, summary: "紹介文です。" }, facts), s.slug).not.toContain("作例");
        }
    });
});

describe("どう確かめたか（spotCheckedClaim）", () => {
    it("🔴 AI 照合の行が混ざれば「運営が確かめた」と書かない", () => {
        const ai = ledger.filter((s) => isPublished(s) && s.aiCheck && !s.verifiedBy).slice(0, 3);
        expect(spotCheckedClaim(ai)).toContain("AI による照合");
        expect(spotCheckedClaim(ai)).not.toContain("運営が確かめ");
    });

    it("全部が人の確認なら「運営が確かめています」・公開が無ければ空", () => {
        const human = ledger.filter((s) => isPublished(s) && s.verifiedBy);
        expect(human.length).toBeGreaterThan(0);
        expect(spotCheckedClaim(human)).toBe("内容は運営が確かめています。");
        expect(spotCheckedClaim([{ ...base, status: "review" }])).toBe("");
    });
});

describe("実態と合わない宣伝文を戻さない（2026-10-11）", () => {
    // アクセスは出典つきで数件しか無く、人が確かめたのは数件（多くは AI 照合）
    const files = [
        "app/spots/area/[area]/page.tsx", "app/spots/page.tsx",
        "app/components/SpotAreaIndexClient.tsx", "app/components/SpotIndexClient.tsx",
    ];
    it.each(files)("%s に「アクセスまで」「運営が調べた撮影地」「Guides we researched」が無い", async (f) => {
        const fs = await import("node:fs");
        const path = await import("node:path");
        const src = fs.readFileSync(path.join(__dirname, "../../..", f), "utf8")
            .split("\n").filter((l) => !/^\s*(\/\/|\*|\{\/\*)/.test(l)).join("\n");
        expect(src).not.toMatch(/アクセスまで|`運営が調べた撮影地|Guides we researched/);
    });
});
