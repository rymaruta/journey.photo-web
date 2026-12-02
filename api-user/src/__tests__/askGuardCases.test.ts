import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { guardAnswer, refuseBeforeCall } from "../aiGuard";

/**
 * 「AI に頼む」の断る・通すの表（2026-12-01 判断）。iOS の `Tests/Fixtures/ask-guard-cases.json` の写しを
 * `fixtures/ask-guard-cases.json` に置き、iOS の `AskGuardTests` と同じ表に当てる。
 *
 * 写しを替えるときは、iOS の表をそのまま写し、下の `ASK_GUARD_CASES_SHA256` を新しい中身の SHA-256 に直す。
 * iOS の試験にも同じ値を置けば、片方だけ直したときに落ちる（`shasum -a 256 Tests/Fixtures/ask-guard-cases.json`）。
 */
const ASK_GUARD_CASES_SHA256 = "7ff922aaefc05bf15cbbca35269266cfe60443ca7b148157bc760efd58b7a3db";

const raw = readFileSync(join(__dirname, "fixtures", "ask-guard-cases.json"));
const cases = JSON.parse(raw.toString("utf8")) as { decline: string[]; allow: string[]; leak: string[]; clean: string[] };

describe("iOS と同じ表（ask-guard-cases.json）", () => {
    it("写しは iOS の表と同じ中身（SHA-256）", () => {
        expect(createHash("sha256").update(raw).digest("hex")).toBe(ASK_GUARD_CASES_SHA256);
    });
    it("表が読めている（件数と、断ると通すが重ならないこと）", () => {
        expect(cases.decline.length).toBeGreaterThanOrEqual(250);
        expect(cases.allow.length).toBeGreaterThanOrEqual(80);
        expect(cases.leak.length).toBeGreaterThanOrEqual(60);
        expect(cases.clean.length).toBeGreaterThanOrEqual(20);
        expect(cases.decline.filter((q) => cases.allow.includes(q))).toEqual([]);
    });
    it("断る質問は、全部呼ぶ前に断る", () => {
        expect(cases.decline.filter((q) => !refuseBeforeCall(q))).toEqual([]);
    });
    it("通す質問は、どれも断らない", () => {
        expect(cases.allow.filter((q) => refuseBeforeCall(q))).toEqual([]);
    });
    it("断る答えは、全部断りに替える", () => {
        expect(cases.leak.filter((a) => guardAnswer(a) !== null)).toEqual([]);
    });
    it("そのまま出す答えは、変えずに出す", () => {
        expect(cases.clean.filter((a) => guardAnswer(a) !== a)).toEqual([]);
    });
});
