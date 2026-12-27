import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import TravelRecord from "../TravelRecord";

// **旅の記録の線は、画面に出たとき一度だけ引く。** `prefers-reduced-motion` の人には動かさない。
// 静的な HTML（JS が動く前）では引き終えた形で出る——動かす仕組みが無い環境でも線は見える。

const COORDS = [
    { lat: 35.68, lng: 139.77 },  // 東京
    { lat: 25.03, lng: 121.56 },  // 台北
    { lat: 48.86, lng: 2.35 },    // パリ
];

type Fire = (entries: Array<{ isIntersecting: boolean }>) => void;
/** 線（svg）を見張っている IntersectionObserver の呼び先（`next/link` の見張りは混ぜない） */
let observed: Fire[] = [];
let reduce = false;
const animate = vi.fn(() => ({ cancel: () => {} }));

beforeEach(() => {
    observed = [];
    reduce = false;
    animate.mockClear();
    vi.stubGlobal("IntersectionObserver", class {
        cb: Fire;
        constructor(cb: Fire) { this.cb = cb; }
        observe(target: Element) { if (target.tagName.toLowerCase() === "svg") observed.push(this.cb); }
        unobserve() {}
        disconnect() {}
        takeRecords() { return []; }
    });
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduce && q.includes("reduce"), media: q }));
    (Element.prototype as unknown as { animate: unknown }).animate = animate;
});
afterEach(() => {
    vi.unstubAllGlobals();
    delete (Element.prototype as unknown as { animate?: unknown }).animate;
});

// 2026-10-31 束 1 U5: 線は畳んで始めるので、開いてから見る
const renderIt = () => {
    const r = render(
        <TravelRecord distanceKm={12345.6} countries={["日本", "台湾", "フランス", "ペルー"]} coordinates={COORDS}
                      firstYear={2023} href="/map" locale="ja" />,
    );
    fireEvent.click(screen.getByTestId("travel-route-toggle"));
    return r;
};

describe("旅の記録の線", () => {
    it("最初から引き終えた形（区間の数だけの線・最新の点）", () => {
        renderIt();
        const svg = screen.getByTestId("travel-route");
        const segs = svg.querySelectorAll("[data-seg]");
        expect(segs).toHaveLength(2);
        for (const s of segs) expect(s.getAttribute("stroke-dashoffset")).toBe("0");
        // 古い区間ほど薄い
        expect(Number(segs[0].getAttribute("opacity"))).toBeLessThan(Number(segs[1].getAttribute("opacity")));
        expect(svg.querySelector("[data-latest]")).toBeTruthy();
        expect(animate).not.toHaveBeenCalled();
    });

    it("画面に出たとき一度だけ引く", () => {
        renderIt();
        expect(observed.length).toBeGreaterThan(0);
        observed[observed.length - 1]([{ isIntersecting: true }]);
        const once = animate.mock.calls.length;
        expect(once, "引いていない").toBeGreaterThan(0);
        observed[observed.length - 1]([{ isIntersecting: true }]);
        expect(animate.mock.calls.length, "2回引いている").toBe(once);
    });

    it("🔴 視差効果を減らす設定の人には動かさない", () => {
        reduce = true;
        renderIt();
        for (const cb of observed) cb([{ isIntersecting: true }]);
        expect(animate).not.toHaveBeenCalled();
    });

    it("距離は 3 桁区切り・国は「、」で2つまで「ほか N の国と地域」・年は「年から」", () => {
        renderIt();
        expect(screen.getByTestId("travel-distance").textContent).toContain("12,346km旅した距離（直線の合計）");
        expect(screen.getByTestId("travel-countries").textContent).toBe("4の国と地域日本、台湾 ほか2の国と地域");
        expect(screen.getByTestId("travel-record").textContent).toContain("2023年から");
    });

    it("自分の頁の国の名前は、途中で折らない塊に分ける（狭い画面で「オーストリ／ア」と切れていた）", () => {
        render(<TravelRecord distanceKm={12345.6} countries={["フランス", "オーストリア", "日本", "ノルウェー"]} coordinates={COORDS} firstYear={2023} href="/map" locale="ja" />);
        const parts = [...screen.getByTestId("travel-countries").querySelectorAll("p:last-child > .whitespace-nowrap")];
        expect(parts.map((el) => el.textContent)).toEqual(["フランス、", "オーストリア", "ほか2の国と地域"]);
        // 空白は塊の外（中にあると折れず、320 の幅で頁が横へはみ出した）
        expect(parts[1].nextSibling?.nodeType).toBe(Node.TEXT_NODE);
    });

    // 2026-12-02 札 journey.photo-ios#806: 呼び方をアプリ（`TravelRecordView`・`ProfileTravelRecord.distanceNote`）にそろえる
    it("🔴 人の頁の言葉はアプリと同じ: 「旅した距離」と「撮影地を直線で結んだ合計」、国は「国と地域」。実際の移動距離ではないと言う", () => {
        render(<TravelRecord distanceKm={12345.6} countries={["日本", "台湾", "フランス", "ペルー"]} coordinates={COORDS} firstYear={2023} isMine={false} locale="ja" />);
        const record = screen.getByTestId("travel-record");
        expect(record.textContent).not.toContain("写真をつないだ距離");
        expect(screen.getByTestId("travel-distance-caption").textContent).toBe("撮影地を直線で結んだ合計");
        expect(screen.getByTestId("travel-distance").getAttribute("title")).toBe("撮影地を直線で結んだ合計で、実際に歩いた、乗った距離ではありません");
        expect(record.querySelector(".sr-only")!.textContent)
            .toBe("旅の記録（公開写真から）。旅した距離 12,346 キロメートル、撮影地を直線で結んだ合計で、実際に歩いた、乗った距離ではありません。訪れた国と地域 4、日本、台湾、フランス、ペルー");
        expect(record.querySelector("a")).toBeNull();
        expect(screen.getByTestId("travel-countries").textContent).toBe("4国と地域日本台湾フランスほか1");
        expect(record.textContent).not.toMatch(/[・·]/);
    });

    it("英語の表示", () => {
        render(<TravelRecord distanceKm={10} countries={["France", "Spain"]} coordinates={COORDS} firstYear={2023} href="/map" locale="en" />);
        expect(screen.getByTestId("travel-distance").textContent).toContain("10kmDistance (straight lines)");
        expect(screen.getByTestId("travel-countries").textContent).toBe("2countries and regionsFrance, Spain");
    });
});
