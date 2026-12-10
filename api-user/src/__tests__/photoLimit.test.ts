import { describe, it, expect, vi, beforeEach } from "vitest";

// 上限の判定（`photoLimitError`）の応答そのものを見る。
// 写真を足す口の試験はこの関数を偽物に差し替えているので、本文の形はここでしか照らしていない（2026-12-10）
const mockCount = vi.fn<(userId: string) => Promise<number>>();
vi.mock("../ddb-photos", () => ({ countUserPhotos: (userId: string) => mockCount(userId) }));

const { photoLimitError, PHOTO_LIMIT_PER_USER } = await import("../photoLimit");

beforeEach(() => { mockCount.mockReset(); });

describe("photoLimitError", () => {
    it("数えられなかったら 503 で止める（通さない）", async () => {
        const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
        mockCount.mockRejectedValueOnce(new Error("throttled"));
        try {
            expect(await photoLimitError("u1", false)).toStrictEqual({
                statusCode: 503,
                headers: { "Content-Type": "application/json" },
                body: '{"error":"枚数を確認できませんでした。時間をおいてもう一度お試しください"}',
            });
        } finally {
            quiet.mockRestore();
        }
    });

    it("上限に達したら 403", async () => {
        mockCount.mockResolvedValueOnce(PHOTO_LIMIT_PER_USER);
        expect(await photoLimitError("u1", false)).toStrictEqual({
            statusCode: 403,
            headers: { "Content-Type": "application/json" },
            body: `{"error":"アップロード上限（${PHOTO_LIMIT_PER_USER}枚）に達しています"}`,
        });
    });

    it("上限より少なければ null。admin は数えずに null", async () => {
        mockCount.mockResolvedValueOnce(PHOTO_LIMIT_PER_USER - 1);
        expect(await photoLimitError("u1", false)).toBeNull();
        expect(await photoLimitError("u1", true)).toBeNull();
        expect(mockCount).toHaveBeenCalledTimes(1);
    });
});
