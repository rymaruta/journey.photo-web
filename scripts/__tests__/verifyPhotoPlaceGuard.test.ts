import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// staging の関数を呼び、staging の表の行を消す道具。本番の値で動いたら、本番の利用者の表に触る
const ROOT = join(__dirname, "..", "..");
const wf = readFileSync(join(ROOT, ".github", "workflows", "maintenance.yml"), "utf8");

function run(env: Record<string, string>) {
    const r = spawnSync(join(ROOT, "node_modules", ".bin", "tsx"), [join(ROOT, "scripts", "verify-photo-place.ts")],
        { env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", AWS_REGION: "ap-northeast-1", ...env }, encoding: "utf8" });
    return { code: r.status, out: r.stdout + r.stderr };
}
const STAGING = { PHOTOS_TABLE: "staging-photo-gallery-photos", PHOTO_PLACE_FUNCTION: "photo-gallery-trip-ai-staging-photoPlace" };

describe("verify-photo-place は staging にしか向かない", () => {
    it("Maintenance の段が staging の表と関数を渡している", () => {
        const step = wf.split("\n      - name:").find((s) => s.includes("inputs.task == 'verify-photo-place'")) ?? "";
        for (const [k, v] of Object.entries(STAGING)) expect(step).toContain(`${k}: ${v}`);
        expect(step).not.toMatch(/prod-|-prod/);
    });
    it("表か関数のどちらかが本番なら動かない", () => {
        for (const env of [{ ...STAGING, PHOTOS_TABLE: "prod-photo-gallery-photos" }, { ...STAGING, PHOTO_PLACE_FUNCTION: "photo-gallery-trip-ai-prod-photoPlace" }, {}]) {
            expect(run(env)).toMatchObject({ code: 1, out: expect.stringContaining("staging の表と関数でなければ") });
        }
    }, 60_000);
    it("staging でも、apply を付けなければ呼ばない", () => {
        expect(run(STAGING)).toMatchObject({ code: 0, out: expect.stringContaining("--apply で呼ぶ") });
    }, 60_000);
});
