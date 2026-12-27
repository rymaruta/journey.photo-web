import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ROUTES } from "@/lib/routes";
import { currentUnsavedWork } from "@/lib/utils/unsavedWork";

// 左上の「戻る」が、書きかけの自己紹介を何も聞かずに消してホームへ行っていた（2026-12-21）。
// 写真の編集と同じ確かめを出し、行き先は自分のプロフィールにする。

const mockUserFetch = vi.hoisted(() => vi.fn());
const mockPush = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ usePathname: () => "/user/profile", useRouter: () => ({ push: mockPush, replace: vi.fn() }) }));
vi.mock("../../../auth/context", () => ({ useAuth: () => ({ isAuthenticated: true, loading: false, userId: "u1" }) }));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../../../lib/utils/api", async () => {
    const actual = await vi.importActual<typeof import("../../../../lib/utils/api")>("../../../../lib/utils/api");
    return {
        ...actual,
        userFetch: (...args: unknown[]) => (args[0] === "/user/photos"
            ? Promise.resolve({ ok: false, json: async () => null })
            : mockUserFetch(...args)),
    };
});
vi.mock("../../../../lib/utils/image", () => ({
    toUploadSafeFile: async (f: File) => f,
    UnstrippableFileError: class extends Error {},
    AVATAR_MAX_PX: 512, COVER_MAX_PX: 1280,
}));

const ProfilePage = (await import("../page")).default;

const STORED = {
    userId: "u1", username: "tabibito", displayName: "旅人", bio: "こんにちは", themeColor: "#38bdf8",
    songs: [
        // アプリで選んだ「好きな部分」も、絵の無い曲も、触っていなければ変更に数えない
        { title: "夏の歌", previewUrl: "https://audio.example/a.m4a", startSec: 12 },
        { title: "冬の歌", artist: "だれか", previewUrl: "https://audio.example/b.m4a" },
    ],
};

beforeEach(() => {
    mockPush.mockReset();
    mockUserFetch.mockReset().mockResolvedValue({ ok: true, json: async () => STORED });
});

const loaded = async () => {
    render(<ProfilePage />);
    return await screen.findByDisplayValue("こんにちは") as HTMLTextAreaElement;
};
const back = () => screen.getByRole("link", { name: "マイページに戻る" });

describe("/user/profile: 書きかけのまま戻る", () => {
    it("行き先はホームではなく自分のプロフィール", async () => {
        await loaded();
        expect(back().getAttribute("href")).toBe(ROUTES.USER_PROFILE("u1"));
    });

    it("何も変えていなければ聞かずに戻る", async () => {
        await loaded();
        expect(fireEvent.click(back()), "何も変えていないのに止めている").toBe(true);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("書きかけがあれば聞く。「編集を続ける」で残り、「保存せずに戻る」で自分のプロフィールへ", async () => {
        const bio = await loaded();
        fireEvent.change(bio, { target: { value: "旅の記録" } });

        expect(fireEvent.click(back()), "書きかけがあるのに黙って戻している").toBe(false);
        expect(await screen.findByRole("dialog", { name: "保存していない変更があります" })).toBeInTheDocument();
        expect(mockPush).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "編集を続ける" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(screen.getByDisplayValue("旅の記録")).toBeInTheDocument();

        fireEvent.click(back());
        fireEvent.click(await screen.findByRole("button", { name: "保存せずに戻る" }));
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(mockPush).toHaveBeenCalledWith(ROUTES.USER_PROFILE("u1"));
    });

    // 打つ項目だけでなく、選び直した曲も保存していなければ失われる
    it("曲を外しただけでも聞く", async () => {
        await loaded();
        fireEvent.click(screen.getAllByRole("button", { name: /を外す$/ })[0]);
        expect(fireEvent.click(back()), "曲を外したのに黙って戻している").toBe(false);
    });

    // 下の「設定」も同じ画面から離れる
    it("書きかけのまま「設定」へ進むときも聞く", async () => {
        const bio = await loaded();
        fireEvent.change(bio, { target: { value: "旅の記録" } });
        expect(fireEvent.click(screen.getByRole("link", { name: /^設定/ }))).toBe(false);
        fireEvent.click(await screen.findByRole("button", { name: "保存せずに進む" }));
        expect(mockPush).toHaveBeenCalledWith(ROUTES.SETTINGS);
    });

    // 下のタブの「投稿」からストーリーを選ぶときも、同じ判定で聞く（`PostSheet`）
    it("書きかけがある間だけ、画面の外へ知らせる", async () => {
        const bio = await loaded();
        expect(currentUnsavedWork()).toBeNull();
        fireEvent.change(bio, { target: { value: "旅の記録" } });
        expect(currentUnsavedWork(), "打ちかけがあるのに知らせていない").toBe("edits");
        fireEvent.change(bio, { target: { value: "こんにちは" } });
        expect(currentUnsavedWork(), "元に戻したのに知らせたまま").toBeNull();
        fireEvent.click(screen.getAllByRole("button", { name: /を外す$/ })[0]);
        expect(currentUnsavedWork(), "曲を外したのに知らせていない").toBe("edits");
    });
});
