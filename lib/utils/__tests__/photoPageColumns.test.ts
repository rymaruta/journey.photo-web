import { describe, it, expect } from "vitest";
import { PHOTO_COLUMNS, guessPhotoColumns, pickPhotoColumns } from "../photoPageColumns";

/** 写真の頁の PC の2列の組み方。違う組み方を選ぶと、左か右の列の途中に大きな間が空く */
describe("pickPhotoColumns", () => {
    it("題と操作の高さを、写真、写真＋カテゴリと曲、と比べる（境目はぴったりなら低い方）", () => {
        expect(pickPhotoColumns({ photo: 540, info: 480, extra: 200 })).toBe("short");
        expect(pickPhotoColumns({ photo: 540, info: 540, extra: 200 })).toBe("short");
        expect(pickPhotoColumns({ photo: 240, info: 400, extra: 200 })).toBe("middle");
        expect(pickPhotoColumns({ photo: 240, info: 441, extra: 200 })).toBe("tall");
    });
});

describe("guessPhotoColumns（静的な HTML に焼く見積もり）", () => {
    const base = { title: "灯りがともる頃", paragraphs: ["日が落ちて、灯りが入るのを待った。"], placeRows: 1, hasAuthorMore: true, hasCredit: false, hasInspired: false, chips: 4, hasSong: false };
    it("4:3 の写真は short、横に長い写真は middle、横に長く説明も長ければ tall", () => {
        expect(guessPhotoColumns({ ...base, width: 3000, height: 2250 })).toBe("short");
        expect(guessPhotoColumns({ ...base, width: 3000, height: 1000 })).toBe("middle");
        expect(guessPhotoColumns({ ...base, width: 3000, height: 1000, chips: 0, paragraphs: ["あ".repeat(600)] })).toBe("tall");
    });
    it("撮った人の写真の段と場所の行が増えると、右の列が高くなる", () => {
        const wide = { ...base, width: 3000, height: 1500, chips: 0, hasAuthorMore: false };
        expect(guessPhotoColumns(wide)).toBe("short");
        expect(guessPhotoColumns({ ...wide, placeRows: 2, hasAuthorMore: true })).toBe("tall");
    });
    it("縦に長い写真は高さの上限（660）で見る", () => {
        expect(guessPhotoColumns({ ...base, width: 1000, height: 9000, paragraphs: ["あ".repeat(700)], chips: 0 })).toBe("tall");
    });
});

describe("PHOTO_COLUMNS", () => {
    const span = (cls: string) => {
        const m = cls.match(/lg:row-start-(\d) lg:row-end-(\d)/)!;
        return [Number(m[1]), Number(m[2])];
    };
    it.each(["short", "middle", "tall"] as const)("%s: 左は写真、カテゴリと曲、コメント、右は題と操作、撮影地の順で、同じ列の節が重ならない", (kind) => {
        const c = PHOTO_COLUMNS[kind];
        for (const column of [[c.photo, c.extra, c.comments], [c.info, c.side]]) {
            const rows = column.map(span);
            expect(rows[0][0]).toBe(1);
            rows.slice(1).forEach((r, i) => expect(r[0], `${kind} の ${i + 1} 番目`).toBe(rows[i][1]));
            expect(rows.at(-1)![1], "列の終わりがそろう").toBe(5);
        }
    });
});
