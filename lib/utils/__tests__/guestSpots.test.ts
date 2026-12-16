import { describe, it, expect, beforeEach, vi } from "vitest";
import {
    GUEST_SPOTS_MAX, addGuestSpot, guestSpotKeys, newestGuestSpot, readGuestSpots,
    removeGuestSpot, restoreGuestSpots, subscribeGuestSpots, takeGuestSpots,
} from "../guestSpots";

/** 登録前の「行きたい場所」（2026-12-16・板の頁27d） */
const KEY = "jp.guestSpots";
const LEGACY = "jp-swipe-wants";

beforeEach(() => localStorage.clear());

describe("この端末の行きたい場所", () => {
    it("入れた順に新しいものが上。同じ鍵は2回入らない", () => {
        expect(addGuestSpot("SPOT-a", { name: "A" })).toBe(true);
        expect(addGuestSpot("SPOT-b")).toBe(true);
        expect(addGuestSpot("SPOT-a")).toBe(true);
        expect(readGuestSpots().map((g) => g.k)).toEqual(["SPOT-b", "SPOT-a"]);
    });

    it("🔴 上限なら入れずに false（古いものを黙って消さない）", () => {
        for (let i = 0; i < GUEST_SPOTS_MAX; i++) addGuestSpot(`SPOT-${i}`);
        expect(addGuestSpot("SPOT-new")).toBe(false);
        const keys = readGuestSpots().map((g) => g.k);
        expect(keys).toHaveLength(GUEST_SPOTS_MAX);
        expect(keys).toContain("SPOT-0");
        expect(keys).not.toContain("SPOT-new");
    });

    it("絵はサイトの中の道か https だけ。おかしな鍵は入れない", () => {
        addGuestSpot("SPOT-a", { image: "javascript:alert(1)", name: "A" });
        addGuestSpot("SPOT-b", { image: "//evil.invalid/x.jpg" });
        addGuestSpot("SPOT-c", { image: "/images/spots/c.jpg" });
        expect(readGuestSpots().find((g) => g.k === "SPOT-a")).toEqual({ k: "SPOT-a", name: "A" });
        expect(readGuestSpots().find((g) => g.k === "SPOT-b")).toEqual({ k: "SPOT-b" });
        expect(readGuestSpots().find((g) => g.k === "SPOT-c")?.image).toBe("/images/spots/c.jpg");
        expect(addGuestSpot("a#b")).toBe(false);
        expect(addGuestSpot("x".repeat(201))).toBe(false);
    });

    it("壊れた中身は空として読む", () => {
        localStorage.setItem(KEY, "{oops");
        expect(readGuestSpots()).toEqual([]);
        localStorage.setItem(KEY, JSON.stringify([{ k: 1 }, null, { k: "SPOT-a" }]));
        expect(readGuestSpots()).toEqual([{ k: "SPOT-a" }]);
    });

    it("前の払う画面の控え（古い順の鍵）を後ろに足して読み、次に書いたら消す", () => {
        localStorage.setItem(LEGACY, JSON.stringify(["SPOT-old1", "SPOT-old2"]));
        localStorage.setItem(KEY, JSON.stringify([{ k: "SPOT-now" }]));
        expect(readGuestSpots().map((g) => g.k)).toEqual(["SPOT-now", "SPOT-old2", "SPOT-old1"]);
        removeGuestSpot("SPOT-now");
        expect(localStorage.getItem(LEGACY)).toBeNull();
        expect(readGuestSpots().map((g) => g.k)).toEqual(["SPOT-old2", "SPOT-old1"]);
    });

    it("全部外すと控えごと消える", () => {
        addGuestSpot("SPOT-a");
        removeGuestSpot("SPOT-a");
        expect(localStorage.getItem(KEY)).toBeNull();
    });

    it("取り出すと端末から消え、戻すと今ある分の後ろに入る", () => {
        addGuestSpot("SPOT-a");
        addGuestSpot("SPOT-b");
        const taken = takeGuestSpots();
        expect(taken.map((g) => g.k)).toEqual(["SPOT-b", "SPOT-a"]);
        expect(localStorage.getItem(KEY)).toBeNull();
        expect(takeGuestSpots()).toEqual([]);
        addGuestSpot("SPOT-c");
        restoreGuestSpots(taken);
        expect(readGuestSpots().map((g) => g.k)).toEqual(["SPOT-c", "SPOT-b", "SPOT-a"]);
    });

    it("鍵の一覧は中身が同じなら同じ配列を返す", () => {
        addGuestSpot("SPOT-a");
        expect(guestSpotKeys()).toBe(guestSpotKeys());
    });

    it("登録の頁に載せるのは、名前のある中でいちばん新しいもの", () => {
        addGuestSpot("SPOT-a", { name: "A" });
        addGuestSpot("SPOT-b");
        expect(newestGuestSpot()?.name).toBe("A");
    });

    it("書くたびに見ている人へ知らせる。ほかのタブの書き込みでも知らせる", () => {
        const cb = vi.fn();
        const off = subscribeGuestSpots(cb);
        addGuestSpot("SPOT-a");
        expect(cb).toHaveBeenCalledTimes(1);
        window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
        expect(cb).toHaveBeenCalledTimes(2);
        window.dispatchEvent(new StorageEvent("storage", { key: "other" }));
        expect(cb).toHaveBeenCalledTimes(2);
        off();
        addGuestSpot("SPOT-b");
        expect(cb).toHaveBeenCalledTimes(2);
    });
});
