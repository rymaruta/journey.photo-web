import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { ToastProvider } from "../../../lib/hooks/useToast";
import type { SpotPin } from "../../../lib/data/spotLink";

vi.mock("../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, loading: false }) }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));

import MapSpotList from "../MapSpotList";
import MapSpotSheet from "../MapSpotSheet";
import MapPhotoList from "../MapPhotoList";

/** 地図の一覧の行と、押した観光スポットの札の形（板 Map_main_sp_list、Map_main_sp_spot_sheet） */
const PIN: SpotPin = { slug: "takaya-jinja", name: "高屋神社", region: "香川県 観音寺市", lat: 34.1, lng: 133.6 };
const list = (spots: SpotPin[]) => render(<MapSpotList spots={spots} pageKey={spots} locale="ja" />);

describe("地図の一覧（観光スポットの行）", () => {
    it("写真は地図のピンと同じ丸 40 に真鍮の縁、行は 56、区切りは下の線、名前は明朝 17", () => {
        list([PIN, { ...PIN, slug: "b", name: "元乃隅神社", thumb: true }]);
        const rows = screen.getAllByTestId("map-spot-row");
        for (const r of rows) {
            expect(r.className).toContain("min-h-[56px]");
            expect(r.parentElement!.className).toContain("border-b");
            const cell = r.querySelector("span")!;
            expect(cell.className).toContain("w-[40px] h-[40px]");
            expect(cell.className).toContain("rounded-full border-2 border-accent");
        }
        const name = within(rows[0]).getByText("高屋神社");
        expect(name.closest(".font-serif")).toBeTruthy();
        expect((name.closest("[style*=font-size]") as HTMLElement).style.fontSize).toBe("17px");
        // 写真の無い行は同じ枠にカメラの印
        expect(rows[0].querySelector("img")).toBeNull();
        expect(rows[0].querySelector("span")!.querySelector("svg")).toBeTruthy();
    });

    it("thumb があれば同梱の小さい版を出し、読めなかったらカメラの印へ戻す", () => {
        const { container } = list([{ ...PIN, thumb: true }]);
        const img = container.querySelector("img")!;
        expect(img.getAttribute("src")).toBe("/images/spots/thumb/takaya-jinja.jpg");
        expect(img.getAttribute("loading")).toBe("lazy");
        expect(img.getAttribute("alt")).toBe("");
        fireEvent.error(img);
        expect(container.querySelector("img")).toBeNull();
        expect(screen.getByTestId("map-spot-row").querySelector("span")!.querySelector("svg")).toBeTruthy();
    });
});

describe("地図の一覧（写真の行）", () => {
    it("写真 56 の角 10、行は 72", () => {
        render(<MapPhotoList locale="ja" photos={[{ id: "a", src: "https://x/uploads/a.jpg", location: "パリ", coords: { lat: 1, lng: 2 } } as never]} />);
        const row = screen.getByTestId("map-photo-row");
        expect(row.className).toContain("min-h-[72px]");
        expect(row.querySelector("span")!.className).toContain("w-[56px] h-[56px] rounded-lg");
        expect(row.parentElement!.className).toContain("border-b");
    });
});

describe("地図の観光スポットの札", () => {
    const sheet = (spot: SpotPin) => render(<ToastProvider><MapSpotSheet spot={spot} locale="ja" onClose={() => {}} /></ToastProvider>);

    it("名前は明朝 22、眉は白（真鍮は印だけ）", () => {
        sheet(PIN);
        const name = screen.getByText("高屋神社").closest("p") as HTMLElement;
        expect(name.style.fontSize).toBe("22px");
        const eyebrow = screen.getByText("観光スポット");
        expect(eyebrow.className).toContain("eyebrow");
        expect(eyebrow.className).not.toContain("text-accent");
    });

    it("閉じるは 44。主は「行きたい」（白の塗り・44）で、横に「経路」、その下に頁へのリンク", () => {
        sheet(PIN);
        expect(screen.getByRole("button", { name: "この観光スポットを閉じる" }).className).toContain("w-[44px] h-[44px]");
        const want = screen.getByRole("button", { name: "行きたい場所に入れる" });
        expect(want.className).toContain("bg-primary");
        expect(want.style.minHeight).toBe("44px");
        const route = screen.getByRole("link", { name: "経路を調べる（Google マップ）" });
        expect(route.getAttribute("href")).toContain("34.1");
        expect(route.getAttribute("rel")).toContain("noopener");
        const open = screen.getByTestId("map-spot-guide-link");
        expect(open.getAttribute("href")).toBe("/spots/takaya-jinja");
        expect(open.className).toContain("min-h-[44px]");
        expect(open.className).not.toContain("bg-primary");
        // 写真と名前も頁へ
        expect(screen.getByText("高屋神社").closest("a")?.getAttribute("href")).toBe("/spots/takaya-jinja");
    });

    // 2026-12-21: 写真のシートと同じく、札はダイアログとして名乗り、開いたら閉じるへ、閉じたら元へフォーカスを戻す
    it("ダイアログとして名乗り、開いたら閉じるへフォーカスが移り、閉じたら元へ戻る", () => {
        const pin = document.createElement("button");
        document.body.appendChild(pin);
        pin.focus();
        const r = sheet(PIN);
        const dialog = screen.getByRole("dialog", { name: "この観光スポット" });
        expect(dialog.getAttribute("data-testid")).toBe("map-spot-sheet");
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "この観光スポットを閉じる" }));
        r.unmount();
        expect(document.activeElement).toBe(pin);
        pin.remove();
    });
});

