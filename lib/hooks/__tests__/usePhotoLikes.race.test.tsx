import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

// **いいねした直後に次の写真へ送ると、そこのハートが効かなかった。**
//
// 連打止めの番人（`busyRef`）が、前の写真の応答が返るまで立ったままだった。
// `toggle` は入口で抜けるので、何も飛ばず知らせも出ない。`usePhotoSave` は
// 同じ穴を先に塞いでいて、いいねの側だけ残っていた（`usePhotoSave.race.test.tsx` の対）。
const mockUserFetch = vi.hoisted(() => vi.fn());
vi.mock("../../utils/api", () => ({
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    userPublicFetch: async () => ({ ok: false }),
    isGoneResponse: async () => false, sessionErrorMessage: () => null, readApiError: async () => "",
}));
vi.mock("../../utils/log", () => ({ log: { warn: () => {}, error: () => {}, info: () => {} } }));
vi.mock("../../utils/analytics", () => ({ track: () => {} }));
vi.mock("../useFavorites", () => ({
    useFavorites: () => ({ favorites: [], isFavorite: () => false, toggleFavorite: () => {} }),
}));
import { usePhotoLikes } from "../usePhotoLikes";

const ok = (body: unknown) => ({ ok: true, json: async () => body });
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

/** いいねの要求を全部握る（返すのは試験が決める）。自分のいいねの有無を聞く口は「読めない」で返す */
let held: Array<{ path: string; method?: string; release: (v: unknown) => void }> = [];
const likesTo = (path: string) => held.filter((h) => h.path === path);

beforeEach(() => {
    held = [];
    mockUserFetch.mockReset().mockImplementation((path: string, init?: { method?: string }) => {
        if (!path.endsWith("/like")) return Promise.resolve({ ok: false });
        return new Promise((release) => { held.push({ path, method: init?.method, release }); });
    });
});

const open = () => renderHook(({ id }) => usePhotoLikes(id, 3, true), { initialProps: { id: "p1" } });

describe("いいねの応答を待っている間に、次の写真へ送る", () => {
    it("次の写真のハートがすぐ効く（前の写真の応答を待たない）", async () => {
        const { result, rerender } = open();
        await act(async () => { void result.current.toggle(); await flush(); });
        expect(result.current.pending).toBe(true);

        rerender({ id: "p2" });
        expect(result.current.pending, "次の写真のハートが押せない").toBe(false);
        expect(result.current.liked).toBe(false);

        await act(async () => { void result.current.toggle(); await flush(); });
        expect(likesTo("/photos/p2/like").map((h) => h.method), "押したのに何も飛んでいない").toEqual(["POST"]);
        expect(result.current.liked).toBe(true);
    });

    it("前の写真の応答が着地しても、いまの写真の連打止めは外れない", async () => {
        const { result, rerender } = open();
        await act(async () => { void result.current.toggle(); await flush(); });
        rerender({ id: "p2" });
        await act(async () => { void result.current.toggle(); await flush(); });

        await act(async () => { likesTo("/photos/p1/like")[0].release(ok({ likes: 99 })); await flush(); });
        expect(result.current.pending).toBe(true);
        expect(result.current.count, "前の写真の数が出ている").toBe(4);

        // ここでもう一度押しても、飛行中なので何も飛ばない（DELETE が混ざらない）
        await act(async () => { void result.current.toggle(); await flush(); });
        expect(likesTo("/photos/p2/like").map((h) => h.method)).toEqual(["POST"]);

        await act(async () => { likesTo("/photos/p2/like")[0].release(ok({ likes: 4 })); await flush(); });
        expect(result.current.pending).toBe(false);
    });
});
