import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

// スマホ（1024px 未満）の拡大表示は、枠ごと1本でスクロールする（2026-11-15 owner「文章だけスクロールできて、
// 写真だけ固定なので見づらい」）。写真は上へ流れ、文章は箱の中ではなく頁として流れる。
// 実際の高さ・スクロールの量は Playwright で測った（PR 本文）。ここは、それを決めるクラスと分岐を縛る。

vi.mock("../../../../lib/utils/api", async (importActual) => ({
    ...(await importActual<typeof import("../../../../lib/utils/api")>()),
    userFetch: vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }),
    userPublicFetch: vi.fn().mockResolvedValue({ ok: true, json: async () => ({ likes: 0 }) }),
    publicFetch: vi.fn(),
}));
vi.mock("../../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, loading: false }) }));
vi.mock("../../../music/MusicContext", () => ({ useMusic: () => ({ play: vi.fn() }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import GalleryModal from "../index";
import { phoneImageHeight } from "@/lib/utils/modalLayout";
import type { Photo } from "@/lib/data/photos";

const photo = (id: string, extra: Partial<Photo> = {}): Photo => ({
    id, src: `https://cdn.example.com/uploads/u1/${id}.jpg`,
    title: { ja: "写真", en: "Photo" }, tags: [], likes: 0,
    description: { ja: ["一段落目", "二段落目"] } as Photo["description"],
    ...extra,
});

let onClose: ReturnType<typeof vi.fn<() => void>>;
beforeEach(() => { onClose = vi.fn<() => void>(); });

function setup(p: Photo = photo("p1", { width: 1600, height: 1200 })) {
    return render(
        <GalleryModal photos={[p, photo("p2")]} currentIndex={0}
            onClose={onClose} onNext={vi.fn()} onPrev={vi.fn()} locale="ja" />,
    );
}

/** 写真の上で、下へ 200px 払う（閉じる形） */
function swipeDownOnPhoto() {
    const area = screen.getByTestId("gallery-modal-image-area").firstElementChild as HTMLElement;
    fireEvent.touchStart(area, { touches: [{ clientX: 100, clientY: 100 }] });
    fireEvent.touchMove(area, { touches: [{ clientX: 100, clientY: 300 }] });
    fireEvent.touchEnd(area, { changedTouches: [{ clientX: 100, clientY: 300 }] });
}

describe("スマホの拡大表示は1本でスクロールする", () => {
    it("枠がスクロールし、文章の側は中でスクロールしない", () => {
        setup();
        const frame = screen.getByTestId("gallery-modal-frame");
        expect(frame.className).toContain("max-lg:overflow-y-auto");
        expect(frame.className).toContain("lg:overflow-hidden");
        for (let el = screen.getByText("一段落目").parentElement; el && el !== frame; el = el.parentElement) {
            expect(el.className).not.toContain("overflow-y-auto");
        }
    });

    it("写真の高さは縦横比から", () => {
        setup();
        const area = screen.getByTestId("gallery-modal-image-area");
        expect(area.style.getPropertyValue("--gm-img-h")).toBe("min(75vw, 80dvh)");
        expect(area.className).toContain("h-[var(--gm-img-h)]");
    });

    it("「閉じる」と枚数の帯は上に留まる", () => {
        setup();
        const bar = screen.getByRole("button", { name: "閉じる" }).closest(".sticky");
        expect(bar?.className).toContain("top-0");
        expect(bar?.textContent).toContain("2枚中 1枚目");
    });

    // 2026-12-26（板 Home_modal）: 操作は写真の下の列に置く
    it("写真の上に操作を重ねない", () => {
        setup();
        expect(within(screen.getByTestId("gallery-modal-image-area")).queryAllByRole("button")).toHaveLength(0);
        for (const name of ["閉じる", "前の写真", "次の写真", "いいねする", "保存する", "共有する", "リンクをコピーする", "X で共有する", "LINE で共有する"]) {
            expect(screen.getByRole("button", { name }), name).toBeTruthy();
        }
    });

    it("一番上で写真を下へ払うと閉じる", () => {
        setup();
        swipeDownOnPhoto();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("読んで下へ送ったあと、上へ戻す指（下へ払う形）では閉じない", () => {
        setup();
        const frame = screen.getByTestId("gallery-modal-frame");
        frame.scrollTop = 240;
        swipeDownOnPhoto();
        expect(onClose).not.toHaveBeenCalled();
    });
});

describe("PC の形", () => {
    beforeEach(() => {
        window.matchMedia = ((q: string) => ({ matches: q.includes("min-width"), media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia;
    });
    afterEach(() => { delete (window as { matchMedia?: unknown }).matchMedia; });

    it("右の列の中だけを送り、撮った人と「閉じる」は送る箱の外に置く", () => {
        setup(photo("p1", { userId: "u1", displayName: "みなと" }));
        const box = screen.getByTestId("gallery-modal-scroll");
        expect(box.className).toContain("overflow-y-auto");
        expect(box.contains(screen.getByText("一段落目"))).toBe(true);
        expect(box.contains(screen.getByRole("button", { name: "いいねする" }))).toBe(true);
        for (const el of [screen.getByRole("button", { name: "閉じる" }), screen.getByRole("link", { name: /みなと/ }), screen.getByTestId("gallery-modal-image-area")]) {
            expect(box.contains(el)).toBe(false);
        }
        expect(screen.getAllByRole("link", { name: /みなと/ })).toHaveLength(1);
    });
});

describe("phoneImageHeight", () => {
    it("縦横比どおり・上限 80dvh", () => {
        expect(phoneImageHeight(1600, 1200)).toBe("min(75vw, 80dvh)");
        expect(phoneImageHeight(1200, 1600)).toBe("min(133.333vw, 80dvh)");
        expect(phoneImageHeight(900, 1600)).toBe("min(177.778vw, 80dvh)");
    });
    it("寸法が無い・壊れているときは 60dvh", () => {
        expect(phoneImageHeight()).toBe("60dvh");
        expect(phoneImageHeight(0, 100)).toBe("60dvh");
        expect(phoneImageHeight(100, Number.NaN)).toBe("60dvh");
    });
});
