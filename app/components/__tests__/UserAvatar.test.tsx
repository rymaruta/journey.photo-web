// @vitest-environment jsdom
// ↑ happy-dom では結果が変わる（原因は未調査。2026-09-30 の切り替えで落ちたもの）。DOM のテストの既定は happy-dom（vitest.config.ts）
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";

// 環境変数はモジュール読込時に評価されるため、stub してから動的 import する
// （`lib/utils/seo.ts` の `CDN_HOST` も読み込み時に決まる）
vi.stubEnv("NEXT_PUBLIC_CLOUDFRONT_URL", "https://cdn.test");
vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://site.test");
const { default: UserAvatar } = await import("../UserAvatar");

describe("UserAvatar", () => {
    // 頭文字の地の丸の内側に 1px の縁（白 12%・アプリの `FaceInitialMark` と同じ）。写真を出すときは付けない（2026-12-01）
    it("頭文字を出すときだけ、地の丸の内側に縁を付ける", () => {
        const { container } = render(<UserAvatar userId="" name="みなと" />);
        expect(container.querySelector("[data-face-initial]")).not.toBeNull();
        expect((container.firstChild as HTMLElement).className).toContain("ring-white/12");
        const photo = render(<UserAvatar userId="u1" name="みなと" />);
        expect(photo.container.querySelector("img")).not.toBeNull();
        expect((photo.container.firstChild as HTMLElement).className).not.toContain("ring-white/12");
    });

    // **出すのは配信の既定ドメインではなくサイトのドメイン。**
    // どちらも同じ配信の別名だが、1ページの中でホストが割れると
    // 接続がもう1本増え、Service Worker の控えも二重になる
    // （`lib/utils/seo.ts` の `publicImageUrl`）。
    // この判定が、組み立てるところで通すのをやめる変異を落とす
    // ——`app/__tests__/imageOriginSites.test.ts` の一覧は
    // 「変数に入れてから渡す形」を綴りでは追えない
    it("プロフィール画像はサイトのドメインで描く", () => {
        const { container } = render(<UserAvatar userId="user-1" />);
        const img = container.querySelector("img")!;
        expect(img).not.toBeNull();
        expect(img.src, "配信の既定ドメインのまま出している").toBe("https://site.test/profiles/user-1");
    });

    it("userId は URL エンコードされる", () => {
        const { container } = render(<UserAvatar userId="a b/c" />);
        const img = container.querySelector("img")!;
        expect(img.src).toContain(`/profiles/${encodeURIComponent("a b/c")}`);
    });

    // 空を弾かないと `/profiles/` を取りに行く。退会した人のコメント
    // （CommentSection が userId="" で呼ぶ）1件につき 403 が1本飛び、
    // アイコンに落ちるまでちらつく。
    it("userId が空なら画像を取りに行かない（アイコンだけ出す）", () => {
        const { container } = render(<UserAvatar userId="" />);
        expect(container.querySelector("img")).toBeNull();
        expect(container.querySelector("svg")).not.toBeNull();
    });

    it("cacheBust 指定でクエリが付く", () => {
        const { container } = render(<UserAvatar userId="u1" cacheBust={123} />);
        expect(container.querySelector("img")!.src).toContain("?v=123");
    });

    it("画像の読込失敗でアイコンにフォールバックする", () => {
        const { container } = render(<UserAvatar userId="u1" />);
        const img = container.querySelector("img")!;
        fireEvent.error(img);
        expect(container.querySelector("img")).toBeNull();
        expect(container.querySelector("svg")).not.toBeNull();
    });

    /**
     * 🔴 **React より先に失敗が終わっていた画像**（`fa640312` の型）。
     *
     * このアバターは**静的HTMLに焼かれる**（実ビルドで31ページ——写真ページ30枚と
     * プロフィール）。`<img>` はパースの時点で要求され、アバターを設定していない
     * 人なら配信が数十msで断る——React が付くのは早くても数百ms後なので、
     * `error` は**誰も聞いていないうちに終わっている**。`onError` だけだと
     * 人型アイコンに落ちず、**ブラウザの破損表示が残り続ける**
     * （`alt=""` でも Chromium は描く）。
     *
     * 同じ形は `Thumb` と写真ページ本体で直してあるのに、**アバターだけ
     * 置いてきていた**。
     */
    const stubImage = (complete: boolean, naturalWidth: number) => {
        // jsdom は `complete`/`naturalWidth` をプロトタイプ自身のアクセサとして
        // 持つので、`delete` すると**定義ごと消える**。ディスクリプタを戻す
        const saved = {
            complete: Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "complete")!,
            naturalWidth: Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "naturalWidth")!,
        };
        Object.defineProperty(HTMLImageElement.prototype, "complete", { configurable: true, get: () => complete });
        Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", { configurable: true, get: () => naturalWidth });
        return () => {
            Object.defineProperty(HTMLImageElement.prototype, "complete", saved.complete);
            Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", saved.naturalWidth);
        };
    };

    it("React が付く前に失敗し終えていた画像も、アイコンに落ちる", () => {
        const restore = stubImage(true, 0);
        try {
            const { container } = render(<UserAvatar userId="u1" />);
            expect(container.querySelector("img"), "破損表示が残っている").toBeNull();
            expect(container.querySelector("svg")).not.toBeNull();
        } finally { restore(); }
    });

    // **届いている画像を失敗にしない**（こちらの方が大事）
    it("届いている画像はそのまま出す", () => {
        const restore = stubImage(true, 512);
        try {
            const { container } = render(<UserAvatar userId="u1" />);
            expect(container.querySelector("img"), "正当な画像を消している").not.toBeNull();
        } finally { restore(); }
    });

    // まだ読み込み中（`complete=false`）を「失敗」と読まない
    it("読み込み中の画像を失敗にしない", () => {
        const restore = stubImage(false, 0);
        try {
            const { container } = render(<UserAvatar userId="u1" />);
            expect(container.querySelector("img"), "読み込み中を失敗にしている").not.toBeNull();
        } finally { restore(); }
    });

    describe("顔写真の無い人は名前の頭文字（2026-12-01 案A）", () => {
        const initialOf = (container: HTMLElement) => container.querySelector("[data-face-initial]");

        it("画像を読めなければ、表示名の頭文字を明朝の白で出す（真鍮にしない）", () => {
            const { container } = render(<UserAvatar userId="u1" name="みなと" username="minato_trip" />);
            fireEvent.error(container.querySelector("img")!);
            const mark = initialOf(container)!;
            expect(mark, "頭文字が出ていない").not.toBeNull();
            expect(mark.getAttribute("data-face-initial")).toBe("み");
            // 字は `::before` で描く（ページの字に紛れない）
            expect(mark.className).toContain("before:content-[attr(data-face-initial)]");
            expect(mark.textContent).toBe("");
            expect(mark.className).toContain("font-serif");
            expect(mark.className).toContain("text-white");
            expect(mark.className).not.toMatch(/accent|brass/);
            expect(mark.getAttribute("aria-hidden")).toBe("true");
            expect(container.querySelector("svg"), "人型と頭文字が両方出ている").toBeNull();
            // 字の大きさは丸の幅から（文字の大きさの設定で丸からはみ出さない）
            expect((mark as HTMLElement).style.fontSize).toBe("42cqw");
            expect((container.firstElementChild as HTMLElement).style.containerType).toBe("size");
        });

        it("表示名が無ければ @ユーザー名の頭文字を大文字で", () => {
            const { container } = render(<UserAvatar userId="u1" username="yuu_photo" />);
            fireEvent.error(container.querySelector("img")!);
            expect(initialOf(container)!.getAttribute("data-face-initial")).toBe("Y");
        });

        it("退会した人（userId も名前も無い）と名前の分からない人は人型のまま", () => {
            const gone = render(<UserAvatar userId="" />);
            expect(initialOf(gone.container)).toBeNull();
            expect(gone.container.querySelector("svg")).not.toBeNull();
            const unknown = render(<UserAvatar userId="u1" name="名前未設定さん" />);
            fireEvent.error(unknown.container.querySelector("img")!);
            expect(initialOf(unknown.container)).toBeNull();
            expect(unknown.container.querySelector("svg")).not.toBeNull();
        });

        it("読み込み中は頭文字を出さない（写真のある人で頭文字から写真に替わってちらつかない）", () => {
            const restore = stubImage(false, 0);
            try {
                const { container } = render(<UserAvatar userId="u1" name="みなと" />);
                expect(container.querySelector("img")).not.toBeNull();
                expect(initialOf(container), "読み込み中に頭文字を出している").toBeNull();
            } finally { restore(); }
        });

        it("React が付く前に失敗し終えていた画像も頭文字に落ちる", () => {
            const restore = stubImage(true, 0);
            try {
                const { container } = render(<UserAvatar userId="u1" name="Ken" />);
                expect(container.querySelector("img")).toBeNull();
                expect(initialOf(container)!.getAttribute("data-face-initial")).toBe("K");
            } finally { restore(); }
        });
    });

    it("サイズクラスが外枠に適用される", () => {
        const { container } = render(<UserAvatar userId="u1" className="w-14 h-14" />);
        const wrapper = container.firstElementChild!;
        expect(wrapper.className).toContain("w-14 h-14");
        expect(wrapper.className).toContain("rounded-full");
    });
});
