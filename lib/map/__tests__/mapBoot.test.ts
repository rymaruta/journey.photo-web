// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mapBootScript } from "../mapBoot";
import { loadMapkit, MAPKIT_CALLBACK, MAPKIT_SCRIPT_URL, resetMapkitLoader } from "../mapkitLoader";
import { jstDay, MAPKIT_BOOT_TOKEN, MAPKIT_FALLBACK_DAY_KEY, requestMapkitToken, resetMapkitToken } from "../mapkitToken";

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
        const mk = { init() {}, Map: function Map() {} };
        w.mapkit = mk;
        (w[MAPKIT_CALLBACK] as () => void)();
        expect(await p).toBe(mk);
    });

    it("先に読み始めた部品が失敗していたら、読み直す", () => {
        run();
        scripts()[0].dispatchEvent(new Event("error"));
        loadMapkit().catch(() => undefined);
        expect(scripts()).toHaveLength(2);
    });

    it("今日の上限に届いた日は、鍵も部品も取りに行かない", () => {
        localStorage.setItem(MAPKIT_FALLBACK_DAY_KEY, jstDay(Date.now()));
        run();
        expect(fetchMock).not.toHaveBeenCalled();
        expect(scripts()).toHaveLength(0);
    });
});
