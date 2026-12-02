import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Apple の地図（MapKit JS）の鍵を SSM に置く台本（`scripts/mapkit-key-to-ssm.js`・札 journey.photo-ios#798）と、
 * トークンの口のスタック（`api-user/serverless.mapkit.yml`）が同じ置き場を指すこと。
 * 片方だけ名前を変えると「置いたのに口は鍵が無いと言う」になり、黙って予備の地図のままになる
 */
const ROOT = join(__dirname, "..", "..");
/* eslint-disable @typescript-eslint/no-require-imports */
const script = require("../mapkit-key-to-ssm.js") as {
    mapkitParamsForStage: (stage: string) => { key: string; keyId: string };
    normalizeKeyId: (raw: unknown) => string;
};
const YML = readFileSync(join(ROOT, "api-user", "serverless.mapkit.yml"), "utf8");

describe("mapkit-key-to-ssm", () => {
    it("置き場は環境ごと。prod と staging のほかは止める", () => {
        expect(script.mapkitParamsForStage("prod")).toEqual({ key: "/journey-photo/prod/mapkit/private-key", keyId: "/journey-photo/prod/mapkit/key-id" });
        expect(script.mapkitParamsForStage("staging").key).toBe("/journey-photo/staging/mapkit/private-key");
        expect(() => script.mapkitParamsForStage("dev")).toThrow();
    });

    it("スタックの口は同じ置き場を読み、その道の下だけを読める", () => {
        expect(YML).toContain("MAPKIT_KEY_PARAM: /journey-photo/${sls:stage}/mapkit/private-key");
        expect(YML).toContain("MAPKIT_KEY_ID_PARAM: /journey-photo/${sls:stage}/mapkit/key-id");
        expect(YML).toContain("parameter/journey-photo/${sls:stage}/mapkit/*");
    });

    it("鍵の ID は Apple の 10 文字だけ通す", () => {
        expect(script.normalizeKeyId(" ABC123DEFG\n")).toBe("ABC123DEFG");
        for (const bad of ["", "abc123defg", "ABC123DEF", "ABC123DEFGH", undefined]) expect(() => script.normalizeKeyId(bad)).toThrow();
    });

    it("鍵の形の断りは、どの Secrets かを名指しする（中身は出さない）", () => {
        const { normalizePem } = require("../apple-signin-key-to-ssm.js") as { normalizePem: (raw: string, label?: string) => unknown };
        expect(() => normalizePem("x", "secrets.MAPKIT_PRIVATE_KEY")).toThrow(/secrets\.MAPKIT_PRIVATE_KEY/);
    });
});
