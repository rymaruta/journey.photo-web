import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import path from "path";

// 地図の印（ピン・束）は、Apple の地図でも予備の地図（MapLibre）でも、画面が組んだ DOM をそのまま渡す
// （`app/components/map/mapPins.ts`・札 journey.photo-ios#798）。束の数字が円の左上に寄って欠けた
// （以前の Leaflet の `display: block` に負けた）ことがあるので、外枠の中央寄せの書き方を固定する。
// 実ブラウザでしか出ない壊れ方なので、ここでは書き方を見る。
describe("撮影地マップの見た目", () => {
    const css = readFileSync(path.join(process.cwd(), "app", "globals.css"), "utf-8");
    const ruleOf = (selector: string) => {
        const at = css.indexOf(selector);
        expect(at, `${selector} の規則が無い`).toBeGreaterThanOrEqual(0);
        const rule = css.slice(at);
        return rule.slice(rule.indexOf("{"), rule.indexOf("}"));
    };

    it("押せる印の外枠は、中身を真ん中に置く（写真の束・スポットの束・ピン）", () => {
        const body = ruleOf(".photo-map-pin-icon,\n.photo-map-cluster,\n.spot-map-pin-icon,\n.spot-map-cluster {");
        expect(body).toContain("display: flex");
        expect(body).toContain("align-items: center");
        expect(body).toContain("justify-content: center");
    });

    it("地図の下地は暗い（絵が来ていない間に明るい板を出さない）", () => {
        expect(ruleOf(".photo-map-shell {")).toContain("background: #1c1c1e");
    });

    it("もう Leaflet の規則は残っていない（部品ごと外した）", () => {
        expect(css).not.toMatch(/leaflet/i);
    });

    it("ピンの写真の大きさは px で決める（読み込み前に幅0・後に元の幅で化けない）", () => {
        const body = ruleOf(".photo-map-pin .photo-map-pin__img {");
        expect(body).toContain("width: 40px");
        expect(body).toContain("height: 40px");
        expect(body).toContain("max-width: none");
    });
});
