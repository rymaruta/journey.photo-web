import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";

vi.mock("@/app/i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));

import { CREDITS_IN_HTML, PhotoCredits, photoCreditId } from "../SpotPhotoParts";

const items = (n: number) => Array.from({ length: n }, (_, i) => ({
    key: `s${i}`, name: `場所${i}`, credit: { author: `作者${i}`, license: "CC BY 4.0", licenseUrl: "https://creativecommons.org/licenses/by/4.0", sourceUrl: `https://commons.wikimedia.org/wiki/File:${i}.jpg` },
}));
const rows = (html: string) => html.split('data-testid="photo-credit-item"').length - 1;

afterEach(() => { window.history.replaceState({}, "", "/"); });

describe("頁の下の「写真の出典」", () => {
    it("少ない頁は、HTML に全部の行を書く", () => {
        expect(rows(renderToString(<PhotoCredits items={items(CREDITS_IN_HTML)} />))).toBe(CREDITS_IN_HTML);
    });

    it("多い頁は、HTML には初めの行だけを書き、開くと全部の行が出る（作者とライセンスの表示は条件）", async () => {
        const many = items(CREDITS_IN_HTML + 40);
        const html = renderToString(<PhotoCredits items={many} />);
        expect(rows(html)).toBe(CREDITS_IN_HTML);
        expect(html.replaceAll("<!-- -->", "")).toContain(`${many.length}枚`);
        render(<PhotoCredits items={many} />);
        await waitFor(() => expect(screen.getAllByTestId("photo-credit-item")).toHaveLength(many.length));
        expect(screen.getByText(`写真: 作者${many.length - 1}`)).toBeInTheDocument();
    });

    it("後から足した行を指して開いたら、その行へ移る", async () => {
        const seen: string[] = [];
        const orig = Element.prototype.scrollIntoView;
        Element.prototype.scrollIntoView = function (this: Element) { seen.push(this.id); };
        try {
            window.history.replaceState({}, "", `/#${photoCreditId(`s${CREDITS_IN_HTML + 5}`)}`);
            render(<PhotoCredits items={items(CREDITS_IN_HTML + 10)} />);
            await waitFor(() => expect(seen).toEqual([photoCreditId(`s${CREDITS_IN_HTML + 5}`)]));
        } finally { Element.prototype.scrollIntoView = orig; }
    });
});
