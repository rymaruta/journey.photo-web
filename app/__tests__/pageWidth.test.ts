import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { PAGE_BOX } from "../components/spotListShape";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const boxOf = (src: string, mark: RegExp) => src.match(mark)?.[1].split(/\s+/) ?? [];

/** 頁の中身、上の帯、足もとの左端がずれると、ロゴと題の頭が PC でそろわない（2026-12-27 に 1024 と 1184 でずれていた） */
describe("上の帯と足もとは、頁の中身と同じ幅と余白", () => {
    const shape = PAGE_BOX.split(/\s+/).filter((c) => /^(max-w-|px-|sm:px-|lg:px-)/.test(c));

    it("見張る形を取れている", () => expect(shape).toEqual(["max-w-[1184px]", "px-4", "sm:px-6", "lg:px-8"]));
    it("上の帯", () => {
        expect(boxOf(read("app/layout.tsx"), /<div className="(relative max-w-[^"]*h-\[64px\][^"]*)"/)).toEqual(expect.arrayContaining(shape));
    });
    it("足もと", () => {
        expect(boxOf(read("app/components/Footer.tsx"), /<div className="(mx-auto max-w-[^"]*)"/)).toEqual(expect.arrayContaining(shape));
    });
});
