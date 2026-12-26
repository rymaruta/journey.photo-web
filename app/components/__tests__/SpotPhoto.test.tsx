import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import SpotPhoto from "../SpotPhoto";
import { spotCardSrcSet, SPOT_CARD_DIR, SPOT_CARD_SHORT, SPOT_THUMB_SHORT } from "@/lib/utils/spotThumbPath";
import { CARD_DIR_NAME, CARD_SHORT_SIDE, THUMB_SHORT_SIDE } from "../../../scripts/spot-thumbs.mjs";

/** 2026-12-26 owner「写真の解像度が低くなりすぎてる気がする」。札は短い辺 240 と 480 の版を出し分ける */
const THUMB = "/images/spots/thumb/himeji-castle.jpg";
const CARD = "/images/spots/card/himeji-castle.avif";

describe("spotCardSrcSet", () => {
    it("申告する幅は、札を埋めるのに効く幅（正方形は短い辺・縦長は短い辺より小さく・横長は 4/3 倍まで）", () => {
        expect(spotCardSrcSet(THUMB, 1)).toBe(`${THUMB} 240w, ${CARD} 480w`);
        expect(spotCardSrcSet(THUMB, 4 / 5)).toBe(`${THUMB} 192w, ${CARD} 384w`);
        expect(spotCardSrcSet(THUMB, 2.6)).toBe(`${THUMB} 320w, ${CARD} 640w`);
    });
    it("小さい版の場所でなければ何も出さない（元の写真をそのまま使う）", () => {
        expect(spotCardSrcSet("/images/spots/himeji-castle.jpg", 1)).toBeUndefined();
        expect(spotCardSrcSet("https://example.com/a.jpg", 1)).toBeUndefined();
    });
    it("置き場と大きさが、作る道具と同じ", () => {
        expect(SPOT_CARD_DIR.endsWith(`/${CARD_DIR_NAME}`)).toBe(true);
        expect([SPOT_THUMB_SHORT, SPOT_CARD_SHORT]).toEqual([THUMB_SHORT_SIDE, CARD_SHORT_SIDE]);
    });
});

describe("SpotPhoto", () => {
    it("🔴 札用の版が無ければ小さい版に戻し、それも駄目なときだけ失敗を知らせる", () => {
        const onFail = vi.fn();
        const { container } = render(<SpotPhoto src={THUMB} sizes="208px" cell={1} onFail={onFail} />);
        const img = container.querySelector("img")!;
        expect(img.getAttribute("srcset")).toContain(CARD);
        expect(img.getAttribute("sizes")).toBe("208px");
        fireEvent.error(img);
        expect(onFail).not.toHaveBeenCalled();
        expect(img.getAttribute("srcset")).toBeNull();
        expect(img.getAttribute("src")).toBe(THUMB);
        fireEvent.error(img);
        expect(onFail).toHaveBeenCalledTimes(1);
    });
});
