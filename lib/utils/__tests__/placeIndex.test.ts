import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import photosJson from "../../../app/data/photos.json";
import committed from "../../../app/data/place-index.json";
import rawLedger from "../../../content/spots.json";
import type { Photo } from "../../data/photos";
import { collectEntries } from "../collections";
import { placeNameAndRegion } from "../metaPlace";
import { photoAltText, relatedPhotoAlt } from "../photoAlt";
import { buildPlaceIndex } from "../placeIndex";
import { OVERSEAS_AREAS, OVERSEAS_AREAS_IN_CONTEXT } from "../placeName";
import { installPlaceTable, leadingAreas, placeLine, placeListParts, placeParts, placeTableMissing, recordPlaceLookups, resetPlaceTableForTest } from "../placeParts";

/**
 * **ブラウザが持つ控え（`place-index.json`）と、表を丸ごと引いた答えが同じになること**（2026-12-30）。
 *
 * 違うのは「控えに無い言葉」だけで、そのときは必ず「表が要る」印が立つ（`usePlaceTable` が後から読む）。
 * 印が立たないまま違う答えを出すと、画面の地域名が黙って変わる。
 */
const photos = photosJson as unknown as Photo[];
const words = (location: string, photo: Photo = { id: "x", src: "s", title: { ja: "題" }, location } as Photo) => JSON.stringify([
    placeParts(location), placeLine(location), placeLine(location, false),
    placeListParts(location), leadingAreas(location), placeNameAndRegion(location),
    photoAltText(photo, "ja"), photoAltText(photo, "en"), relatedPhotoAlt(photo, "ja", "誰かの写真"),
    photoAltText({ ...photo, title: undefined } as Photo, "ja"),
]);
const full = () => installPlaceTable(OVERSEAS_AREAS, OVERSEAS_AREAS_IN_CONTEXT);

beforeEach(() => resetPlaceTableForTest());
afterAll(() => resetPlaceTableForTest());

describe("ビルドのときの写真", () => {
    it("控えは photos.json と揃っている（ずれたら `scripts/sync-photos-from-ddb.js` の同期を流し直す）", () => {
        expect(committed).toEqual(buildPlaceIndex(photos));
        expect(committed.areas.length).toBeGreaterThan(0);
    });

    it("控えだけで、表を引いたのと同じ字が出る。表を読みに行かない", () => {
        const labels = collectEntries(photos, "location").map((e) => e.label);
        const lite = [...photos.map((p) => words(p.location ?? "", p)), ...labels.map((l) => words(l))];
        expect(placeTableMissing(), "控えに無い言葉がある").toBe(false);
        full();
        expect(lite).toEqual([...photos.map((p) => words(p.location ?? "", p)), ...labels.map((l) => words(l))]);
    });
});

describe("控えに無い撮影地（ビルドのあとに投稿された写真など）", () => {
    it("違う字が出るときは、必ず「表が要る」印が立つ", () => {
        const strings = new Set<string>(["フランス 知らない村", "オペラ・ガルニエ（ローマ）", "ローマ, イタリア", "エズ", "山中湖"]);
        for (const { name, region = {} } of rawLedger as Array<{ name?: { ja?: string }; region?: { country?: string; prefecture?: string; city?: string } }>) {
            const { country = "", prefecture = "", city = "" } = region;
            strings.add(`${name?.ja}, ${city}, ${prefecture}, ${country}`).add(`${city}`).add(`${name?.ja}（${city}）`);
        }
        const lite = [...strings].map((s) => {
            resetPlaceTableForTest();
            return { s, out: words(s), missing: placeTableMissing() };
        });
        full();
        expect(lite.filter((x) => !x.missing && words(x.s) !== x.out).map((x) => x.s)).toEqual([]);
        // 比べる相手が空回りしていない（違いの出る撮影地が実際にある）
        expect(lite.filter((x) => words(x.s) !== x.out).length).toBeGreaterThan(100);
    });

    it("控えの作り方: 引いた言葉だけを、いつでも地域・並んだときだけ地域・表に無い、に分ける", () => {
        expect(buildPlaceIndex([{ location: "エズ, フランス" }, { location: "ローマ" }, { location: "知らない村" }, { location: undefined }, {}]))
            .toEqual({ areas: ["ローマ"], contextAreas: ["エズ"], others: ["知らない村"] });
        expect(buildPlaceIndex([])).toEqual({ areas: [], contextAreas: [], others: [] });
    });

    it("一覧の札の名前（`placeListParts`）と頁の題の分け方（`leadingAreas`）が引く言葉も入る", () => {
        // 「, 」で切った1つ目を、空白を含んだまま引く
        expect(buildPlaceIndex([{ location: "パレ ガルニエ, 9区, パリ, フランス" }]).others).toContain("パレ ガルニエ");
        // 県の後ろの施設名を、地域かどうか見る
        const locations = ["山口県 長門市 元乃隅神社", "コロッセオ, チェリオ, ローマ, Roma Capitale, イタリア"];
        const index = buildPlaceIndex(locations.map((location) => ({ location })));
        const looked = recordPlaceLookups(OVERSEAS_AREAS, OVERSEAS_AREAS_IN_CONTEXT, () => {
            for (const l of locations) { placeListParts(l); leadingAreas(l); }
        });
        expect([...index.areas, ...index.contextAreas, ...index.others]).toEqual(expect.arrayContaining(looked));
    });
});

/** 同期は、前の控えが入った状態で流れる。前の控えしだいで中身が変わると、同じ写真でも2回目の同期で変わる */
describe("控えの作り直し", () => {
    it("前の控えに無い撮影地でも、表が入っているときと同じ控えになる", () => {
        const added = [{ location: "コロッセオ, チェリオ, ローマ, Roma Capitale, イタリア" }];
        const first = buildPlaceIndex(added);
        expect(placeTableMissing()).toBe(false);
        full();
        expect(buildPlaceIndex(added)).toEqual(first);
        expect(first.areas).toEqual(["ローマ"]);
        // 作り終えたら、入っていた表に戻す
        expect(placeParts("ローマ").kind).toBe("municipality");
    });
});

/** 表をブラウザに戻さない・表が要る部品が読む口を通す */
describe("配線", () => {
    const files = ["app", "lib"].flatMap((dir) => (readdirSync(join(process.cwd(), dir), { recursive: true }) as string[])
        .filter((f) => /\.tsx?$/.test(f) && !f.includes("__tests__"))
        .map((f) => join(dir, f)))
        .map((f) => ({ f, src: readFileSync(join(process.cwd(), f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "") }));

    it("海外の表を直に読むのは、サーバーの写真の読み込みと、控えを作る側だけ", () => {
        expect(files.filter(({ src }) => /\bfrom\s+["'][^"']*\/placeName["']/.test(src)).map(({ f }) => f).sort())
            .toEqual(["lib/server/photos.ts", "lib/utils/placeIndex.ts"]);
    });

    it("撮影地の言葉を描く部品は、`usePlaceTable` を呼ぶかサーバーの部品", () => {
        // サーバーの部品（`lib/server/photos.ts` を通った頁だけが描く）。表は丸ごと入っている
        const SERVER = ["app/components/CollectionIndexPage.tsx", "app/learn/_parts/LearnParts.tsx", "app/learn/page.tsx", "app/photo/[id]/page.tsx"];
        const users = files.filter(({ f, src }) => f.startsWith("app") && /\/(placeParts|metaPlace|photoAlt)["']/.test(src));
        expect(users.length).toBeGreaterThan(SERVER.length);
        expect(users.filter(({ src }) => !/usePlaceTable\(\)/.test(src)).map(({ f }) => f).sort()).toEqual(SERVER);
        for (const { f, src } of users.filter((u) => SERVER.includes(u.f))) expect(src, f).not.toMatch(/^["']use client["']/);
    });
});
