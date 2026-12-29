import { describe, it, expect, vi, afterEach } from "vitest";
import { APP_FALLBACK_SCRIPT } from "../appFallbackScript";
import { APP_STORE_URL } from "../../../app/components/AppInstallCard";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36";

/** `<head>` の script を、決めた端末と URL で動かす。移した先を返す（移さなければ null） */
function run(ua: string, search: string): string | null {
    const replace = vi.fn();
    new Function("navigator", "location", APP_FALLBACK_SCRIPT)({ userAgent: ua }, { search, replace });
    return replace.mock.calls[0]?.[0] ?? null;
}
afterEach(() => vi.restoreAllMocks());

describe("アプリが入っていない iPhone の人を、描く前に App Store へ移す", () => {
    it("印（?app=save）のある iPhone だけを、札と同じ App Store の頁へ", () => {
        expect(run(IPHONE, "?app=save")).toBe(APP_STORE_URL);
        expect(run(IPHONE, "?id=a&app=save")).toBe(APP_STORE_URL);
    });
    it("印の無い頁、ほかの値、iPhone でない端末では何もしない", () => {
        expect(run(IPHONE, "")).toBeNull();
        expect(run(IPHONE, "?app=1")).toBeNull();
        expect(run(ANDROID, "?app=save")).toBeNull();
    });
});
