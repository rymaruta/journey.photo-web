import { describe, it, expect, beforeEach, vi } from "vitest";
import { SIGNED_IN_HINT_ATTR, signedInHintScript, clearSignedInHint, SIGNED_IN_HINT_CSS, HINT_FALLBACK_MS, HINT_READY_FLAG, markSignedInHintReady } from "../signedInHint";

/** ホームのちらつき止め（2026-12-02 札 journey.photo-ios#796 の確かめ役）。描く前に、ログインの控えがあるかだけを見て印を付ける */
describe("signedInHint", () => {
    beforeEach(() => {
        localStorage.clear();
        document.documentElement.removeAttribute(SIGNED_IN_HINT_ATTR);
        delete (window as unknown as Record<string, unknown>)[HINT_READY_FLAG];
    });

    it("ログインの控えがある端末だけに印を付ける（中身は読まない）", () => {
        new Function(signedInHintScript("abc123"))();
        expect(document.documentElement.hasAttribute(SIGNED_IN_HINT_ATTR)).toBe(false);
        localStorage.setItem("CognitoIdentityServiceProvider.abc123.LastAuthUser", "u1");
        new Function(signedInHintScript("abc123"))();
        expect(document.documentElement.hasAttribute(SIGNED_IN_HINT_ATTR)).toBe(true);
        clearSignedInHint();
        expect(document.documentElement.hasAttribute(SIGNED_IN_HINT_ATTR)).toBe(false);
    });

    it("形の違う clientId は埋めない（スクリプトに値を差し込ませない）", () => {
        expect(signedInHintScript('x");alert(1);("')).toBe("");
        expect(signedInHintScript("")).toBe("");
    });

    it("印がある間はログインの前のホームを隠し、骨組みを出す。印が無ければ骨組みは出さない", () => {
        expect(SIGNED_IN_HINT_CSS).toContain("[data-show-when-signed-in]{display:none}");
        expect(SIGNED_IN_HINT_CSS).toContain("html[data-signed-in-hint] [data-hide-when-signed-in]{display:none!important}");
    });

    it("JS が読めず頁が組み上がらなければ、時計で印を外してログインの前のホームに戻す。組み上がったら外さない", () => {
        vi.useFakeTimers();
        try {
            localStorage.setItem("CognitoIdentityServiceProvider.abc123.LastAuthUser", "u1");
            new Function(signedInHintScript("abc123"))();
            vi.advanceTimersByTime(HINT_FALLBACK_MS - 1);
            expect(document.documentElement.hasAttribute(SIGNED_IN_HINT_ATTR)).toBe(true);
            vi.advanceTimersByTime(1);
            expect(document.documentElement.hasAttribute(SIGNED_IN_HINT_ATTR), "骨組みのまま").toBe(false);

            new Function(signedInHintScript("abc123"))();
            markSignedInHintReady();
            vi.advanceTimersByTime(HINT_FALLBACK_MS);
            expect(document.documentElement.hasAttribute(SIGNED_IN_HINT_ATTR), "組み上がったのに外した").toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });
});
