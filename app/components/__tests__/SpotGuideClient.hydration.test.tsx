import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { act } from "@testing-library/react";
import { ToastProvider } from "../../../lib/hooks/useToast";
import type { Spot } from "@/lib/data/spots";
import { spotSky, type SpotSky } from "@/lib/utils/spotSky";

/**
 * **光の時刻の節は水和でずれない。**
 *
 * ページは静的に建てる＝サーバーの HTML はビルドの日に描かれ、ブラウザは別の日に水和する。
 * 「今日」を最初の描画で読むと（`useState(new Date())` など）、日付の札と時刻がサーバーと食い違い、
 * React が水和をやり直す。ここではサーバーの描画とブラウザの水和のあいだで時計を半年進めて、
 * ずれの知らせ（`onRecoverableError`・`console.error`）が1つも出ないことを見る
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
    timeOfDayGuide: [{ time: "dawn", text: "朝霧の川" }, { time: "dusk", text: "日没後の残照" }],
    status: "published",
    verifiedBy: "運営",
    verifiedAt: "2026-09-23",
    createdAt: "2026-09-23T00:00:00.000Z",
    updatedAt: "2026-09-23T00:00:00.000Z",
} as Spot;

const tree = () => (
    <ToastProvider>
        <SpotGuideClient spot={SPOT} photos={[]} nearby={[]} locationPath={null} />
    </ToastProvider>
);

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
});

describe("光の時刻の水和", () => {
    it("ビルドの日とブラウザの日が違っても、水和のずれが出ない・読み込み後に時刻が出る", async () => {
        window.history.replaceState(null, "", "/spots/ginzan-onsen");
        vi.useFakeTimers({ toFake: ["Date"] });
        // ビルドの日（夏至）
        vi.setSystemTime(new Date("2026-06-21T03:00:00Z"));
        const html = renderToString(tree());
        const container = document.createElement("div");
        container.innerHTML = html;
        document.body.appendChild(container);
        // 仮の行で高さを取ってあり、時刻の数字は HTML に入らない
        const ssrSection = container.querySelector("[data-testid=spot-today-light]")!;
        expect(ssrSection).toBeTruthy();
        expect(ssrSection.querySelector("[data-testid=spot-today-light-date-placeholder]")).toBeTruthy();
        expect(ssrSection.textContent).not.toMatch(/\d{2}:\d{2}/);
        // 台帳の時間帯の文は撮影ガイドの方にあり、水和の前から HTML に入っている
        expect(container.querySelector("[data-testid=spot-guide-times]")!.textContent).toContain("朝霧の川");

        // ブラウザで開いた日（冬至）
        vi.setSystemTime(new Date("2026-12-22T03:00:00Z"));
        const recoverable: unknown[] = [];
        const errors: string[] = [];
        vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => { errors.push(args.map(String).join(" ")); });
        await act(async () => {
            hydrateRoot(container, tree(), { onRecoverableError: (e) => { recoverable.push(e); } });
        });

        expect(recoverable).toEqual([]);
        expect(errors.filter((e) => /hydrat|did not match|server rendered/i.test(e))).toEqual([]);
        // 読み込み後は、その日（冬至）の札と時刻
        const date = container.querySelector("[data-testid=spot-today-light-date]");
        expect(date?.textContent).toBe("12月22日（火）　今日");
        expect(container.querySelectorAll("[data-testid=spot-today-light-row]").length).toBe(6);
        expect(container.querySelector("[data-testid=spot-today-light-date-placeholder]")).toBeNull();
    });
});

/**
 * **新月は月の初めから HTML に入れ、過ぎた日は水和のあとに隠す**（2026-11-29 判断・`lib/utils/spotSky.ts`）。
 * 同じ月の中なら、ビルドの日が違っても HTML は同じ（反映のたびに書き直さない）
 */
describe("新月の水和", () => {
    const skyTree = (sky: SpotSky) => (
        <ToastProvider>
            <SpotGuideClient spot={SPOT} photos={[]} nearby={[]} locationPath={null} sky={sky} />
        </ToastProvider>
    );
    const build = (iso: string) => {
        vi.setSystemTime(new Date(iso));
        return renderToString(skyTree(spotSky(SPOT.coords, "日本", null)!));
    };

    it("🔴 同じ月の別の日にビルドしても HTML はバイト単位で同じ。月が変われば変わる", () => {
        window.history.replaceState(null, "", "/spots/ginzan-onsen");
        vi.useFakeTimers({ toFake: ["Date"] });
        const a = build("2026-10-31T15:05:00Z");   // 東京 11月1日 0時すぎ
        const b = build("2026-11-30T14:55:00Z");   // 東京 11月30日 23時台
        expect(b).toBe(a);
        expect(a).toContain("2026年11月からの新月");
        expect(a).toContain('dateTime="2026-11-09"');
        const c = build("2026-11-30T15:05:00Z");   // 東京 12月1日
        expect(c).not.toBe(a);
        expect(c).toContain("2026年12月からの新月");
    });

    it("過ぎた新月は水和のあとに隠す（水和のずれは出ない）", async () => {
        window.history.replaceState(null, "", "/spots/ginzan-onsen");
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-11-01T03:00:00Z"));
        const sky = spotSky(SPOT.coords, "日本", null)!;
        const container = document.createElement("div");
        container.innerHTML = renderToString(skyTree(sky));
        document.body.appendChild(container);
        const ssr = [...container.querySelectorAll("[data-testid=spot-new-moons] time")].map((t) => t.getAttribute("datetime"));
        expect(ssr[0]).toBe("2026-11-09");

        // 東京の 11月20日に開く
        vi.setSystemTime(new Date("2026-11-20T03:00:00Z"));
        const recoverable: unknown[] = [];
        const errors: string[] = [];
        vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => { errors.push(args.map(String).join(" ")); });
        await act(async () => {
            hydrateRoot(container, skyTree(sky), { onRecoverableError: (e) => { recoverable.push(e); } });
        });
        expect(recoverable).toEqual([]);
        expect(errors.filter((e) => /hydrat|did not match|server rendered/i.test(e))).toEqual([]);
        const shown = [...container.querySelectorAll("[data-testid=spot-new-moons] time")];
        expect(shown.map((t) => t.getAttribute("datetime"))).toEqual(ssr.slice(1));
        // 先頭に年が付く（年の変わる最初の日の決まり）
        expect(shown[0].textContent).toBe("2026年12月9日");
        expect(container.textContent).toContain("2026年11月からの新月");
    });
});
