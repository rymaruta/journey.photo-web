import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ToastProvider } from "../../../lib/hooks/useToast";
import type { Spot } from "@/lib/data/spots";
import { lightCalendar } from "@/lib/utils/lightCalendar";

/**
 * **撮影の光の月別の表**（サーバーが計算した文字だけを受け取る）。
 * 表の見出し・12か月・注記（天気や影は含まない）を出し、渡されなければ節ごと出さない
 */
vi.mock("../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: true, loading: false }) }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("../../../lib/utils/api", () => ({ userFetch: vi.fn(async () => ({ ok: true, json: async () => ({ slugs: [] }) })) }));
vi.mock("../GalleryGrid", () => ({ default: () => <div data-testid="grid" /> }));

import SpotGuideClient from "../SpotGuideClient";

const SPOT: Spot = {
    spotId: "sp_92dc681b0f47",
    slug: "ginzan-onsen",
    name: "銀山温泉",
    summary: "あ".repeat(40),
    region: { country: "日本", prefecture: "山形県", city: "尾花沢市" },
    coords: { lat: 38.58, lng: 140.53 },
    highlights: ["木造多層の旅館"],
    officialWebsiteUrl: "https://example.example/",
    status: "published",
    verifiedBy: "運営",
    verifiedAt: "2026-09-23",
    createdAt: "2026-09-23T00:00:00.000Z",
    updatedAt: "2026-09-23T00:00:00.000Z",
};

const view = (light: ReturnType<typeof lightCalendar>) => render(
    <ToastProvider>
        <SpotGuideClient spot={SPOT} photos={[]} nearby={[]} locationPath={null} light={light} />
    </ToastProvider>,
);

beforeEach(() => {
    window.history.replaceState(null, "", "/spots/ginzan-onsen");
});

describe("光の時刻: 月別の表（「日の出と日の入りの時刻」の節の中）", () => {
    it("12か月の行・日本時間・天気や影は含まないと書く", () => {
        view(lightCalendar(SPOT.coords, undefined));
        const section = screen.getByTestId("spot-light");
        // 「撮影の光」という別の節は無い（その日の時刻と同じ節にまとめた）
        expect(screen.getByRole("heading", { name: "日の出と日の入りの時刻" })).toBeTruthy();
        expect(screen.queryByRole("heading", { name: "撮影の光" })).toBeNull();
        expect(screen.getAllByRole("heading", { name: "日の出と日の入りの時刻" })).toHaveLength(1);
        expect(section.querySelector("[data-testid='spot-today-light']")).toBeTruthy();
        const rows = section.querySelectorAll("tbody tr");
        expect(rows).toHaveLength(12);
        expect(rows[9].textContent).toContain("10月");
        expect(rows[9].textContent).toMatch(/\d{2}:\d{2}–\d{2}:\d{2}/);
        expect(section.textContent).toContain("各月15日の計算値（日本時間）");
        expect(screen.queryByTestId("spot-light-legend")).toBeNull();
        expect(section.textContent).toContain("天気や、山と建物の影は含みません");
    });

    it("北極圏は理由の言葉と凡例（「—」だけにしない）", () => {
        view(lightCalendar({ lat: 66.5436, lng: 25.8473 }, "フィンランド"));
        const rows = screen.getByTestId("spot-light").querySelectorAll("tbody tr");
        // 2026-10-11: 日の出と日の入りの時刻の下に方角（冬の北極圏は南寄り）
        expect(rows[0].textContent).toBe("1月10:18南南東 150°14:34南南西 210°終日");
        expect(rows[5].textContent).toContain("白夜");
        expect(rows[6].textContent).toContain("翌00:05");
        expect(screen.getByTestId("spot-light-legend").textContent).toContain("終日＝太陽が一日中低く");
    });

    it("表が無い場所は表を出さない（その日の時刻は同じ節に残る）", () => {
        view(null);
        expect(screen.queryByTestId("spot-light-year")).toBeNull();
        expect(screen.getByTestId("spot-light").querySelector("[data-testid='spot-today-light']")).toBeTruthy();
    });

    it("海外は現地の都市名で時刻帯を書く", () => {
        view(lightCalendar({ lat: 48.8584, lng: 2.2945 }, "フランス"));
        expect(screen.getByTestId("spot-light").textContent).toContain("Parisの現地時刻");
    });
});

/**
 * **光の時刻**（その日の段・`lib/utils/spotLight.ts`）。アプリの撮影スポットの画面と同じ段・同じ文。
 * 台帳の時間帯の文は、朝から夜の順で撮影ガイドの「時間帯」に全部まとまる（この節は時刻だけ・2026-12-26）
 */
describe("光の時刻", () => {
    const GUIDED: Spot = {
        ...SPOT,
        timeOfDayGuide: [
            { time: "dawn", text: "朝霧の川" },
            { time: "night", text: "ガス灯の夜景" },
            { time: "dusk", text: "日没後の残照" },
        ],
    } as Spot;
    const viewSpot = (spot: Spot) => render(
        <ToastProvider>
            <SpotGuideClient spot={spot} photos={[]} nearby={[]} locationPath={null} />
        </ToastProvider>,
    );

    it("朝と夕の札（日の出と方角を大きく、その下にブルーアワーとゴールデンアワーを来る順に）と注記", () => {
        viewSpot(GUIDED);
        const section = screen.getByTestId("spot-today-light");
        expect(screen.getByRole("heading", { name: "日の出と日の入りの時刻" })).toBeTruthy();
        const blocks = section.querySelectorAll("[data-testid=spot-today-light-block]");
        expect(blocks).toHaveLength(2);
        const labels = (b: Element) => [...b.querySelectorAll("[data-testid=spot-today-light-row] dt")].map((d) => d.firstChild!.textContent);
        expect(labels(blocks[0])).toEqual(["日の出", "ブルーアワー", "ゴールデンアワー"]);
        expect(labels(blocks[1])).toEqual(["日の入り", "ゴールデンアワー", "ブルーアワー"]);
        expect(blocks[0].textContent).toMatch(/東\S* \d+°/);
        expect(screen.getByTestId("spot-today-light-date").textContent).toContain("　今日");
        const note = screen.getByTestId("spot-light").textContent;
        expect(note).toContain("時刻は日本時間で");
        expect(note).toContain("ゴールデンアワーは太陽の高さが 6° から −4°");
        // 台帳の文は撮影ガイドの「時間帯」に、1日の順で1回ずつ
        expect(section.textContent).not.toContain("朝霧の川");
        const times = screen.getByTestId("spot-guide-times").textContent!;
        const at = ["朝霧の川", "日没後の残照", "ガス灯の夜景"].map((t) => times.indexOf(t));
        expect(at.every((i) => i >= 0)).toBe(true);
        expect([...at].sort((a, b) => a - b)).toEqual(at);
        for (const t of ["朝霧の川", "日没後の残照", "ガス灯の夜景"]) expect(screen.getAllByText(t)).toHaveLength(1);
    });

    it("前後の日へ送れる・今日に戻せる", () => {
        viewSpot(GUIDED);
        const date = () => screen.getByTestId("spot-today-light-date").textContent;
        expect(screen.queryByRole("button", { name: "今日に戻す" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "次の日" }));
        expect(date()).toContain("　明日");
        fireEvent.click(screen.getByRole("button", { name: "前の日" }));
        fireEvent.click(screen.getByRole("button", { name: "前の日" }));
        expect(date()).toContain("　昨日");
        fireEvent.click(screen.getByRole("button", { name: "今日に戻す" }));
        expect(date()).toContain("　今日");
    });

    it("時刻帯が引けない国は節を出さず、台帳の文は全部撮影ガイドに残す", () => {
        viewSpot({ ...GUIDED, region: { country: "アメリカ" }, coords: { lat: 40.7, lng: -74.0 } } as Spot);
        expect(screen.queryByTestId("spot-today-light")).toBeNull();
        // 表も無ければ「光の時刻」の節ごと出さない
        expect(screen.queryByTestId("spot-light")).toBeNull();
        const guide = screen.getByRole("heading", { name: "撮影ガイド" }).closest("section")!.textContent;
        expect(guide).toContain("朝霧の川");
        expect(guide).toContain("日没後の残照");
    });
});
