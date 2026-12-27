import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { SpotLink } from "@/lib/data/spotLink";

/**
 * 写真の頁の「撮影地」の節（板 Photo_detail の4）。**持っているものだけ出す**・何も無ければ段ごと出さない。
 * 「行きたい」の中身（3つの状態）は `SaveSpotButton` のテストが見るので、ここでは置き換える。
 */
vi.mock("../../../components/SaveSpotButton", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    default: ({ slug, kind, variant }: { slug: string; kind?: string; variant?: string }) => (
        <button type="button" data-testid="wish" data-kind={kind} data-variant={variant}>{slug}</button>
    ),
}));

const Section = (await import("../PhotoTripSection")).default;
type Props = React.ComponentProps<typeof Section>;
const NONE: Props = { spot: null, place: { name: "", region: "" }, placeHref: null, mapHref: null, directionsTo: null, zone: null, inspiredPhotoId: null, locale: "ja" };
const PhotoTripSection = (p: Partial<Props>) => <Section {...NONE} {...p} />;

const GINZAN = { lat: 38.58, lng: 140.53 };
const SPOT: SpotLink = { slug: "ginzan-onsen", name: "銀山温泉", region: "山形県 尾花沢市", coords: GINZAN, cover: null, stage: "published" };

afterEach(() => { vi.useRealTimers(); });

describe("PhotoTripSection", () => {
    it("場所の行、行きたい、地図、経路、投稿のどれも無ければ段ごと出さない", () => {
        const { container } = render(<PhotoTripSection spot={null} directionsTo={null} zone={null} inspiredPhotoId={null} locale="ja" />);
        expect(container.innerHTML).toBe("");
    });

    it("スポットを指す写真: 行きたい（スポットの鍵）と経路（Google マップ・新しいタブ・印は真鍮・字は白）", () => {
        render(<PhotoTripSection spot={SPOT} directionsTo={GINZAN} zone={null} inspiredPhotoId={null} locale="ja" />);
        expect(screen.getByText("撮影地")).toBeTruthy();
        const wish = screen.getByTestId("wish");
        expect(wish.textContent).toBe("ginzan-onsen");
        expect(wish.dataset.kind, "観光スポットのページと同じ鍵（SPOT-…）で入れる").toBe("spot");
        expect(wish.dataset.variant, "札の中の升の形").toBe("trip");
        const route = screen.getByTestId("photo-trip-directions");
        expect(route.getAttribute("href")).toBe("https://www.google.com/maps/dir/?api=1&destination=38.58,140.53");
        expect(route.getAttribute("target")).toBe("_blank");
        expect(route.getAttribute("rel")).toContain("noopener");
        expect(route.style.minHeight).toBe("48px");
        expect(route.querySelector("svg")!.getAttribute("class"), "印は真鍮").toContain("text-accent");
        expect(route.querySelector("span")!.className, "字は白").toContain("text-white");
        expect(route.getAttribute("aria-label")).toBe("銀山温泉への経路を調べる（Google マップを開く）");
    });

    it("スポットの無い写真には「行きたい」を出さない（経路だけ・1列）", () => {
        render(<PhotoTripSection spot={null} directionsTo={GINZAN} zone={null} inspiredPhotoId={null} locale="ja" />);
        expect(screen.queryByTestId("wish")).toBeNull();
        expect(screen.getByTestId("photo-trip-directions").parentElement?.className).toContain("grid-cols-1");
    });

    it("時計が分かれば、次のゴールデンアワーを出す（水和の後に計算する）", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-10-10T12:00:00+09:00"));
        render(<PhotoTripSection spot={SPOT} directionsTo={GINZAN} zone="Asia/Tokyo" inspiredPhotoId={null} locale="ja" />);
        const line = await screen.findByTestId("photo-trip-golden");
        expect(line.textContent).toContain("次のゴールデンアワー今日");
        expect(line.textContent).not.toMatch(/[·・]/);
        expect(line.textContent).toContain("16:32〜17:24");
    });

    it("時計が分からなければ、ゴールデンアワーの行を出さない（推測で時計を決めない）", () => {
        render(<PhotoTripSection spot={SPOT} directionsTo={GINZAN} zone={null} inspiredPhotoId={null} locale="ja" />);
        expect(screen.queryByTestId("photo-trip-golden")).toBeNull();
    });

    it("「この写真を見て撮った1枚を投稿する」は投稿画面へ元の写真を渡す", () => {
        render(<PhotoTripSection spot={null} directionsTo={null} zone={null} inspiredPhotoId="p 1" locale="ja" />);
        const link = screen.getByTestId("photo-trip-inspired");
        expect(link.textContent).toContain("この写真を見て撮った1枚を投稿する");
        expect(link.getAttribute("href")).toBe("/user/upload?inspiredBy=p%201");
    });

    it("観光スポットが引ければその頁へ、引けなければ撮影地の写真の一覧へ。升は「地図で見る」「経路を調べる」", () => {
        const { rerender } = render(<PhotoTripSection spot={SPOT} place={{ name: "尾花沢", region: "" }} placeHref="/location/x" mapHref="/map#1" directionsTo={GINZAN} />);
        const row = screen.getByTestId("photo-spot-guide");
        expect(row.getAttribute("href")).toBe("/spots/ginzan-onsen");
        expect(row.textContent).toBe("観光スポット銀山温泉山形県 尾花沢市");
        expect(screen.queryByTestId("photo-place-link")).toBeNull();
        expect(screen.getByTestId("photo-trip-map").textContent).toBe("地図で見る");
        expect(screen.getByTestId("photo-trip-directions").textContent).toBe("経路を調べる");
        rerender(<PhotoTripSection place={{ name: "尾花沢", region: "山形県" }} placeHref="/location/x" />);
        expect(screen.getByTestId("photo-place-link").getAttribute("href")).toBe("/location/x");
        expect(screen.queryByTestId("photo-spot-guide")).toBeNull();
    });
});
