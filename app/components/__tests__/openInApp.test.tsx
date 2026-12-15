import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

const { appOpenHref, appOpenHrefFor, appOpenHereHref, appPathFor, isIPhone, useAppFallback, useAppOpenHref } = await import("../openInApp");

// 観光スポットの頁から、アプリのその画面を開く（2026-11-18・札 journey.photo-ios#545。2026-11-29 から押す所はアプリの札だけ）。
// iPhone で見ている人だけ。押した先は「もう一方の本番のホスト」の同じ頁（同じドメインの中のリンクは Safari がアプリで開かないため）

/** 札（`SpotNext`）と同じ使い方: 受け皿を置き、開く先を出す */
function Probe({ slug }: { slug: string }) {
    useAppFallback();
    const href = useAppOpenHref(slug);
    return <output data-testid="href">{href}</output>;
}
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";
const STORE = "https://apps.apple.com/jp/app/id6814335283";

let uaSpy: ReturnType<typeof vi.spyOn> | null = null;
const setUA = (ua: string) => { uaSpy = vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(ua); };

beforeEach(() => {
    window.history.replaceState(null, "", "/spots/abukumado");
});
afterEach(() => { uaSpy?.mockRestore(); uaSpy = null; vi.restoreAllMocks(); });

describe("appOpenHref", () => {
    it("journey-photo.com から見ていれば www へ、www からなら journey-photo.com へ（同じ頁に ?app=save）", () => {
        expect(appOpenHref("journey-photo.com", "abukumado")).toBe("https://www.journey-photo.com/spots/abukumado?app=save");
        expect(appOpenHref("www.journey-photo.com", "abukumado")).toBe("https://journey-photo.com/spots/abukumado?app=save");
    });
    it("本番のホストでなければ（staging・手元）App Store へ直に", () => {
        expect(appOpenHref("localhost", "abukumado")).toBe(STORE);
        expect(appOpenHref("d15fn3rcaiymu9.cloudfront.net", "abukumado")).toBe(STORE);
    });
    it("slug は URL に安全な形にする", () => {
        expect(appOpenHref("journey-photo.com", "a b")).toBe("https://www.journey-photo.com/spots/a%20b?app=save");
    });
});

describe("isIPhone", () => {
    it("iPhone だけ（iPad・Mac・Android は違う）", () => {
        expect(isIPhone(IPHONE)).toBe(true);
        for (const ua of [IPAD, MAC, ANDROID]) expect(isIPhone(ua), ua).toBe(false);
    });
});

describe("useAppOpenHref・useAppFallback", () => {
    it("iPhone なら開く先を返す（テストのホストは本番でないので App Store へ直に）", () => {
        setUA(IPHONE);
        render(<Probe slug="abukumado" />);
        expect(screen.getByTestId("href").textContent).toBe(STORE);
    });

    it("iPhone でなければ空（札は App Store の頁へのボタンのまま）", () => {
        for (const ua of [ANDROID, IPAD, MAC]) {
            setUA(ua);
            const { unmount } = render(<Probe slug="abukumado" />);
            expect(screen.getByTestId("href").textContent, ua).toBe("");
            unmount();
            uaSpy?.mockRestore();
        }
    });

    it("?app=save で開いた iPhone（アプリが入っていない人）は App Store へ移す", () => {
        setUA(IPHONE);
        window.history.replaceState(null, "", "/spots/abukumado?app=save");
        const replace = vi.fn();
        const loc = window.location;
        vi.spyOn(window, "location", "get").mockReturnValue({ ...loc, href: loc.href, replace } as unknown as Location);
        render(<Probe slug="abukumado" />);
        expect(replace).toHaveBeenCalledWith(STORE);
    });

    it("?app=save でも iPhone でなければ移さず、印だけ URL から消す", () => {
        setUA(MAC);
        window.history.replaceState(null, "", "/spots/abukumado?app=save&x=1#top");
        render(<Probe slug="abukumado" />);
        expect(window.location.pathname + window.location.search + window.location.hash).toBe("/spots/abukumado?x=1#top");
    });

    it("印が無ければ何もしない", () => {
        setUA(IPHONE);
        const replace = vi.fn();
        const loc = window.location;
        vi.spyOn(window, "location", "get").mockReturnValue({ ...loc, href: loc.href, replace } as unknown as Location);
        render(<Probe slug="abukumado" />);
        expect(replace).not.toHaveBeenCalled();
    });
});

// いま見ている頁をアプリで開く（2026-12-16・札 journey.photo-ios#545 の第2段・デザインの頁25 案1）。
// 道はアプリの `SiteLink.parse` と AASA の `applinks` が受ける形だけ
describe("appPathFor", () => {
    it.each([
        ["/photo/abc_1", "", "/photo/abc_1"],
        ["/", "?photo=abc-1", "/photo/abc-1"],
        ["/users/u-1", "", "/users/u-1"],
        ["/users", "?id=u-1", "/users?id=u-1"],
        ["/qr", "?t=Pass_1", "/qr?t=Pass_1"],
        ["/spots/abukumado", "", "/spots/abukumado"],
        ["/spots/abukumado/", "", "/spots/abukumado"],
    ])("%s%s はアプリの %s で開ける", (pathname, search, want) => {
        expect(appPathFor(pathname, search)).toBe(want);
    });
    it.each([
        ["/", ""],
        ["/spots/sakura", ""],
        ["/spots/momiji", ""],
        ["/spots/snow", ""],
        ["/users/search", ""],
        ["/users/trip", ""],
        ["/users/u-1/trip", ""],
        ["/spots/kyoto/kiyomizu", ""],
        ["/search", "?q=photo"],
        ["/tag/finland", ""],
        ["/photo/a%20b", ""],
        ["/", "?photo=a/b"],
        ["/users", "?id="],
        ["/qr", ""],
    ])("%s%s はアプリに受ける画面が無いので開かない", (pathname, search) => {
        expect(appPathFor(pathname, search)).toBeNull();
    });
    it("長すぎる id は渡さない（アプリの PathID と同じ 128 字まで）", () => {
        expect(appPathFor(`/photo/${"a".repeat(128)}`, "")).toBe(`/photo/${"a".repeat(128)}`);
        expect(appPathFor(`/photo/${"a".repeat(129)}`, "")).toBeNull();
    });
});

describe("appOpenHrefFor", () => {
    it("もう一方の本番のホストへ、印 ?app=save を付けて（? があれば & でつなぐ）", () => {
        expect(appOpenHrefFor("journey-photo.com", "/photo/abc")).toBe("https://www.journey-photo.com/photo/abc?app=save");
        expect(appOpenHrefFor("www.journey-photo.com", "/users?id=u-1")).toBe("https://journey-photo.com/users?id=u-1&app=save");
    });
    it("本番でなければ App Store へ直に", () => {
        expect(appOpenHrefFor("localhost", "/photo/abc")).toBe(STORE);
    });
});

describe("appOpenHereHref", () => {
    it("アプリを入れられる iPhone で、本番のホストで、開ける頁のときだけ", () => {
        expect(appOpenHereHref(IPHONE, "journey-photo.com", "/photo/abc", "")).toBe("https://www.journey-photo.com/photo/abc?app=save");
        expect(appOpenHereHref(IPHONE, "journey-photo.com", "/tag/finland", "")).toBe("");
        expect(appOpenHereHref(IPHONE, "localhost", "/photo/abc", "")).toBe("");
        expect(appOpenHereHref(ANDROID, "journey-photo.com", "/photo/abc", "")).toBe("");
        expect(appOpenHereHref(IPAD, "journey-photo.com", "/photo/abc", "")).toBe("");
        expect(appOpenHereHref(MAC, "journey-photo.com", "/photo/abc", "")).toBe("");
    });
    it("アプリの入らない iOS 15 の iPhone には出さない", () => {
        const ios15 = "Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1";
        expect(appOpenHereHref(ios15, "journey-photo.com", "/photo/abc", "")).toBe("");
    });
});
