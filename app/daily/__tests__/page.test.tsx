import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

// 日常の写真1枚の頁（`/daily?id=`）。静的には作らず、検索にも出さない

const fetchPhotoById = vi.hoisted(() => vi.fn());
const params = vi.hoisted(() => ({ current: "id=d1" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(params.current) }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../lib/utils/photoById", () => ({ fetchPhotoById }));
vi.mock("../../photo/[id]/PhotoPageClient", () => ({
    default: (p: { photoId: string; single?: boolean }) => <div data-testid="photo" data-single={String(p.single)}>{p.photoId}</div>,
}));

import DailyPage from "../page";
import { metadata } from "../layout";

beforeEach(() => { params.current = "id=d1"; fetchPhotoById.mockReset(); });

describe("/daily", () => {
    it("検索に出さず、トップの canonical も継がない", () => {
        expect(metadata.robots).toEqual({ index: false, follow: true });
        expect(metadata.alternates?.canonical).toBeNull();
    });
    it("id の写真を読んで、1枚だけの写真の頁を出す", async () => {
        fetchPhotoById.mockResolvedValue({ id: "d1", src: "s", kind: "daily" });
        render(<DailyPage />);
        expect((await screen.findByTestId("photo")).dataset.single).toBe("true");
        expect(fetchPhotoById).toHaveBeenCalledWith("d1", expect.anything());
    });
    it("見せられない、無いは「見つかりません」。通信の失敗とは分け、もう一度読める", async () => {
        fetchPhotoById.mockResolvedValueOnce(null);
        const { unmount } = render(<DailyPage />);
        expect(await screen.findByRole("heading", { level: 1, name: "写真が見つかりません" })).toBeInTheDocument();
        unmount();
        fetchPhotoById.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ id: "d1", src: "s", kind: "daily" });
        render(<DailyPage />);
        await screen.findByRole("heading", { level: 1, name: "写真を読み込めませんでした" });
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(await screen.findByTestId("photo")).toBeInTheDocument();
    });
});
