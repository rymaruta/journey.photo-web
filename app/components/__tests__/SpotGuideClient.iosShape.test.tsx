import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import type { Spot } from "@/lib/data/spots";
import type { Photo } from "@/lib/data/photos";
import { ToastProvider } from "../../../lib/hooks/useToast";

/**
 * 観光スポットの頁を iOS の頁の形にそろえた所（2026-12-31）: 1日の光の帯、朝と夕の表、スマホの並び、
 * 見どころの番号、今の季節、構図一覧への道
 */
const lang = vi.hoisted(() => ({ locale: "ja" }));
vi.mock("../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: true, loading: false }) }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: lang.locale, labels: {} }) }));
vi.mock("../../../lib/utils/api", () => ({ userFetch: vi.fn(async () => ({ ok: true, json: async () => ({ slugs: [] }) })) }));
vi.mock("../GalleryGrid", () => ({ default: () => <div data-testid="grid" /> }));

import SpotGuideClient from "../SpotGuideClient";
import SpotDayBand, { bandStatus, dayBand, durationText, shortClock } from "../SpotDayBand";
import { lightAligned } from "../SpotGuideLight";
import { FactList, SeasonList, seasonIndex } from "../SpotParts";
import { lightBlocksFor } from "../../../lib/utils/spotLight";

const TOKYO = { lat: 35.68, lng: 139.77 };
const JST = "Asia/Tokyo";
const SPOT = {
    spotId: "sp_x", slug: "x", name: "例の寺", summary: "例。", description: "例の説明。",
    region: { country: "日本", prefecture: "京都府", city: "京都市" }, coords: TOKYO,
    highlights: ["石畳の坂", "塔の見える角"], compositionTips: ["坂の下から見上げる"],
    seasonalGuide: [{ season: "spring", text: "桜。" }, { season: "summer", text: "緑。" }, { season: "autumn", text: "紅葉。" }, { season: "winter", text: "雪。" }],
    timeOfDayGuide: [{ time: "goldenHour", text: "塔が染まる。" }],
    status: "published", verifiedBy: "運営", verifiedAt: "2026-09-23",
} as unknown as Spot;
const COVER = { src: "/images/spots/x.jpg", alt: "例の寺", aspectRatio: 1.5, credit: "S", license: "cc-by-sa", sourceUrl: "https://commons.wikimedia.org/wiki/File:X.jpg", licenseLabel: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0", checkedAt: "2026-09-26", verifiedPlace: true };
const page = (spot: Spot, photos: Photo[] = []) => <ToastProvider><SpotGuideClient spot={spot} photos={photos} nearby={[]} locationPath={null} /></ToastProvider>;
const at = (iso: string) => { vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] }); vi.setSystemTime(new Date(iso)); };

afterEach(() => { vi.useRealTimers(); lang.locale = "ja"; });

describe("1日の光の帯", () => {
    const band = dayBand("2026-12-22", TOKYO, JST)!;

    it("夜からはじまり夜で終わる7つの区切り。目盛りは 5時から19時で、すき間が無い", () => {
        expect(band.segments.map((s) => s.kind)).toEqual(["night", "blue", "golden", "day", "golden", "blue", "night"]);
        expect([band.axisStart, band.axisEnd]).toEqual([300, 1140]);
        expect(band.segments[0].start).toBe(300);
        expect(band.segments[6].end).toBe(1140);
        band.segments.slice(1).forEach((s, i) => expect(s.start).toBe(band.segments[i].end));
    });

    it("ブルーアワーの端が目盛りの外なら、目盛りを広げる（夏至）", () => {
        const summer = dayBand("2026-06-21", TOKYO, JST)!;
        expect([summer.axisStart, summer.axisEnd]).toEqual([180, 1200]);
    });

    it("白夜と極夜の日は帯を作らない", () => {
        const tromso = { lat: 69.65, lng: 18.96 };
        expect(dayBand("2026-06-21", tromso, "Europe/Oslo")).toBeNull();
        expect(dayBand("2026-12-22", tromso, "Europe/Oslo")).toBeNull();
    });

    it("帯の無い日も、骨組みと同じ高さで1行だけ言う（下が跳ねない）", () => {
        for (const day of ["2026-06-21", "2026-12-22"]) {
            at(`${day}T09:00:00Z`);
            const { unmount } = render(<SpotDayBand coords={{ lat: 65, lng: 25.5 }} timeZone="Europe/Helsinki" isJa />);
            const box = screen.getByTestId("spot-day-band-none");
            expect(box.className).toContain("min-h-[68px]");
            expect(box.textContent).toContain("そろいません");
            unmount();
            vi.useRealTimers();
        }
    });

    it("夕方のブルーアワーが0時をまたぐ夏の日も帯を作り、0時を過ぎた直後は前の日の帯のまま", () => {
        const place = { lat: 59.91, lng: 10.75 }, zone = "Europe/Oslo", day = "2026-06-21";
        const b = dayBand(day, place, zone);
        expect(b, "0時をまたぐ日の帯が無い").not.toBeNull();
        const [, , , blue] = b!.phases;
        expect(b!.segments.every((s, i) => i === 0 || s.start === b!.segments[i - 1].end)).toBe(true);
        expect(b!.axisEnd).toBeGreaterThan(1440);
        expect(bandStatus(b!, 1439, true)).toMatch(/^いまは夕方のブルーアワー。0:\d\d まで$/);
        // 現地の 0:00（UTC 22:00）を30秒過ぎた所
        at(`${day}T22:00:30Z`);
        render(<SpotDayBand coords={place} timeZone={zone} isJa />);
        expect(blue.end).toBeGreaterThan(1441);
        expect(screen.getByTestId("spot-day-band").textContent).toMatch(/^いまは夕方のブルーアワー。0:\d\d まで$/);
        expect(screen.getByTestId("spot-day-band-now")).toBeTruthy();
    });

    it("1行の言葉: 前は「まで あと」、中は「いまは」、最後のあとは明日の朝", () => {
        const [, , eve, eveBlue] = band.phases;
        expect(bandStatus(band, eve.start - 34, true)).toBe("夕方のゴールデンアワーまで あと34分");
        expect(bandStatus(band, eve.start - 130, false)).toBe("Evening golden hour in 2 h 10 min");
        expect(bandStatus(band, eve.start, true)).toMatch(/^いまは夕方のゴールデンアワー。16:\d\d まで$/);
        expect(bandStatus(band, eveBlue.end, true)).toMatch(/^明日の朝のブルーアワーは 6:\d\d から$/);
        expect(durationText(180, true)).toBe("3時間");
        expect(durationText(0, true)).toBe("0分");
        expect(shortClock("05:21–06:02")).toBe("5:21–6:02");
        expect(shortClock("翌00:10、10:05")).toBe("翌0:10、10:05");
    });

    it("帯は読み上げず、1行だけ読む。分が変わると進む", () => {
        at("2026-12-22T03:00:30Z");   // 東京 12:00
        render(<SpotDayBand coords={TOKYO} timeZone={JST} isJa />);
        const box = screen.getByTestId("spot-day-band");
        const line = () => box.querySelector("p")!.textContent!;
        const first = line();
        expect(first).toMatch(/^夕方のゴールデンアワーまで あと\d時間\d+分$/);
        expect(screen.getByTestId("spot-day-band-now").closest("[aria-hidden=true]")).not.toBeNull();
        act(() => { vi.advanceTimersByTime(31_000); });
        expect(line()).not.toBe(first);
    });

    it("サーバーの HTML には帯も時刻も入れず、同じ高さの場所だけ取る。水和のあとに出る", async () => {
        const html = renderToString(page(SPOT));
        expect(html).toContain("spot-day-band-placeholder");
        expect(html).not.toContain("まで あと");
        render(page(SPOT));
        expect(await screen.findByTestId("spot-day-band")).toBeTruthy();
        expect(screen.queryByTestId("spot-day-band-placeholder")).toBeNull();
    });
});

describe("朝と夕の時刻の表", () => {
    it("3つずつそろう日は表、白夜の言い分けが入る日は1行ずつ", () => {
        expect(lightAligned(lightBlocksFor("2026-12-22", TOKYO, JST, true))).toBe(true);
        expect(lightAligned(lightBlocksFor("2026-12-22", TOKYO, JST, false))).toBe(true);
        expect(lightAligned(lightBlocksFor("2026-06-21", { lat: 69.65, lng: 18.96 }, "Europe/Oslo", true))).toBe(false);
    });

    it("時の頭の 0 を落とす。夕の列の名前は見える所からだけ外し、読み上げには残す", async () => {
        render(page(SPOT));
        await screen.findByTestId("spot-today-light-date");
        const [morning, evening] = screen.getAllByTestId("spot-today-light-block");
        expect(morning.textContent).toMatch(/日の出.*\d:\d\d/);
        expect(morning.textContent).not.toMatch(/(^|[^\d])0\d:\d\d/);
        const names = [...evening.querySelectorAll("dt")];
        expect(names).toHaveLength(3);
        for (const dt of names) expect(dt.className).toContain("max-lg:sr-only");
        // 列（朝 2、夕 3）と行がそろう
        const cells = (b: Element) => [...b.querySelectorAll("dd")].map((d) => (d as HTMLElement).style.gridRow).sort();
        expect(cells(morning)).toEqual(cells(evening));
    });
});

describe("スマホの並びと本文の形", () => {
    const order = (el: Element) => Number(/(?:^|\s)order-(\d+)/.exec(el.className)![1]);

    it("光 → みんなの写真 → 魅力 → 行く前に → 撮影ガイド。0枚の札は本文のあと", () => {
        const spot = { ...SPOT, coverImage: COVER } as unknown as Spot;
        const { unmount } = render(page(spot, [{ id: "p1", src: "https://cdn/p1.jpg", title: "t" } as Photo]));
        const seq = () => ["spot-light", "spot-photos", "charm", "spot-before-you-go", "guide"].map((id) => order(
            id === "charm" ? document.getElementById("spot-charm")!.closest("section")! : id === "guide" ? document.getElementById("spot-guide")!.closest("section")! : screen.getByTestId(id)));
        expect(seq()).toEqual([...seq()].sort((a, b) => a - b));
        unmount();
        render(page(spot));
        expect(order(screen.getByTestId("spot-photos"))).toBeGreaterThan(order(document.getElementById("spot-guide")!.closest("section")!));
        // 並べ替えはスマホだけ
        expect(screen.getByTestId("spot-photos").className).toContain("lg:order-none");
    });

    it("0枚の札のボタンは塗り（写真のある頁は白、無い頁は真鍮で、PC は主ボタンと並ぶので線）", () => {
        const { unmount } = render(page({ ...SPOT, coverImage: COVER } as unknown as Spot));
        expect(screen.getByTestId("spot-photos-first").className).toContain("bg-primary");
        unmount();
        render(page(SPOT));
        expect(screen.getByTestId("spot-photos-first").className).toContain("bg-accent-fill lg:bg-transparent");
    });

    it("見どころは番号つき（番号は読み上げない）。構図のヒントの下に構図一覧へのリンク", () => {
        render(page(SPOT));
        const items = [...document.getElementById("spot-charm")!.closest("section")!.querySelectorAll("li")];
        expect(items.map((li) => li.textContent)).toEqual(["01石畳の坂", "02塔の見える角"]);
        for (const li of items) expect(li.firstElementChild!.getAttribute("aria-hidden")).toBe("true");
        expect(screen.getByRole("link", { name: "構図一覧を見る" }).getAttribute("href")).toBe("/composition");
    });

    it("英語の表示では、季節と時間帯の名前も英語", () => {
        lang.locale = "en";
        render(page(SPOT));
        expect(screen.getByTestId("spot-guide-seasons").textContent).toContain("Spring");
        expect(screen.getByTestId("spot-guide-times").textContent).toContain("Evening");
        expect(screen.getByRole("link", { name: "Composition guides" })).toBeTruthy();
    });

    it("季節: 水和の前は台帳の順、あとは今の季節に札と「いま」を付けて先頭へ。南半球は反転", () => {
        at("2026-10-10T03:00:00Z");
        expect(renderToString(<SeasonList items={SPOT.seasonalGuide!} isJa lat={35} testId="s" />)).not.toMatch(/いま|order:/);
        const { unmount } = render(<SeasonList items={SPOT.seasonalGuide!} isJa lat={35} testId="s" />);
        const rows = () => [...screen.getByTestId("s").children] as HTMLElement[];
        expect(rows().map((r) => r.style.order)).toEqual(["2", "3", "0", "1"]);
        expect(rows()[2].textContent).toContain("いまの季節");
        expect(rows().filter((r) => /いま/.test(r.textContent!))).toHaveLength(1);
        unmount();
        render(<SeasonList items={SPOT.seasonalGuide!} isJa lat={-33} testId="s" />);
        expect(rows()[0].textContent).toContain("いまの季節");
        expect([1, 3, 6, 9, 12].map((m) => seasonIndex(m))).toEqual([3, 0, 1, 2, 3]);
    });

    it("行く前の事実は、スマホでは1つの札の中で名前と文を横に並べる", () => {
        const { container } = render(<FactList rows={[{ label: "車", texts: ["10分", "駐車場あり"] }]} />);
        const dl = container.querySelector("dl")!;
        expect(dl.className).toContain("max-lg:bg-surface");
        expect(dl.className).toContain("max-lg:[&>div]:grid");
        for (const dd of container.querySelectorAll("dd")) expect(dd.className).toContain("col-start-2");
    });
});
