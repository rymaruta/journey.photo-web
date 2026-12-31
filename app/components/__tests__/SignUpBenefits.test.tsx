import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

// 「登録するとできること」（札 journey.photo-ios#618 の案1・2026-11-15 判断で案C）
const authState = vi.hoisted(() => ({ current: { isAuthenticated: false, loading: false } }));
vi.mock("../../auth/context", () => ({ useAuth: () => authState.current }));
const pathname = vi.hoisted(() => ({ current: "/photo/abc" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

import SignUpBenefits from "../SignUpBenefits";
import {
    SIGNUP_BENEFITS, SIGNUP_BENEFITS_HEADING,
    showsSignupBenefits, signupBenefitsSignupHref, signupBenefitsLoginHref,
} from "@/lib/auth/signupBenefits";

const root = path.resolve(__dirname, "../../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

beforeEach(() => {
    authState.current = { isAuthenticated: false, loading: false };
    pathname.current = "/photo/abc";
});

describe("登録するとできること（文と行き先）", () => {
    it("4つは iOS（SignUpBenefit）と同じ順。上の2つは押すと何をするかを言う形（2026-12-26 の板。iOS は「写真を載せる」「行きたい場所を保存」のまま）。中黒で区切らない", () => {
        expect(SIGNUP_BENEFITS.map((b) => b.ja)).toEqual(["写真を投稿する", "行きたい場所に入れる", "旅行プランを仲間と作る", "メッセージで話す"]);
        expect(SIGNUP_BENEFITS_HEADING.ja).toBe("登録するとできること");
        for (const b of SIGNUP_BENEFITS) expect(b.ja).not.toMatch(/[・·]/);
        // 下の2つは iOS の札の字と突き合わせる（片方だけ変えない）
        const ios = path.resolve(root, "../journey.photo-ios/Sources/JourneyPhoto/Core/Text/SignUpBenefits.swift");
        if (fs.existsSync(ios)) {
            const swift = fs.readFileSync(ios, "utf8");
            for (const b of SIGNUP_BENEFITS.slice(2)) expect(swift).toContain(`L("${b.ja}"`);
        }
    });

    it("確かめが終わって、ログインしていない人にだけ出す", () => {
        expect(showsSignupBenefits({ loading: false, isAuthenticated: false })).toBe(true);
        expect(showsSignupBenefits({ loading: true, isAuthenticated: false })).toBe(false);
        expect(showsSignupBenefits({ loading: false, isAuthenticated: true })).toBe(false);
    });

    it("押した先は今の登録の頁とログインの頁。戻り先を添える（外の頁は添えない）", () => {
        expect(signupBenefitsSignupHref("/photo/abc")).toBe("/signup?next=%2Fphoto%2Fabc");
        expect(signupBenefitsSignupHref("//evil.example")).toBe("/signup");
        expect(signupBenefitsSignupHref(null)).toBe("/signup");
        expect(signupBenefitsLoginHref("/photo/abc")).toBe("/login?next=%2Fphoto%2Fabc");
        // 払う画面から来た印（via）も、ログインの頁へ渡すときと同じ形で登録の頁へ運ぶ（札 journey.photo-ios#630）
        expect(signupBenefitsSignupHref("/swipe", "swipe")).toBe("/signup?next=%2Fswipe&via=swipe");
        expect(signupBenefitsLoginHref("/swipe", "swipe")).toBe("/login?next=%2Fswipe&via=swipe");
    });
});

describe("SignUpBenefits（画面）", () => {
    it("未ログイン: 見出し、できること4つ（どれも登録の頁へ行く札）、「新規登録する」「ログインする」の1組", () => {
        render(<SignUpBenefits locale="ja" />);
        const card = screen.getByTestId("signup-benefits");
        expect(within(card).getByRole("heading", { name: "登録するとできること" })).toBeTruthy();
        expect(within(card).getAllByRole("listitem").map((li) => li.textContent)).toEqual(SIGNUP_BENEFITS.map((b) => b.ja));
        const links = within(card).getAllByRole("link");
        expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
            ...SIGNUP_BENEFITS.map((b) => [b.ja, "/signup?next=%2Fphoto%2Fabc"]),
            ["新規登録する", "/signup?next=%2Fphoto%2Fabc"], ["ログインする", "/login?next=%2Fphoto%2Fabc"],
        ]);
        // 写真のある画面なので、塗りを足さない（主の操作は「いいねする」1つ）
        for (const a of links) expect(a.className).not.toMatch(/(^| )bg-(primary|accent-fill)( |$)/);
        // 印は写真の上に重ねない（iOS の写真の地は持ち込まない）
        expect(card.querySelector("img, picture")).toBeNull();
    });

    it("ログイン中と確かめ中は何も描かない", () => {
        authState.current = { isAuthenticated: true, loading: false };
        const { container, rerender } = render(<SignUpBenefits locale="ja" />);
        expect(container.innerHTML).toBe("");
        authState.current = { isAuthenticated: false, loading: true };
        rerender(<SignUpBenefits locale="ja" />);
        expect(container.innerHTML).toBe("");
    });
});

describe("置き場所", () => {
    it("ログインの前のホームと写真の頁に配線し、登録とログインの頁は変えない", () => {
        // ホームは写真のひと回りと季節の後ろ（順は `GalleryPageClient.homeDesign.test.tsx`）
        expect(read("app/components/home/GuestHome.tsx")).toContain('<SignUpBenefits locale={locale} />');
        expect(read("app/photo/[id]/PhotoPageClient.tsx")).toContain("<SignUpBenefits locale=");
        expect(read("app/signup/page.tsx")).not.toContain("SignUpBenefits");
        expect(read("app/login/page.tsx")).not.toContain("SignUpBenefits");
    });
});
