import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, within, fireEvent, cleanup } from "@testing-library/react";
import { ToastProvider } from "../../../lib/hooks/useToast";
import type { Spot } from "@/lib/data/spots";
import type { SpotSample } from "@/lib/data/spotSamples";

/**
 * **観光スポットの頁の作例（Wikimedia Commons など）。**
 *
 * 2026-12-02 から、作例は頁の上の写真の列（`SpotHero`）に入る。
 * 🔴 1枚ごとに、作者・ライセンス（文面へのリンク）・出典（写真のページへのリンク）が写真の下に必ず出る。
 * CC BY・CC BY-SA の表示条件で、欠けたら使えない。
 */
vi.mock("../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, loading: false }) }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("../../../lib/utils/api", () => ({ userFetch: vi.fn().mockResolvedValue({ ok: true, json: async () => ({ slugs: [] }) }) }));
vi.mock("../GalleryGrid", () => ({ default: () => <div data-testid="grid" /> }));

import SpotGuideClient from "../SpotGuideClient";

const SPOT: Spot = {
    spotId: "sp_kinkaku0001", slug: "kinkakuji", name: "鹿苑寺（金閣寺）", summary: "あ".repeat(40),
    region: { country: "日本", prefecture: "京都府", city: "京都市" }, coords: { lat: 35.04, lng: 135.73 },
    status: "published", verifiedBy: "運営", verifiedAt: "2026-09-23",
    createdAt: "2026-09-23T00:00:00.000Z", updatedAt: "2026-09-23T00:00:00.000Z",
};

const SAMPLES: SpotSample[] = [
    {
        src: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/A.jpg/1280px-A.jpg", width: 1280, height: 853,
        author: "Romain Pontida", license: "CC BY-SA 2.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0",
        sourceUrl: "https://commons.wikimedia.org/wiki/File:A.jpg", title: "Kinkaku-ji 金閣寺",
    },
    {
        src: "https://upload.wikimedia.org/wikipedia/commons/thumb/b/bc/B.jpg/1280px-B.jpg", width: 1280, height: 960,
        author: "作者不明", license: "Public domain",
        sourceUrl: "https://commons.wikimedia.org/wiki/File:B.jpg", title: "B",
    },
];

/** 写真の列の画像（作例だけ。代表写真の無いスポットなので全部が作例） */
const heroImgs = () => Array.from(screen.getByTestId("spot-hero").querySelectorAll("img"));
/** 作例の出典の行（全部 HTML に入っている。今の1枚だけ見える） */
const credits = () => screen.getAllByTestId("spot-sample-credit");

const view = (samples?: SpotSample[]) => render(
    <ToastProvider>
        <SpotGuideClient spot={SPOT} photos={[]} nearby={[]} locationPath={null} samples={samples} />
    </ToastProvider>,
);

describe("作例の alt に場所の名前（2026-10-22）", () => {
    it("「〈場所〉の写真（撮影: 作者）」。出典の文がある写真はそれをそのまま。「作例」は出さない（2026-12-05）", () => {
        view([...SAMPLES, { ...SAMPLES[0], sourceUrl: "https://example.go.jp/a", credit: "出典：「タデ原の写真」（環境省）" }]);
        const alts = heroImgs().map((i) => i.getAttribute("alt"));
        expect(alts).toEqual([
            "鹿苑寺（金閣寺）の写真（撮影: Romain Pontida）",
            "鹿苑寺（金閣寺）の写真（撮影: 作者不明）",
            "鹿苑寺（金閣寺）の写真（出典：「タデ原の写真」（環境省））",
        ]);
    });
});

describe("作例（Wikimedia Commons より）", () => {
    it("作例は頁の上の写真の列に入り、作例の節は無い。頁の終わりに、利用者の投稿とは別だと書く", () => {
        view(SAMPLES);
        expect(screen.queryByTestId("spot-samples")).toBeNull();
        expect(screen.queryByRole("heading", { name: /^作例/ })).toBeNull();
        expect(heroImgs()).toHaveLength(2);
        const note = screen.getByTestId("spot-samples-note").textContent!;
        expect(note).toContain("上の写真のうち、出典が Wikimedia Commons のものは、この観光スポットの近くで撮られ、自由なライセンスのもと公開されている写真です。");
        expect(note).toContain("撮影者はこのサイトの利用者ではありません");
        expect(note).not.toContain("作例");
        // みんなの写真は0枚のまま（作例を投稿の枚数に数えない）
        expect(screen.getByTestId("spot-photos-invite").textContent).toContain("まだ写真がありません");
    });

    it("🔴 1枚ごとに作者・ライセンス（文面へ）・出典（Commons のページへ）が出る。頭に「作例」の札は付けない（2026-12-05）", () => {
        view(SAMPLES);
        const [capA, capB] = credits();
        expect(capA.textContent).toBe("写真: Romain Pontida「Kinkaku-ji 金閣寺」、CC BY-SA 2.0、Wikimedia Commons");
        expect(capA.parentElement!.textContent).toBe("写真: Romain Pontida「Kinkaku-ji 金閣寺」、CC BY-SA 2.0、Wikimedia Commons");
        // 題（TASL の T）を出す
        expect(capA.querySelector("cite")?.textContent).toBe("Kinkaku-ji 金閣寺");
        expect(within(capA).getByRole("link", { name: "CC BY-SA 2.0" }).getAttribute("href")).toBe("https://creativecommons.org/licenses/by-sa/2.0");
        expect(within(capA).getByRole("link", { name: "CC BY-SA 2.0" }).getAttribute("rel")).toContain("license");
        expect(within(capA).getByRole("link", { name: "Wikimedia Commons" }).getAttribute("href")).toBe("https://commons.wikimedia.org/wiki/File:A.jpg");

        // パブリックドメイン（文面の URL が無い）は名前を文字で出し、出典のリンクは必ず出す
        expect(capB.textContent).toBe("写真: 作者不明「B」、Public domain、Wikimedia Commons");
        expect(capB.querySelector('a[href="https://commons.wikimedia.org/wiki/File:B.jpg"]')).toBeTruthy();
        expect(Array.from(capB.querySelectorAll("a")).map((x) => x.textContent)).toEqual(["Wikimedia Commons"]);
    });

    it("画像は Commons の縮小版（srcset つき）・切り抜かない（元の縦横比のまま箱に収める）・先に読む", () => {
        view(SAMPLES);
        const img = heroImgs()[0];
        expect(img.getAttribute("src")).toBe("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/A.jpg/960px-A.jpg");
        expect(img.getAttribute("srcset")).toContain("1280px-A.jpg 1280w");
        expect(img.getAttribute("loading")).toBe("eager");
        expect(img.getAttribute("width")).toBe("1280");
        expect(img.getAttribute("height")).toBe("853");
        expect(img.className).toContain("object-contain");
        expect(img.className).not.toContain("object-cover");
        expect(img.getAttribute("alt")).toContain("Romain Pontida");
    });

    it("読み込めなかった1枚は出典ごと外し、全部読めなければそう伝えて、主ボタンを真鍮にする（黒い画面に白いボタンだけを残さない）", () => {
        view(SAMPLES);
        fireEvent.error(heroImgs()[0]);
        expect(heroImgs()).toHaveLength(1);
        const gone = credits().find((c) => c.textContent!.includes("Romain Pontida"))!;
        expect(gone.closest("[data-testid='spot-hero-credit']")!.className).toContain("invisible");
        fireEvent.error(heroImgs()[0]);
        expect(heroImgs()).toHaveLength(0);
        expect(screen.getByTestId("spot-hero-unreadable")).toBeTruthy();
        const main = () => screen.getByRole("button", { name: "行きたい場所に入れる" }).className;
        expect(main()).toContain("bg-accent-fill");
        // 読み直しを始めたら、写真も注記も主ボタンの色も戻る
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(heroImgs()).toHaveLength(2);
        expect(main()).toContain("bg-primary");
        expect(screen.getByTestId("spot-samples-note")).toBeTruthy();
    });

    it("作例が無ければ写真の列も注記も出さない（代表写真も無ければ写真の箱ごと出さず、名前から始める）", () => {
        view([]);
        expect(screen.queryByTestId("spot-samples-note")).toBeNull();
        expect(screen.queryByTestId("spot-hero")).toBeNull();
        expect(screen.queryByTestId("spot-hero-unreadable")).toBeNull();
        cleanup();
        view(undefined);
        expect(screen.queryByTestId("spot-samples-note")).toBeNull();
    });
});

describe("頁の最後の「作例について」は出せた写真だけで書く（2026-12-02 確かめ役の指摘）", () => {
    it("🔴 読めずに外した作例は数えず、全部外れたら注記ごと出さない", () => {
        view([SAMPLES[0], { ...SAMPLES[1], takenAt: "2016-10-14 13:41:43" }]);
        expect(screen.getByTestId("spot-sample-months").textContent).toContain("撮影日の分かる1枚");
        fireEvent.error(heroImgs()[1]);
        expect(screen.queryByTestId("spot-sample-months")).toBeNull();
        expect(screen.getByTestId("spot-samples-note")).toBeTruthy();
        fireEvent.error(heroImgs()[0]);
        expect(screen.queryByTestId("spot-samples-note")).toBeNull();
    });
});

describe("作例の出どころ: Flickr（2026-10-04）", () => {
    const FLICKR: SpotSample = {
        src: "https://live.staticflickr.com/65535/53212345678_0a1b2c3d4e_b.jpg", width: 1024, height: 683,
        author: "Taro Example", license: "CC BY 2.0", licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
        sourceUrl: "https://www.flickr.com/photos/example_user/53212345678/", title: "Kinkaku-ji in autumn",
        source: { name: "Flickr", url: "https://www.flickr.com/photos/example_user/53212345678/" },
    };

    it("出典の最後は Flickr で、リンク先は写真のページ（Flickr の決まり）", () => {
        view([SAMPLES[0], FLICKR]);
        const caps = credits();
        expect(caps[1].textContent).toBe("写真: Taro Example「Kinkaku-ji in autumn」、CC BY 2.0、Flickr");
        // 2枚目の出典は見えない（今の1枚ではない）ので、読み上げの木ではなく HTML で見る
        const links = Array.from(caps[1].querySelectorAll("a")).map((x) => [x.textContent, x.getAttribute("href")]);
        expect(links).toEqual([["CC BY 2.0", FLICKR.licenseUrl], ["Flickr", FLICKR.sourceUrl]]);
        // Commons の1枚は今まで通り
        expect(within(caps[0]).getByRole("link", { name: "Wikimedia Commons" })).toBeTruthy();
        // 注記は出ている写真の出どころを全部名乗る（Commons が先）
        expect(screen.getByTestId("spot-samples-note").textContent).toContain("出典が Wikimedia Commons、Flickr のものは");
    });

    it("Flickr の画像はそのまま読む（Commons の縮小版の URL を作らない）", () => {
        view([FLICKR]);
        const img = heroImgs()[0];
        expect(img.getAttribute("src")).toBe(FLICKR.src);
        expect(img.getAttribute("srcset")).toBeNull();
        expect(screen.getByTestId("spot-samples-note").textContent).toContain("出典が Flickr のものは、この観光スポットの近くで撮られ、自由なライセンスのもと公開されている写真です。");
    });
});

describe("作例: サイトに置いた写真（環境省・県の観光協会など・2026-10-04）", () => {
    const ENV: SpotSample = {
        src: "https://journey-photo.com/samples/tadewara/1.jpg", width: 890, height: 500,
        author: "環境省", license: "PDL1.0", licenseUrl: "https://www.digital.go.jp/resources/open_data/public_data_license_v1.0",
        sourceUrl: "https://www.env.go.jp/nature/nationalparks/list/aso-kuju/spot/", title: "タデ原",
        source: { name: "環境省", url: "https://www.env.go.jp/nature/nationalparks/list/aso-kuju/spot/" },
        credit: "出典：「タデ原の写真」（環境省）", termsUrl: "https://www.env.go.jp/nature/nationalparks/terms/",
    };
    const PREF: SpotSample = {
        src: "https://journey-photo.com/samples/keya-no-oto/1.jpg", width: 1280, height: 826,
        author: "福岡県観光連盟", license: "クロスロードふくおか フォトダウンロード利用規約",
        licenseUrl: "https://www.crossroadfukuoka.jp/business/photo/guide",
        sourceUrl: "https://www.crossroadfukuoka.jp/business/photo/424", title: "芥屋大門",
        source: { name: "福岡県観光連盟", url: "https://www.crossroadfukuoka.jp/business/photo/424" },
        credit: "写真提供：福岡県観光連盟", modified: "journey.photo が縮小して掲載",
        termsUrl: "https://www.crossroadfukuoka.jp/business/photo/guide",
    };

    it("🔴 規約が求める出典の文をそのまま出す（「写真: 作者」の代わり）・規約の名前は文面へ・提供元は写真のページへ", () => {
        view([ENV, PREF]);
        const caps = credits();
        expect(caps[0].textContent).toBe("出典：「タデ原の写真」（環境省）「タデ原」、PDL1.0、環境省");
        expect(within(caps[0]).getByRole("link", { name: "PDL1.0" }).getAttribute("href")).toBe(ENV.licenseUrl);
        expect(within(caps[0]).getByRole("link", { name: "環境省" }).getAttribute("href")).toBe(ENV.sourceUrl);
        // 縮小した1枚は加工の表記が最後に付く
        expect(caps[1].textContent).toBe("写真提供：福岡県観光連盟「芥屋大門」、クロスロードふくおか フォトダウンロード利用規約、福岡県観光連盟、journey.photo が縮小して掲載");
    });

    it("注記は提供元を名乗り、「自由なライセンス」と言わない（規約に従って掲載と書く）", () => {
        view([ENV, PREF]);
        const text = screen.getByTestId("spot-samples-note").textContent!;
        expect(text).toContain("環境省、福岡県観光連盟の写真は、提供元の利用規約に従って掲載しています。");
        expect(text).not.toContain("作例");
        expect(text).not.toContain("自由なライセンス");
    });

    it("Commons と混ざるときは、両方の説明を書く", () => {
        view([SAMPLES[0], ENV]);
        const text = screen.getByTestId("spot-samples-note").textContent!;
        expect(text).toContain("出典が Wikimedia Commons のものは、この観光スポットの近くで撮られ、自由なライセンスのもと公開されている写真です。");
        expect(text).toContain("環境省の写真は、提供元の利用規約に従って掲載しています。");
    });

    it("画像はサイトの URL をそのまま読む（Commons の縮小版の URL を作らない）", () => {
        view([ENV]);
        const img = heroImgs()[0];
        expect(img.getAttribute("src")).toBe(ENV.src);
        expect(img.getAttribute("srcset")).toBeNull();
    });
});

describe("外した作例の集合（addNew）", () => {
    it("新しい URL が無いときは前の集合をそのまま返す（描き直しを起こさない）。あれば足した新しい集合", async () => {
        const { addNew } = await import("../SpotGuideClient");
        const prev: ReadonlySet<string> = new Set(["a"]);
        expect(addNew(prev, ["a"])).toBe(prev);
        expect(addNew(prev, [])).toBe(prev);
        const next = addNew(prev, ["a", "b"]);
        expect(next).not.toBe(prev);
        expect([...next]).toEqual(["a", "b"]);
    });
});
