// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mapBootScript } from "../mapBoot";
import { loadMapkit, MAPKIT_CALLBACK, MAPKIT_LOAD_TIMEOUT_MS, MAPKIT_SCRIPT_URL, resetMapkitLoader } from "../mapkitLoader";
import { jstDay, MAPKIT_BOOT_TOKEN, MAPKIT_FALLBACK_DAY_KEY, MAPKIT_TOKEN_TIMEOUT_MS, requestMapkitToken, resetMapkitToken } from "../mapkitToken";

const w = window as unknown as Record<string, unknown>;
const ok = () => new Response(JSON.stringify({ mapkit: true, token: "a.b.c", expiresAt: Date.now() + 1800_000 }));
const fetchMock = vi.fn(async (_url: string) => ok());
const run = () => { new Function(mapBootScript("https://api.example.com/"))(); };
const scripts = () => [...document.head.querySelectorAll<HTMLScriptElement>(`script[data-callback="${MAPKIT_CALLBACK}"]`)];

beforeEach(() => {
    document.head.replaceChildren();
    localStorage.clear();
    delete w.mapkit;
    delete w[MAPKIT_BOOT_TOKEN];
    resetMapkitLoader();
    resetMapkitToken();
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
});

describe("/map の HTML から、鍵と部品を先に取り始める", () => {
    it("鍵は1回だけ頼む。地図を作る側はその返事を使い、頼み直さない（表示1回＝鍵1回）", async () => {
        run();
        expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["https://api.example.com/mapkit/token"]);
        expect((await requestMapkitToken())?.token).toBe("a.b.c");
        expect(fetchMock).toHaveBeenCalledTimes(1);
        // 鍵は画面に残さない
        expect(w[MAPKIT_BOOT_TOKEN]).toBeUndefined();
    });

    it("部品も1回だけ読む。先に読み始めた script が済んだら、そのまま使う", async () => {
        run();
        const [s] = scripts();
        expect(s.src).toBe(MAPKIT_SCRIPT_URL);
        expect(s.dataset.libraries).toBe("map,annotations");
        const p = loadMapkit();
        expect(scripts()).toHaveLength(1);
        const mk = { init() {}, Map: function Map() {}, Annotation: function Annotation() {} };
        w.mapkit = mk;
        (w[MAPKIT_CALLBACK] as () => void)();
        expect(await p).toBe(mk);
    });

    it("先に読み始めた部品が失敗していたら、読み直す", () => {
        run();
        const [dead] = scripts();
        dead.dispatchEvent(new Event("error"));
        loadMapkit().catch(() => undefined);
        expect(scripts()).toHaveLength(1);
        expect(scripts()[0]).not.toBe(dead);
    });

    it("部品が時間切れになったら、次の地図は新しく読み直す（来ない返事を待ち続けない）", async () => {
        vi.useFakeTimers();
        try {
            run();
            const [dead] = scripts();
            const p = loadMapkit().catch((e: Error) => e.message);
            await vi.advanceTimersByTimeAsync(MAPKIT_LOAD_TIMEOUT_MS);
            expect(await p).toBe("mapkit-timeout");
            loadMapkit().catch(() => undefined);
            expect(scripts()).toHaveLength(1);
            expect(scripts()[0]).not.toBe(dead);
        } finally { vi.useRealTimers(); }
    });

    it("部品が届く途中に引き取っても落ちず、知らせを待つ（本物は、届く前の `mapkit.Map` を見ると例外を出す）", async () => {
        run();
        const mk = { init() {}, get Map(): unknown { throw new Error("[MapKit] mapkit.Map is available after loading the following library: map."); } };
        w.mapkit = mk;
        let done = false;
        const p = loadMapkit().then(() => { done = true; });
        await Promise.resolve();
        expect(done).toBe(false);
        w.mapkit = { init() {}, Map: function Map() {}, Annotation: function Annotation() {} };
        (w[MAPKIT_CALLBACK] as () => void)();
        await p;
        expect(done).toBe(true);
    });

    it("先に頼んだ鍵が期限切れか、通信に失敗していたら、頼み直す", async () => {
        fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ mapkit: true, token: "old", expiresAt: Date.now() - 1 })));
        run();
        expect((await requestMapkitToken())?.token).toBe("a.b.c");
        fetchMock.mockImplementationOnce(async () => { throw new TypeError("Failed to fetch"); });
        run();
        expect((await requestMapkitToken())?.token).toBe("a.b.c");
        expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it("返事の本文が届かないまま止まっても、4秒で予備の地図へ進む", async () => {
        vi.useFakeTimers();
        try {
            fetchMock.mockImplementationOnce(async () => new Response(new ReadableStream()));
            run();
            const p = requestMapkitToken();
            await vi.advanceTimersByTimeAsync(MAPKIT_TOKEN_TIMEOUT_MS);
            expect(await p).toBeNull();
        } finally { vi.useRealTimers(); }
    });

    it("今日の上限に届いた日は、鍵も部品も取りに行かない", () => {
        localStorage.setItem(MAPKIT_FALLBACK_DAY_KEY, jstDay(Date.now()));
        run();
        expect(fetchMock).not.toHaveBeenCalled();
        expect(scripts()).toHaveLength(0);
    });
});
