import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { Photo } from "@/lib/data/photos";
import { resetReturnStateForTest } from "@/lib/utils/returnState";

vi.mock("../../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, loading: false, userId: null }) }));

import HomePhotoGrid, { HOME_GRID_FIRST } from "../HomePhotoGrid";

/**
 * 続きを開いて 13 枚目以降の写真の頁へ行き、「戻る」で帰ると、また 12 枚に畳まれて見ていた写真が消えていた
 * （2026-12-27 に実ブラウザで再現）。戻ったときだけ開いた形へ戻す。
 */
const photos = Array.from({ length: HOME_GRID_FIRST + 3 }, (_, i) => ({ id: `p${i}`, src: `https://cdn/p${i}.jpg`, title: `題${i}` }) as Photo);
const grid = (gridId = "new") => render(<HomePhotoGrid gridId={gridId} photos={photos} locale="ja" moreLabel="もっと見る" />);
const shown = (c: HTMLElement) => c.querySelectorAll("[data-testid=home-photo-grid] > li:not([hidden])").length;
const goBack = () => act(() => { window.dispatchEvent(new PopStateEvent("popstate")); });

describe("ホームの写真の格子: 戻ったとき", () => {
    beforeEach(() => resetReturnStateForTest());

    it("開いた格子は、「戻る」で帰ると開いたまま。開いていない格子は畳んだまま", () => {
        const first = grid();
        expect(shown(first.container)).toBe(HOME_GRID_FIRST);
        fireEvent.click(screen.getByTestId("home-photo-grid-more"));
        expect(shown(first.container)).toBe(photos.length);
        first.unmount();

        goBack();
        const both = render(<>
            <HomePhotoGrid gridId="new" photos={photos} locale="ja" moreLabel="もっと見る" />
            <HomePhotoGrid gridId="other" photos={photos} locale="ja" moreLabel="もっと見る" />
        </>);
        expect(shown(both.container)).toBe(photos.length + HOME_GRID_FIRST);
    });

    it("リンクで新しく開いたときは、畳んだ形から始める", () => {
        const first = grid();
        fireEvent.click(screen.getByTestId("home-photo-grid-more"));
        first.unmount();
        expect(shown(grid().container)).toBe(HOME_GRID_FIRST);
    });
});
