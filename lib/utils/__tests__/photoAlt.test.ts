import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { photoAltText } from "../photoAlt";
import type { Photo } from "../../data/photos";

/**
 * 写真の alt。**画像検索に出るかどうかは、ほぼここで決まる。**
 *
 * 撮影地を併記する形は `GalleryGrid`（一覧のサムネ）だけに入っていて、
 * **写真ページの本体画像・モーダル・OGP は素の題のまま**だった
 * ——画像検索が見て順位を付けるのは本体画像の方なので、
 * 効かせたい1枚にだけ効いていなかった。
 */
const photo = (over: Partial<Photo>): Photo => ({ id: "p1", src: "https://cdn/x.jpg", ...over } as Photo);

describe("photoAltText", () => {
    it("利用者が書いた alt があれば、そのまま使う", () => {
        expect(photoAltText(photo({ alt: "自分で書いた説明", title: "題", location: "パリ" }), "ja"))
            .toBe("自分で書いた説明");
    });

    it("alt が無ければ、題に撮影地を添える", () => {
        expect(photoAltText(photo({ title: "未完の大聖堂", location: "バルセロナ" }), "ja"))
            .toBe("未完の大聖堂（バルセロナ）");
    });

    // **重ねない。** 「山中湖の白鳥（山中湖）」を作らない
    it("題に既に地名が入っていれば添えない", () => {
        expect(photoAltText(photo({ title: "山中湖の白鳥", location: "山中湖" }), "ja"))
            .toBe("山中湖の白鳥");
    });

    it("撮影地が無ければ題だけ", () => {
        expect(photoAltText(photo({ title: "秋のグラデーション" }), "ja")).toBe("秋のグラデーション");
    });

    it("題が無ければ撮影地だけ", () => {
        expect(photoAltText(photo({ location: "高屋神社" }), "ja")).toBe("高屋神社");
    });

    // 2026-10-18: 空の alt をやめた。写真ページ本体の2枚目以降が「（2/3）」だけになり、
    // 画像検索が見る本体画像が名前を持たなかった。写真ページと同じ代わりの題に揃える
    it("どちらも無ければ写真ページと同じ代わりの題（「写真」/ Photo）", () => {
        expect(photoAltText(photo({}), "ja")).toBe("写真");
        expect(photoAltText(photo({}), "en")).toBe("Photo");
    });

    // 言語ごとに「無題」を落とす——h1・一覧（`photoOwnTitle`）と割れない
    it("{ ja: 無題, en: Sunset } は本物の英語の題を使う", () => {
        expect(photoAltText(photo({ title: { ja: "無題", en: "Sunset" }, location: "パリ" }), "ja")).toBe("Sunset（パリ）");
    });

    it("言語ごとの値を見る", () => {
        const p = photo({ title: { ja: "雲海の鳥居", en: "Torii above the clouds" }, location: "高屋神社" });
        expect(photoAltText(p, "ja")).toBe("雲海の鳥居（高屋神社）");
        expect(photoAltText(p, "en")).toBe("Torii above the clouds（高屋神社）");
    });

    it("撮影地の前後の空白は落とす", () => {
        expect(photoAltText(photo({ title: "朝", location: "  パリ  " }), "ja")).toBe("朝（パリ）");
    });

    // **「無題」は保存されている値**（サーバーが題の無い投稿に入れていた）。
    // 読み上げにも画像検索にも「無題」と言わせない
    it("保存されている「無題」は題として使わない", () => {
        expect(photoAltText(photo({ title: "無題", location: "高屋神社" }), "ja")).toBe("高屋神社");
        expect(photoAltText(photo({ title: { ja: "無題", en: "Untitled" } }), "ja")).toBe("写真");
        expect(photoAltText(photo({ title: { ja: "無題", en: "Untitled" } }), "en")).toBe("Photo");
    });

    // 落としすぎない——人が書いた題は残す
    it("「無題の風景」は残す", () => {
        expect(photoAltText(photo({ title: "無題の風景", location: "パリ" }), "ja")).toBe("無題の風景（パリ）");
    });
});

// **配線を縛る。** 1本に切り出しても、呼んでいなければ元の木阿弥
// （この差分の発端が「1か所にしか入っていなかった」なので、
//  ここが緩いと同じことがまた起きる）
describe("alt を出す4か所すべてが、この1本を通る", () => {
    const sites = [
        ["app/photo/[id]/PhotoPageClient.tsx", "写真ページの本体画像（画像検索が見る1枚）"],
        ["app/components/GalleryModal/index.tsx", "拡大モーダル"],
        ["app/photo/[id]/page.tsx", "共有カード（OGP）"],
        ["app/components/GalleryGrid.tsx", "一覧のサムネ"],
    ] as const;

    it.each(sites)("%s（%s）", (file) => {
        const src = readFileSync(resolve(process.cwd(), file), "utf8");
        // 深さはファイルごとに違うので、相対の段数は見ない
        expect(src, `${file} が photoAltText を import していない`)
            .toMatch(/import \{ photoAltText(, relatedPhotoAlt)? \} from "[./]+lib\/utils\/photoAlt";/);
        expect(src, `${file} が photoAltText を呼んでいない`).toContain("photoAltText(");
    });

    // **素の組み立てが残っていないか。** 切り出したのに片方が古い形のままだと、
    // 同じ値を2か所で別々に決めることになる（この台帳が何度も踏んだ型）
    it.each(sites)("%s に古い組み立てが残っていない", (file) => {
        const src = readFileSync(resolve(process.cwd(), file), "utf8");
        expect(src, `${file} に getLocalized(...alt...) が残っている`)
            .not.toMatch(/getLocalized\(\s*(p|photo)\.alt/);
    });
});

/**
 * 題と撮影地の並べ方（`titlePlaceTail`）を `alt` が通っていること。前は `titlePlace.ts` にも同じ決め方が
 * あって、片方だけ直して `alt="オペラ・ガルニエ（オペラ・ガルニエ（パリ））"` を19ページに出した。
 * 使われなくなったそちらは 2026-12-30 に消した
 */
describe("画像の alt の、題と撮影地の並べ方", () => {
    const P = (over: Partial<Photo>) => ({ id: "p", src: "s", ...over }) as Photo;

    it("撮影地が題を含む回に、括弧を入れ子にしない", () => {
        const alt = photoAltText(P({ title: { ja: "オペラ・ガルニエ" }, location: "オペラ・ガルニエ（パリ）" }), "ja");
        expect(alt, "括弧が入れ子になっている").toBe("オペラ・ガルニエ（パリ）");
    });

    it("普通の回は今までどおり（）でつなぐ", () => {
        expect(photoAltText(P({ title: { ja: "海" }, location: "茨城県 ひたちなか市 国営ひたち海浜公園" }), "ja"))
            .toBe("海（国営ひたち海浜公園、ひたちなか市）");
    });

    // 2026-11-09: alt（og:image の alt も）に住所の全文を出さない
    it("住所の全文（郵便番号・町名・国）を alt に出さない", () => {
        const loc = "ひろめ市場, 追手筋, 追手筋一丁目, 廿代町, 高知市, 高知県, 780-8571, 日本";
        expect(photoAltText(P({ title: { ja: "ひろめ市場" }, location: loc }), "ja")).toBe("ひろめ市場（高知市）");
        expect(photoAltText(P({ title: { ja: "炙りカツオ" }, location: loc }), "ja")).toBe("炙りカツオ（ひろめ市場、高知市）");
        expect(photoAltText(P({ location: loc }), "ja")).toBe("ひろめ市場");
    });

    it("本人が書いた alt が最優先（並べ方に触らない）", () => {
        expect(photoAltText(P({ alt: { ja: "本人の説明" }, title: { ja: "題" }, location: "場所" }), "ja")).toBe("本人の説明");
    });

    // **決め方は1か所に置く。** ここが自前の分岐に戻ると、また片方だけずれる。
    // 2026-11-09: 決め方は `metaPlace.ts` の `titlePlaceTail`（住所の全文でなく名前と市区町村）。
    // 写真ページの `<title>` と画像の alt（og:image の alt も）が同じ関数を通る
    it("alt も写真ページの題も、同じ関数（titlePlaceTail）を通している", () => {
        for (const rel of ["lib/utils/photoAlt.ts", "app/photo/[id]/page.tsx"]) {
            const src = readFileSync(resolve(process.cwd(), rel), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
            expect(src.includes("titlePlaceTail"), `${rel} が titlePlaceTail を通っていない`).toBe(true);
        }
    });
});
