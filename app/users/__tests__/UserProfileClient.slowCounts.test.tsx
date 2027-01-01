import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";

// 応答が返らない回線で、他人のプロフィールが「**0投稿・0いいね**」と言い切っていた
// （実測: 5秒・20秒・45秒のいずれでも同じ）。同じ画面の写真グリッドは
// `photosResolved` で、フォロー数は `countsKnown` で守られているのに、
// 数字のピルだけ素通しだった。ビルド後に登録した人（定期ビルドは週1なので
// 最大7日）のプロフィールが該当する。

vi.mock("../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, userId: null, loading: false }) }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../../lib/utils/api", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    // **返らない回線**（失敗ではない。返事が来ない）
    userFetch: vi.fn(() => new Promise(() => {})),
    publicFetch: vi.fn(() => new Promise(() => {})),
    userPublicFetch: vi.fn(() => new Promise(() => {})),
}));
vi.mock("../../components/GalleryGrid", () => ({ default: () => <div>grid</div> }));
vi.mock("../../components/GalleryModal", () => ({ default: () => null }));
vi.mock("../../components/MusicCard", () => ({ default: () => null }));
vi.mock("../../components/FollowButton", () => ({ default: () => null, FollowAction: () => null, FollowCounts: () => null }));
vi.mock("@/lib/utils/log", () => ({ log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

vi.mock("../../data/photos.json", () => ({ default: [
    { id: "paris", userId: "traveler", src: "https://cdn/p.jpg", location: "パリ, フランス", coords: { lat: 48.86, lng: 2.35 } },
    { id: "bcn", userId: "traveler", src: "https://cdn/b.jpg", location: "バルセロナ, スペイン", coords: { lat: 41.39, lng: 2.17 } },
    { id: "nowhere", userId: "homebody", src: "https://cdn/n.jpg" },
] }));

const UserProfileClient = (await import("../UserProfileClient")).default;

beforeEach(() => { window.history.replaceState({}, "", "/users?id=someone"); });

describe("応答が返らないプロフィール", () => {
    it("投稿数を 0 と言い切らない", async () => {
        render(<UserProfileClient userId="someone" />);
        // 「投稿」はタブにも出るので、数字（`tabular-nums`）で見る。
        // **いいねの合計は出さなくなった**（最終版モックに無い）。いまの3つは
        // 投稿・フォロワー・フォロー中
        await waitFor(() => expect(document.querySelector(".tabular-nums")).toBeTruthy());
        const nums = [...document.querySelectorAll(".tabular-nums")].map((n) => n.textContent);
        // フォロワー／フォロー中は `FollowButton` の担当で、このファイルは
        // それをモックしている（数が届く前に `…` を出すのは向こうのテスト）
        expect(nums[0], "届く前に「0投稿」と言っている").toBe("…");
        expect(nums.length, "いいねの合計はもう出さない（最終版モックに無い）").toBe(1);
    });
});

// 旅の一行を読み込みのあとに足すと、下の写真の一覧が下がる（CLS）
describe("旅の一行は最初の HTML に出す", () => {
    it("ビルド時の写真から、読み込みを待たずに出す", () => {
        const html = renderToString(<UserProfileClient userId="traveler" />);
        expect(html).toContain('data-testid="profile-travel-line"');
        expect(html, "人のページに国の名前を出さない").not.toMatch(/フランス|スペイン/);
    });

    it("出す数が無い人には、場所も取らない", () => {
        expect(renderToString(<UserProfileClient userId="homebody" />)).not.toContain('data-testid="profile-travel-line"');
    });
});
