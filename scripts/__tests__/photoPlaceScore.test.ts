import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MODEL_PRICES_USD, PHOTO_PLACE_CANDIDATES, PHOTO_PLACE_MODEL } from "../../api-user/src/tripAiConfig";
import { photoPlaceRequest } from "../../api-user/src/photoPlaceAi";
import { checkModel, readOptions } from "../lib/bedrock-model-check";
import { RULES, applyRule, indexByName, pickSamples, sameName, scoreOne, truthNames, type LedgerSpot, type Sample } from "../lib/photo-place-score";

/** 写真から撮影地を探す AI の当たり具合を測る道具（`measure-photo-place.ts`）の、選び方と当たりの決め方 */
const read = (n: string) => JSON.parse(readFileSync(join(process.cwd(), "content", n), "utf8"));
const spot = (name: string, over: Partial<LedgerSpot> = {}): LedgerSpot =>
    ({ spotId: name, name, status: "published", category: "寺社", region: { country: "日本" }, coords: { lat: 35, lng: 135 }, ...over });
const c = (name: string, nameEn = "") => ({ name, nameEn });

describe("試す写真の選び方", () => {
    const spots = read("spots.json") as LedgerSpot[];
    const samples = read("spot-samples.json") as Record<string, { samples: Sample[] }>;
    const covers = new Set((Object.values(read("spot-images.json")) as { file?: string }[]).map((v) => v.file ?? ""));
    const picks = pickSamples(spots, samples, read("spot-fame.json"), covers);

    it("80枚が、国内と海外、有名と無名、建物と自然と街並みの12の組に散る", () => {
        expect(picks).toHaveLength(80);
        const n = new Map<string, number>();
        for (const p of picks) { const k = `${p.where}/${p.fame}/${p.kind}`; n.set(k, (n.get(k) ?? 0) + 1); }
        expect(n.size).toBe(12);
        expect(Math.min(...n.values())).toBeGreaterThanOrEqual(3);
    });
    it("自動で集めた作例は先頭から、除いた物は使わない", () => {
        const one = spot("寺");
        const list = (...files: string[]) => ({ 寺: { samples: files.map((file) => ({ file, thumbUrl: "", pickedBy: "auto" })) } });
        expect(pickSamples([one], list("File:a.jpg", "File:b.jpg"), {}, new Set())[0].file).toBe("File:a.jpg");
        expect(pickSamples([one], list("File:Taqiyah.jpg", "File:b.jpg"), {}, new Set())[0].file).toBe("File:b.jpg");
    });
    it("代表写真を使わず、1か所から1枚だけで、取り先がある", () => {
        expect(picks.filter((p) => covers.has(p.file))).toEqual([]);
        expect(new Set(picks.map((p) => p.spotId)).size).toBe(80);
        for (const p of picks) {
            expect(samples[p.spotId].samples.find((s) => s.file === p.file)?.thumbUrl).toMatch(/^https:\/\/upload\.wikimedia\.org\//);
        }
    });
});

describe("当たりの決め方", () => {
    it("答えの方が細かいのは当たり、答えの方が広いのは当たりにしない", () => {
        expect(sameName("伏見稲荷大社 千本鳥居", "伏見稲荷大社")).toBe(true);
        expect(sameName("横浜", "横浜中華街")).toBe(false);
        expect(sameName("Yokohama", "Yokohama Chinatown")).toBe(false);
        expect(sameName("Kinkaku-ji", "KINKAKUJI")).toBe(true);
        expect(sameName("", "")).toBe(false);
    });
    it("ラテン字の記号の有無は同じと見る。日本語の濁点は見分ける", () => {
        expect(sameName("Zocalo", "Zócalo")).toBe(true);
        expect(sameName("Chateau d'Amboise", "Château d’Amboise")).toBe(true);
        expect(sameName("カラス", "ガラス")).toBe(false);
    });
    it("市や県の名前だけの答えは、名前、英語名、別名、かっこ書きのどこにあっても当たりにしない", () => {
        const china = spot("横浜中華街", { nameEn: "Yokohama Chinatown", aliases: ["横浜"], region: { country: "日本", prefecture: "神奈川県", city: "横浜市" } });
        expect(scoreOne([c("横浜", "Yokohama")], china, indexByName([china]))).toBe("area");
        const luke = spot("ルーカス教会（ドレスデン）", { nameEn: "Lukaskirche (Dresden)", region: { country: "ドイツ", prefecture: "ザクセン州", city: "ドレスデン" } });
        expect(scoreOne([c("ドレスデン", "Dresden")], luke, indexByName([luke]))).toBe("area");
        expect(scoreOne([c("ルーカス教会", "Lukaskirche")], luke, indexByName([luke]))).toBe("first");
    });
    it("空白で区切った細かい方の名前は当たり", () => {
        const s = spot("内子 八日市護国の町並み", { region: { country: "日本", prefecture: "愛媛県", city: "喜多郡内子町" } });
        expect(truthNames(s)).toContain("八日市護国の町並み");
        expect(truthNames(s)).not.toContain("内子");
    });
    it("町そのものが正解のときは、町の名前で当たり", () => {
        const town = spot("リエージュ", { nameEn: "Liège", region: { country: "ベルギー", prefecture: "リエージュ州", city: "リエージュ" } });
        expect(scoreOne([c("リエージュ", "Liege")], town, indexByName([town]))).toBe("first");
    });

    const truth = spot("慈照寺", { nameEn: "Ginkaku-ji", aliases: ["銀閣寺"] });
    const by = indexByName([truth, spot("法然院", { coords: { lat: 35.005, lng: 135.002 } }), spot("清水寺", { coords: { lat: 36, lng: 135 } })]);
    it("当たり、後ろで当たり、空、近い所、間違いを分ける", () => {
        expect(scoreOne([c("銀閣寺")], truth, by)).toBe("first");
        expect(scoreOne([c("どこか", "Ginkakuji")], truth, by)).toBe("first");
        expect(scoreOne([c("清水寺"), c("銀閣寺")], truth, by)).toBe("listed");
        expect(scoreOne([], truth, by)).toBe("empty");
        expect(scoreOne([c("法然院")], truth, by)).toBe("near");
        expect(scoreOne([c("清水寺")], truth, by)).toBe("wrong");
        expect(scoreOne([c("ありそうな寺")], truth, by)).toBe("wrong");
    });
    it("画面に出す条件: 台帳に在る名前だけ、high だけ、いくつまで、を順にかける", () => {
        const got = [{ ...c("ありそうな寺"), confidence: "high" }, { ...c("清水寺"), confidence: "mid" }, { ...c("銀閣寺"), confidence: "high" }];
        const names = (r: Parameters<typeof applyRule>[1]) => applyRule(got, r, by).map((x) => x.name);
        expect(names({ ledger: false, highOnly: false, max: 8 })).toEqual(["ありそうな寺", "清水寺", "銀閣寺"]);
        expect(names({ ledger: true, highOnly: false, max: 8 })).toEqual(["清水寺", "銀閣寺"]);
        expect(names({ ledger: true, highOnly: true, max: 8 })).toEqual(["銀閣寺"]);
        expect(names({ ledger: true, highOnly: false, max: 1 })).toEqual(["清水寺"]);
        expect(RULES).toHaveLength(12);
    });
});

describe("測る道具の決まり", () => {
    const src = readFileSync(join(process.cwd(), "scripts/measure-photo-place.ts"), "utf8");
    it("既定では AI も画像も呼ばず、表と置き場の道具を持たない。答えた名前は公開の作例の1行だけ", () => {
        expect(src.indexOf('includes("--apply")')).toBeLessThan(src.indexOf("new BedrockRuntimeClient"));
        // 記録にモデルの ID を出さない
        for (const line of src.split("\n").filter((l) => /console\./.test(l))) expect(line).not.toMatch(/model\.id|modelId/);
        expect(src).not.toMatch(/client-dynamodb|lib-dynamodb|client-s3|\.\/dynamodb/);
        // 答えた場所の名前を出すのは `ANSWER` の1行だけ（測るのは公開の作例だけなので、だれの写真の中身も出ない）
        const lines = src.split("\n").filter((l) => /console\./.test(l));
        expect(lines.filter((l) => l.includes("`ANSWER ${"))).toHaveLength(1);
        for (const line of lines.filter((l) => !l.includes("`ANSWER ${"))) expect(line).not.toMatch(/\.got\b|truth|nameEn|replyText/);
        // 使う写真の題（公開の作例）を出すのは、下見のときだけ
        expect(src.indexOf("p.file}")).toBeLessThan(src.indexOf("new BedrockRuntimeClient"));
    });
    it("自分の時間の止めが、段の上限より5分以上手前にある", () => {
        const own = Number(/TIME_MS = (\d+) \* 60_000/.exec(src)![1]);
        const yml = readFileSync(join(process.cwd(), ".github/workflows/maintenance.yml"), "utf8");
        const step = Number(/photo-place-accuracy'[\s\S]{0,200}?timeout-minutes: (\d+)/.exec(yml)![1]);
        expect(step - own).toBeGreaterThanOrEqual(5);
    });
});

describe("比べる候補のモデルを呼ぶ前の確かめ", () => {
    const arn = (r: string) => `arn:aws:bedrock:${r}::foundation-model/x`;
    const aws = (regions: string[], status: string | Error, auth = "AUTHORIZED") => {
        const calls: string[] = [];
        const f = (args: string[]) => {
            calls.push(args[1]);
            if (args[1] === "get-inference-profile") return regions.map(arn);
            if (status instanceof Error) throw status;
            return { agreementAvailability: { status }, authorizationStatus: auth };
        };
        return Object.assign(f, { calls });
    };
    const JP = ["ap-northeast-1", "ap-northeast-3"];
    it("処理が日本の外に出うる物は使わない", () => {
        for (const id of ["global.a.b", "apac.a.b", "us.a.b"]) expect(checkModel({ id, agreement: false }, aws(JP, "AVAILABLE"), true).ok).toBe(false);
        expect(checkModel({ id: "jp.a.b", agreement: false }, aws([...JP, "ap-southeast-1"], "AVAILABLE"), true).ok).toBe(false);
        expect(checkModel({ id: "jp.a.b", agreement: false }, aws([], "AVAILABLE"), true).ok).toBe(false);
        expect(checkModel({ id: "jp.a.b", agreement: false }, aws(JP, "AVAILABLE"), false).ok).toBe(true);
    });
    it("契約への同意がまだ、読めない、使えないなら呼ばない。同意してよいと渡されたときだけ通す", () => {
        const m = { id: "a.b", agreement: true };
        expect(checkModel(m, aws(JP, "NOT_AVAILABLE"), false).ok).toBe(false);
        expect(checkModel(m, aws(JP, "PENDING"), false).ok).toBe(false);
        expect(checkModel(m, aws(JP, new Error("denied")), false).ok).toBe(false);
        expect(checkModel(m, aws(JP, "AVAILABLE", "NOT_AUTHORIZED"), false).ok).toBe(false);
        expect(checkModel(m, aws(JP, "AVAILABLE"), false).ok).toBe(true);
        expect(checkModel(m, aws(JP, "NOT_AVAILABLE"), true).ok).toBe(true);
    });
    it("設定の候補は3つまでで、日本の中で処理が終わる形、単価がある、ほかの会社の物には同意の印がある", () => {
        expect(PHOTO_PLACE_CANDIDATES.length).toBeLessThanOrEqual(3);
        for (const m of [PHOTO_PLACE_MODEL, ...PHOTO_PLACE_CANDIDATES]) {
            expect(m.id).not.toMatch(/^(global|apac|us|eu|ca|au|in)\./);
            expect(MODEL_PRICES_USD[m.id]).toBeDefined();
        }
        for (const m of PHOTO_PLACE_CANDIDATES) expect(m.agreement).toBe(!/^(jp\.)?amazon\./.test(m.id));
    });
    it("選び方の文字を読み、知らない物は断る", () => {
        expect(readOptions("", 4)).toEqual({ models: [0, 1, 2, 3], from: 0, agree: false });
        expect(readOptions(" models=0,2  from=16 agree", 4)).toEqual({ models: [0, 2], from: 16, agree: true });
        expect(readOptions("models=0 from=140", 4)).toEqual({ models: [0], from: 140, agree: false });
        for (const bad of ["models=4", "models=", "from=abc", "$(id)", "--apply"]) expect(readOptions(bad, 4)).toBeNull();
    });
    it("モデルごとの設定が頼みに入り、受け付けない温度は送らない", () => {
        const jpeg = new Uint8Array([1]);
        expect(photoPlaceRequest(jpeg, "ja")).toMatchObject({ modelId: PHOTO_PLACE_MODEL.id, inferenceConfig: { temperature: 0 } });
        const other = photoPlaceRequest(jpeg, "ja", { id: "x", extra: { a: 1 } });
        expect(other).toMatchObject({ modelId: "x", additionalModelRequestFields: { a: 1 } });
        expect(other.inferenceConfig).not.toHaveProperty("temperature");
    });
});
