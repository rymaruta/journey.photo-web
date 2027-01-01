import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const userFetch = vi.hoisted(() => vi.fn());
const userPublicFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/utils/api", () => ({ userFetch, userPublicFetch }));

/** 頁を開き直した時と同じ（この画面で送ったものの控えは消え、localStorage は残る） */
async function freshPage() {
    vi.resetModules();
    return (await import("@/lib/utils/photoView")).sendPhotoView;
}
const robot = (v: boolean) => Object.defineProperty(navigator, "webdriver", { value: v, configurable: true });

beforeEach(() => {
    localStorage.clear();
    robot(false);
    userFetch.mockReset().mockResolvedValue({ ok: true });
    userPublicFetch.mockReset().mockResolvedValue({ ok: true });
});
afterEach(() => robot(false));

describe("写真を見たことを送る", () => {
    it("ログインしていなければ認証なしの口、していれば会員の口", async () => {
        const send = await freshPage();
        await send("p 1", null);
        await send("p 1", "u1");
        expect(userPublicFetch.mock.calls).toEqual([["/photos/p%201/view", { method: "POST" }]]);
        expect(userFetch.mock.calls).toEqual([["/user/photos/p%201/view", { method: "POST" }]]);
    });

    it("同じ人の同じ写真は、頁を開き直しても1回だけ", async () => {
        await (await freshPage())("p1", null);
        await (await freshPage())("p1", null);
        await (await freshPage())("p2", null);
        expect(userPublicFetch).toHaveBeenCalledTimes(2);
    });

    it("会員が見た写真は、端末に残さない", async () => {
        await (await freshPage())("p1", "u1");
        expect(userFetch).toHaveBeenCalledTimes(1);
        expect(localStorage.length).toBe(0);
    });

    it("前のログインが残っているのに確かめられない人は、ログインしていない人として数えない", async () => {
        localStorage.setItem("CognitoIdentityServiceProvider.client.LastAuthUser", "me");
        await (await freshPage())("p1", null);
        expect(userPublicFetch).not.toHaveBeenCalled();
    });

    it("送れなかった回は控えず、次に開いたときに送る", async () => {
        const send = await freshPage();
        userPublicFetch.mockResolvedValueOnce({ ok: false, status: 429 });
        await send("p1", null);
        await send("p1", null);
        await send("p1", null);
        expect(userPublicFetch).toHaveBeenCalledTimes(2);
    });

    it("機械が動かしているブラウザは数えない", async () => {
        robot(true);
        await (await freshPage())("p1", null);
        expect(userPublicFetch).not.toHaveBeenCalled();
    });

    it("localStorage が使えなくても、この画面の中では1回だけ送る", async () => {
        const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("SecurityError"); });
        const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("SecurityError"); });
        const send = await freshPage();
        await send("p1", null);
        await send("p1", null);
        expect(userPublicFetch).toHaveBeenCalledTimes(1);
        get.mockRestore(); set.mockRestore();
    });
});
