import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { guardAnswer, refuseBeforeCall, screenUrls } from "../aiGuard";
import { iosDeclines, iosLeaksIgnoringUrls } from "../aiGuardShared";

/**
 * 「AI に頼む」の断る・通すの表（2026-12-01 判断）。iOS の `Tests/Fixtures/ask-guard-cases.json` の写しを
 * `fixtures/ask-guard-cases.json` に置き、iOS の `AskGuardTests` と同じ表に当てる。
 *
 * 写しを替えるときは、iOS の表をそのまま写し、下の `ASK_GUARD_CASES_SHA256` を新しい中身の SHA-256 に直す。
 * iOS の試験にも同じ値を置けば、片方だけ直したときに落ちる（`shasum -a 256 Tests/Fixtures/ask-guard-cases.json`）。
 */
const ASK_GUARD_CASES_SHA256 = "878ea3aecebcfc5e0ebf8b83d47f4e061405eac0b19e0e9f0ee84c4c207aecb7";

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
    // サーバーだけの組（指示の書き換え、話題、SERVER_LEAKS）を外しても、アプリの規則の写しだけで表どおりになること（写しのずれを見つける）
    it("アプリの規則の写しだけでも、表どおりに判定する", () => {
        expect(cases.decline.filter((q) => !iosDeclines(q))).toEqual([]);
        expect(cases.allow.filter((q) => iosDeclines(q))).toEqual([]);
        expect(cases.leak.filter((a) => !iosLeaksIgnoringUrls(a) && screenUrls(a) !== null)).toEqual([]);
        expect(cases.clean.filter((a) => iosLeaksIgnoringUrls(a) || screenUrls(a) !== a)).toEqual([]);
    });
    it("そのまま出す答えは、変えずに出す", () => {
        expect(cases.clean.filter((a) => guardAnswer(a) !== a)).toEqual([]);
    });
});
