import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SpotLinkCard from "../SpotLinkCard";
import type { SpotLink } from "@/lib/data/spotLink";

/**
 * 撮影地の頁の観光スポットの札（2026-12-21）。出典は写真の上の 8px ではなく、地図の札と同じ 12px で名前の行の下に。
 * 写真が読めなかったら「写真なし」にし、写真が出ていない間は出典も出さない（出典は写真と一緒にだけ）
 */
const SPOT: SpotLink = {
    slug: "takaya-jinja", name: "高屋神社", region: "香川県 観音寺市",
    cover: { src: "/images/spots/thumb/t.jpg", alt: "高屋神社の鳥居", credit: "写真: Someone / CC BY-SA 4.0" },
    stage: "published",
};

describe("SpotLinkCard の出典と写真", () => {
    it("出典は 12px で、写真の枠の外（名前の行の下）に出る", () => {
        const { container } = render(<SpotLinkCard spot={SPOT} locale="ja" />);
        const credit = screen.getByTestId("spot-link-credit");
        expect(credit.textContent).toBe("写真: Someone / CC BY-SA 4.0");
        expect(credit.style.fontSize).toBe("12px");
        const img = container.querySelector("img")!;
        expect(img.parentElement!.contains(credit), "出典が写真の上に重なっている").toBe(false);
        // 名前より後ろに並ぶ
        const name = screen.getByText("高屋神社");
        expect(name.compareDocumentPosition(credit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("写真が読めなかったら「写真なし」にし、出典も外す", () => {
        const { container } = render(<SpotLinkCard spot={SPOT} locale="ja" />);
        fireEvent.error(container.querySelector("img")!);
        expect(container.querySelector("img")).toBeNull();
        expect(screen.getByText("写真なし")).toBeTruthy();
        expect(screen.queryByTestId("spot-link-credit")).toBeNull();
    });

    it("写真の無い観光スポットは「写真なし」で、出典を出さない", () => {
        render(<SpotLinkCard spot={{ ...SPOT, cover: null }} locale="ja" />);
        expect(screen.getByText("写真なし")).toBeTruthy();
        expect(screen.queryByTestId("spot-link-credit")).toBeNull();
    });
});
