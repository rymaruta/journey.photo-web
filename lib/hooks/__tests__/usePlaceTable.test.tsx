import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import type { Photo } from "../../data/photos";

/** ブラウザは海外の地名の表を持たず、控えに無い撮影地が来たときだけ後から読む（2026-12-30） */
const loaded = vi.hoisted(() => vi.fn());
vi.mock("../../utils/placeName", async (orig) => {
    loaded();
    return orig<Record<string, unknown>>();
});

beforeEach(() => { vi.resetModules(); loaded.mockReset(); });

const show = async (location: string) => {
    const { default: HomePhotoGrid } = await import("../../../app/components/home/HomePhotoGrid");
    render(<HomePhotoGrid gridId="t" moreLabel="もっと見る" locale="ja" photos={[{ id: "p1", src: "https://x.invalid/a.jpg", title: { ja: "夜の広場" }, location } as Photo]} />);
};

describe("usePlaceTable", () => {
    it("ビルドのときの写真にある撮影地なら、表を読みに行かない", async () => {
        await show("オペラ・ガルニエ（パリ）");
        expect(screen.getAllByLabelText("夜の広場（オペラ・ガルニエ、パリ）").length).toBeGreaterThan(0);
        await new Promise((r) => setTimeout(r, 20));
        expect(loaded).not.toHaveBeenCalled();
    });

    it("控えに無い撮影地が来たら、表を読んで市の名前まで出す", async () => {
        await show("スペイン広場, ローマ, イタリア");
        await waitFor(() => expect(screen.getAllByLabelText("夜の広場（スペイン広場、ローマ）").length).toBeGreaterThan(0));
        expect(loaded).toHaveBeenCalledTimes(1);
    });
});
