import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const fetchPhotoById = vi.hoisted(() => vi.fn());
vi.mock("../../utils/photoById", () => ({ fetchPhotoById }));
import { useLoosePhotos } from "../useLoosePhotos";

beforeEach(() => { fetchPhotoById.mockReset(); });

describe("一覧に無い日常の写真", () => {
    it("1枚ずつ読み、日常だけを返す。消えた写真と読めなかった写真は無いものとして扱う", async () => {
        fetchPhotoById.mockImplementation(async (id: string) => {
            if (id === "gone") return null;
            if (id === "bad") throw new Error("x");
            return { id, src: "s", ...(id === "d" ? { kind: "daily" } : {}) };
        });
        const ids = ["d", "gone", "bad", "restricted"];
        const { result } = renderHook(() => useLoosePhotos(ids));
        expect(result.current.pending).toBe(true);
        await waitFor(() => expect(result.current.pending).toBe(false));
        expect([...result.current.found.keys()]).toEqual(["d"]);
    });
    it("足りない写真が無ければ、聞きに行かず待たせない", () => {
        const { result } = renderHook(() => useLoosePhotos(null));
        expect(result.current.pending).toBe(false);
        expect(fetchPhotoById).not.toHaveBeenCalled();
    });
});
