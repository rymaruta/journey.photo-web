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
import HomeMosaic from "../HomeMosaic";
import {
    SIGNUP_BENEFITS, SIGNUP_BENEFITS_HEADING,
    showsSignupBenefits, signupBenefitsSignupHref, signupBenefitsLoginHref,
} from "@/lib/auth/signupBenefits";
import type { Photo } from "@/lib/data/photos";

const root = path.resolve(__dirname, "../../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

beforeEach(() => {
    authState.current = { isAuthenticated: false, loading: false };
    pathname.current = "/photo/abc";
});

describe("登録するとできること（文と行き先）", () => {
    it("4枚は iOS（SignUpBenefit）と同じ字、同じ順。中黒で区切らない", () => {
        expect(SIGNUP_BENEFITS.map((b) => b.ja)).toEqual(["写真を載せる", "行きたい場所を保存", "旅行プランを仲間と作る", "メッセージで話す"]);
        expect(SIGNUP_BENEFITS_HEADING.ja).toBe("登録するとできること");
        for (const b of SIGNUP_BENEFITS) expect(b.ja).not.toMatch(/[・·]/);
        // iOS の札の字と突き合わせる（片方だけ変えない）
        const ios = path.resolve(root, "../journey.photo-ios/Sources/JourneyPhoto/Core/Text/SignUpBenefits.swift");
        if (fs.existsSync(ios)) {
            const swift = fs.readFileSync(ios, "utf8");
            for (const b of SIGNUP_BENEFITS) expect(swift).toContain(`L("${b.ja}"`);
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
    it("未ログイン: 真鍮の眉ラベル、札4枚（登録の頁へ）、新規登録、ログイン", () => {
        render(<SignUpBenefits locale="ja" />);
        const section = screen.getByTestId("signup-benefits");
        const heading = within(section).getByRole("heading", { name: "登録するとできること" });
        expect(heading.className).toContain("text-accent");
        const cards = SIGNUP_BENEFITS.map((b) => within(section).getByTestId(`signup-benefit-${b.id}`));
        expect(cards.map((c) => c.textContent)).toEqual(SIGNUP_BENEFITS.map((b) => b.ja));
        for (const c of cards) {
            expect(c.getAttribute("href")).toBe("/signup?next=%2Fphoto%2Fabc");
            expect(c.style.minHeight).toBe("44px");
        }
        expect(within(section).getByTestId("signup-benefits-signup").getAttribute("href")).toBe("/signup?next=%2Fphoto%2Fabc");
        const login = within(section).getByTestId("signup-benefits-login");
        expect(login.getAttribute("href")).toBe("/login?next=%2Fphoto%2Fabc");
        expect(login.style.minHeight).toBe("44px");
        // 写真の上の印は白（真鍮は黒地の上の眉ラベルだけ）
        expect(section.querySelectorAll("svg.text-white")).toHaveLength(4);
        expect(section.innerHTML).not.toContain("accent-fill");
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
    const photos = Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, src: `/p${i}.jpg`, title: `t${i}` })) as unknown as Photo[];

    it("ログインの前のホーム（1枚の札）と写真の頁に配線し、登録とログインの頁は変えない", () => {
        // 2026-12-02（札 journey.photo-ios#796）: ホームは写真のひと回り・場所の札・季節の後ろに1枚の札（`variant="card"`）
        expect(read("app/components/home/GuestHome.tsx")).toContain('<SignUpBenefits locale={locale} variant="card" />');
        expect(read("app/photo/[id]/PhotoPageClient.tsx")).toContain("<SignUpBenefits locale=");
        expect(read("app/signup/page.tsx")).not.toContain("SignUpBenefits");
        expect(read("app/login/page.tsx")).not.toContain("SignUpBenefits");
    });
});
