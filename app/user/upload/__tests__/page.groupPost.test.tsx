import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PHOTO_IMAGES_MAX, PHOTO_LIMIT_PER_USER } from "../../../../lib/utils/uploadLimits";

/**
 * **1投稿に複数枚**（owner のモックの「1/10」）。
 *
 * 既定は今までどおり「N枚選ぶ → N件の投稿」。まとめる指定をしたときだけ、
 * 1枚目が表紙・残りが `extraImages` の**1件**になる。
 *
 * サーバー側の検証は `api-user/src/__tests__/photoImages.test.ts` が見る。
 * ここは**画面が何を送るか**と、上限の扱い。
 */
const mockUserFetch = vi.hoisted(() => vi.fn());
const mockShowToast = vi.hoisted(() => vi.fn());
const q = vi.hoisted(() => ({ search: "" }));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    useSearchParams: () => new URLSearchParams(q.search),
}));
vi.mock("../../../auth/context", () => ({
    useAuth: () => ({ isAuthenticated: true, isAdminUser: false, isGeneralUser: true, loading: false }),
}));
vi.mock("../../../i18n/context", () => ({ useLocale: () => ({ locale: "ja" }) }));
vi.mock("../../../../lib/hooks/useToast", () => ({ useToast: () => ({ showToast: mockShowToast }) }));
vi.mock("../../../components/AddToHomeScreenHint", () => ({ default: () => null }));
vi.mock("../../../../lib/auth/cognito", () => {
    const getCurrentSession = vi.fn(async () => null);
    return { getCurrentSession, lookupSession: async () => ({ session: await getCurrentSession(), unreachable: false }) };
});
vi.mock("../../../../lib/utils/shareStore", () => ({
    readSharedResult: vi.fn(async () => ({ ok: true, payload: null })),
    clearSharedPayload: vi.fn(async () => undefined),
}));
vi.mock("../../../../lib/utils/exif", () => ({
    extractExifFromFile: vi.fn(async () => ({})),
    extractCameraExif: vi.fn(async () => ({})),
    reverseGeocode: vi.fn(async () => null),
}));
vi.mock("../../../../lib/utils/image", () => ({
    createThumbnail: vi.fn(async () => null),
    toUploadSafeFile: vi.fn(async (f: File) => f),
    UnstrippableFileError: class extends Error {},
    extractDominantColor: vi.fn(async () => "#112233"),
    createBlurPlaceholder: vi.fn(async () => "data:image/webp;base64,UklGRg=="),
    AVATAR_MAX_PX: 512,
}));
vi.mock("../../../../lib/utils/api", () => ({
    userFetch: (...a: unknown[]) => mockUserFetch(...a),
    readApiError: async (_r: Response, f: string) => f,
}));

const UploadPage = (await import("../page")).default;
const exifModule = await import("../../../../lib/utils/exif");

/** `/upload/save` に送った本文（全部） */
function savedBodies(): Record<string, unknown>[] {
    return mockUserFetch.mock.calls
        .filter((c) => c[0] === "/upload/save")
        .map((c) => JSON.parse((c[1] as { body: string }).body));
}

/** presign は呼ばれた順に別のキーを返す（同じキーだと重複で落ちる） */
let presignSeq = 0;

beforeEach(() => {
    q.search = "";
    presignSeq = 0;
    mockShowToast.mockReset();
    mockUserFetch.mockReset().mockImplementation((url: string) => {
        if (url === "/user/photos?kind=all") return Promise.resolve({ ok: true, json: async () => [] });
        if (url === "/upload/presigned-url") {
            const n = presignSeq++;
            return Promise.resolve({
                ok: true,
                json: async () => ({
                    presignedUrl: "https://s3/put",
                    publicUrl: `https://cdn/uploads/me/p${n}.jpg`,
                    key: `uploads/me/p${n}.jpg`,
                }),
            });
        }
        return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
    });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200 })));
});

/** N 枚選ぶ */
async function pick(container: HTMLElement, n: number) {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(input, Array.from({ length: n },
        (_, i) => new File(["x"], `p${i}.jpg`, { type: "image/jpeg" })));
    await screen.findByRole("button", { name: /投稿する/ });
}

const groupBox = () => screen.queryByRole("switch", { name: /1件の投稿にまとめる/ });

async function publish() {
    const btn = await screen.findByRole("button", { name: /投稿する/ });
    await waitFor(() => expect(btn).not.toBeDisabled());
    await userEvent.click(btn);
    await waitFor(() => expect(savedBodies().length, "保存に届いていない").toBeGreaterThan(0));
}

describe("1件の投稿にまとめる", () => {
    it("1枚しか無いときは、まとめる指定を出さない（押せる物を増やさない）", async () => {
        const { container } = render(<UploadPage />);
        await pick(container, 1);
        expect(groupBox()).toBeNull();
    });

    it("2枚以上あれば出る。既定はオフ", async () => {
        const { container } = render(<UploadPage />);
        await pick(container, 2);
        expect(groupBox()).not.toBeNull();
        expect(groupBox()).not.toBeChecked();
    });

    it("🔴 既定（オフ）は今までどおり、1枚ずつ別々の投稿になる", async () => {
        const { container } = render(<UploadPage />);
        await pick(container, 3);
        await publish();
        await waitFor(() => expect(savedBodies()).toHaveLength(3));
        for (const b of savedBodies()) expect("extraImages" in b, "まとめていないのに載せている").toBe(false);
    });

    it("🔴 オンなら、保存は1回。1枚目が表紙で残りが extraImages", async () => {
        const { container } = render(<UploadPage />);
        await pick(container, 3);
        await userEvent.click(groupBox()!);
        await publish();
        await waitFor(() => expect(savedBodies()).toHaveLength(1));
        const b = savedBodies()[0];
        expect(b.publicUrl, "1枚目が表紙になっていない").toBe("https://cdn/uploads/me/p0.jpg");
        expect(b.key).toBe("uploads/me/p0.jpg");
        expect((b.extraImages as Array<{ src: string }>).map((i) => i.src)).toEqual([
            "https://cdn/uploads/me/p1.jpg",
            "https://cdn/uploads/me/p2.jpg",
        ]);
    });

    it("2枚目以降にも鍵・代表色・ぼかしを載せる（1枚目だけ blur-up しない）", async () => {
        const { container } = render(<UploadPage />);
        await pick(container, 2);
        await userEvent.click(groupBox()!);
        await publish();
        const extra = (savedBodies()[0].extraImages as Array<Record<string, unknown>>)[0];
        expect(extra.key).toBe("uploads/me/p1.jpg");
        expect(extra.dominantColor).toBe("#112233");
        expect(extra.blurDataURL).toBe("data:image/webp;base64,UklGRg==");
    });

    it(`🔴 ${PHOTO_IMAGES_MAX}枚を超えたら、まとめられないと言って押させない`, async () => {
        const { container } = render(<UploadPage />);
        await pick(container, PHOTO_IMAGES_MAX + 1);
        expect(groupBox()).toBeDisabled();
        expect(screen.getByText(new RegExp(`${PHOTO_IMAGES_MAX}枚までです`))).toBeTruthy();
    });

    it(`🔴 上限を超えていたら、指定が残っていても1枚ずつにする（黙って${PHOTO_IMAGES_MAX}枚に切らない）`, async () => {
        const { container } = render(<UploadPage />);
        // 2枚のうちに押してから、上限を超えるまで足す
        await pick(container, 2);
        await userEvent.click(groupBox()!);
        const input = container.querySelector('input[type="file"]') as HTMLInputElement;
        await userEvent.upload(input, Array.from({ length: PHOTO_IMAGES_MAX },
            (_, i) => new File(["x"], `more${i}.jpg`, { type: "image/jpeg" })));
        await publish();
        // まとめず1枚ずつ＝保存の回数が枚数ぶん
        await waitFor(() => expect(savedBodies().length).toBe(PHOTO_IMAGES_MAX + 2));
    });

    // 🔴 **半端な枚数で1件できると「やめた」のに投稿が世に出る。**
    // 上げ終わったぶんは控えてあるので、押し直せば使い回せる
    it("🔴 途中でやめたら、まとめた保存をしない", async () => {
        // 2枚目の PUT が返らない回線。1枚目は S3 に上がっている
        let puts = 0;
        vi.stubGlobal("fetch", vi.fn((_u: string, init?: { signal?: AbortSignal }) => {
            if (puts++ === 0) return Promise.resolve({ ok: true, status: 200 });
            return new Promise((_res, reject) => {
                if (init?.signal?.aborted) reject(new DOMException("cancelled", "AbortError"));
                init?.signal?.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")));
            });
        }));
        const { container } = render(<UploadPage />);
        await pick(container, 3);
        await userEvent.click(groupBox()!);
        const btn = await screen.findByRole("button", { name: /投稿する/ });
        await waitFor(() => expect(btn).not.toBeDisabled());
        await userEvent.click(btn);

        await userEvent.click(await screen.findByRole("button", { name: "やめる" }));
        await waitFor(() => expect(screen.getByRole("button", { name: /投稿する/ })).not.toBeDisabled());
        expect(savedBodies(), "やめたのに投稿が1件できている").toHaveLength(0);
        // 保存の要求を出していないので、「保存されているかも」とは言わない
        const infos = mockShowToast.mock.calls.map((c) => String(c[0]));
        expect(infos).toContain("送るのをやめました");
        expect(screen.queryByTestId("upload-save-in-doubt")).toBeNull();
    });

    // 🔴 2026-12-10 点検。やめた回、上げ終わった1枚目が「アップロード中」のまま
    // 固まり（外せない・数えない）、押し直すと**表紙が2枚目になって1枚目が黙って抜けた**
    it("🔴 途中でやめてから押し直すと、全部の写真で1件になり、表紙は1枚目のまま", async () => {
        let puts = 0;
        let hang = true;
        vi.stubGlobal("fetch", vi.fn((u: string, init?: { signal?: AbortSignal }) => {
            if (u !== "https://s3/put") return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
            if (init?.signal?.aborted) return Promise.reject(new DOMException("cancelled", "AbortError"));
            if (puts++ === 0 || !hang) return Promise.resolve({ ok: true, status: 200 });
            return new Promise((_res, reject) => {
                init?.signal?.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")));
            });
        }));
        const { container } = render(<UploadPage />);
        await pick(container, 3);
        await userEvent.click(groupBox()!);
        const btn = await screen.findByRole("button", { name: /投稿する/ });
        await waitFor(() => expect(btn).not.toBeDisabled());
        await userEvent.click(btn);
        await userEvent.click(await screen.findByRole("button", { name: "やめる" }));
        await waitFor(() => expect(screen.getByRole("button", { name: /投稿する/ })).not.toBeDisabled());
        // 1枚目は外せる（固まっていない）
        await userEvent.click(screen.getByRole("button", { name: "1枚目を選ぶ" }));
        expect(screen.getByRole("button", { name: "この写真を外す" }), "1枚目が「送信中」のまま固まっている").not.toBeDisabled();

        hang = false;
        await publish();
        await waitFor(() => expect(savedBodies()).toHaveLength(1));
        const b = savedBodies()[0];
        expect(b.key, "表紙が1枚目でない（1枚目が投稿から抜けた）").toBe("uploads/me/p0.jpg");
        expect((b.extraImages as unknown[]).length, "3枚のうち抜けた写真がある").toBe(2);
    });

    it("別々の投稿で2枚目だけ落ちたら、その写真を大きく出し、知らせの所まで戻す", async () => {
        let puts = 0;
        vi.stubGlobal("fetch", vi.fn(async (url: string) =>
            url === "https://s3/put" && ++puts === 2 ? { ok: false, status: 403 } : { ok: true, status: 200, json: async () => ({}) }));
        // 「投稿する」は貼り付いているので、頁の下で押すと、頭に出る知らせが画面の外になる
        const scrolled: Element[] = [];
        const spy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) { scrolled.push(this); });
        const { container } = render(<UploadPage />);
        await pick(container, 3);
        await publish();
        const report = await screen.findByTestId("upload-report");
        expect(report).toHaveTextContent("3件のうち1件を投稿できませんでした");
        expect(screen.getByText("3枚中 2枚目")).toBeInTheDocument();
        await waitFor(() => expect(scrolled.some((el) => el.contains(report)), "知らせが見える所まで戻していない").toBe(true));
        spy.mockRestore();
    });

    // 表紙を外して押し直すと2件目ができうるので、「送れなかった写真を外して」と勧めない
    it("まとめた保存の途中で通信が切れたら、通ったか分からないことを言い、外すことを勧めない", async () => {
        const ok = mockUserFetch.getMockImplementation()!;
        mockUserFetch.mockImplementation((url: string) =>
            url === "/upload/save" ? Promise.reject(new TypeError("Failed to fetch")) : ok(url));
        const { container } = render(<UploadPage />);
        await pick(container, 3);
        await userEvent.click(groupBox()!);
        await publish();
        const report = await screen.findByTestId("upload-report");
        expect(report).toHaveTextContent("投稿できたか確かめられませんでした");
        expect(report).not.toHaveTextContent(/まだ投稿していません|送れなかった写真を外して/);
    });

    // 🔴 2026-12-10 点検（ブラウザで再現）。1枚目が落ちると2枚目が表紙になり、
    // **1枚目に書いた題を捨てて**残りだけで公開していた。押し直すと残りの1枚が
    // 別の投稿になり、2件に割れた
    it("🔴 1枚でも上げられなかったら投稿せず、押し直すと書いた題のまま全部で1件になる", async () => {
        let puts = 0;
        let failFirst = true;
        vi.stubGlobal("fetch", vi.fn(async (url: string) => {
            // 画面は S3 への PUT 以外にも fetch を使うので、PUT だけを数える
            if (url !== "https://s3/put") return { ok: true, status: 200, json: async () => ({}) };
            const n = puts++;
            if (failFirst && n === 0) return { ok: false, status: 403 };   // 1枚目の PUT だけ落ちる
            return { ok: true, status: 200 };
        }));
        const { container } = render(<UploadPage />);
        await pick(container, 3);
        await userEvent.click(groupBox()!);
        await userEvent.type(screen.getByLabelText(/枚目のタイトル（任意）/), "1枚目に書いた題");
        const btn = await screen.findByRole("button", { name: /投稿する/ });
        await waitFor(() => expect(btn).not.toBeDisabled());
        await userEvent.click(btn);
        await waitFor(() => expect(
            screen.queryByTestId("upload-report")?.textContent ?? "",
        ).toContain("まだ投稿していません"));
        // 落ちた写真を大きく出し、小さい写真の下に「失敗」と「済み」を分けて出す
        expect(screen.getByText("3枚中 1枚目")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "1枚目を選ぶ" })).toHaveAccessibleDescription("失敗");
        expect(screen.getByRole("button", { name: "2枚目を選ぶ" }), "送り終えた写真まで失敗に見える").toHaveAccessibleDescription("済み");
        expect(savedBodies(), "1枚落ちたのに、残りだけで投稿した").toHaveLength(0);

        failFirst = false;
        await publish();
        await waitFor(() => expect(savedBodies()).toHaveLength(1));
        const b = savedBodies()[0];
        expect(b.title, "1枚目に書いた題が載っていない").toBe("1枚目に書いた題");
        expect((b.extraImages as unknown[]).length, "全部で1件になっていない").toBe(2);
        // 上がった2・3枚目は使い回す（上げ直さない）
        expect((b.extraImages as Array<{ key: string }>).map((i) => i.key)).toEqual(["uploads/me/p1.jpg", "uploads/me/p2.jpg"]);
    });

    // 2026-12-10（確かめ役の指摘）。表紙が毎回落ちる写真だと、案内どおり「外してから
    // 投稿」すると表紙が2枚目に替わり、1枚目に書いた題と説明が黙って消えていた
    it("🔴 まとめる回に表紙を外したら、書いた題と説明は次の表紙へ移る", async () => {
        const { container } = render(<UploadPage />);
        await pick(container, 3);
        await userEvent.click(groupBox()!);
        await userEvent.type(screen.getByLabelText(/枚目のタイトル（任意）/), "残したい題");
        await userEvent.type(screen.getByLabelText(/枚目の説明（任意）/), "残したい説明");
        await userEvent.click(await screen.findByRole("button", { name: "1枚目を選ぶ" }));
        await userEvent.click(screen.getByRole("button", { name: "この写真を外す" }));
        await publish();
        await waitFor(() => expect(savedBodies()).toHaveLength(1));
        expect(savedBodies()[0].title, "表紙を外したら題が消えた").toBe("残したい題");
        expect(savedBodies()[0].description).toBe("残したい説明");
    });

    // 0d8be425 のレビュー（再現済み）。上限超えで実際はまとめない回にも引き継いでいて、
    // 1枚目のために書いた題が、2枚目の単独投稿に黙って付いた
    it("🔴 上限超えでまとめない回は、外した写真の題を別の写真へ移さない", async () => {
        const { container } = render(<UploadPage />);
        await pick(container, 2);
        await userEvent.click(groupBox()!);
        const input = container.querySelector('input[type="file"]') as HTMLInputElement;
        // 上限+1枚（外すとちょうど上限になり、まとめた1件に戻る——外す**前**で数えないと捕まえられない境界）
        await userEvent.upload(input, Array.from({ length: PHOTO_IMAGES_MAX - 1 },
            (_, i) => new File(["x"], `more${i}.jpg`, { type: "image/jpeg" })));
        await userEvent.click(screen.getByRole("button", { name: "1枚目を選ぶ" }));
        await userEvent.type(screen.getByLabelText(/枚目のタイトル（任意）/), "1枚目だけの題");
        await userEvent.click(await screen.findByRole("button", { name: "1枚目を選ぶ" }));
        await userEvent.click(screen.getByRole("button", { name: "この写真を外す" }));
        await publish();
        await waitFor(() => expect(savedBodies().length).toBeGreaterThan(0));
        expect(savedBodies().map((b) => b.title), "外した写真の題が別の投稿に付いた").not.toContain("1枚目だけの題");
    });

    it("🔴 2枚まとめて表紙を外したら、残った1枚の投稿に書いた題が付く（境界: まとめていたのは2枚）", async () => {
        const { container } = render(<UploadPage />);
        await pick(container, 2);
        await userEvent.click(groupBox()!);
        await userEvent.type(screen.getByLabelText(/枚目のタイトル（任意）/), "2枚のときの題");
        await userEvent.click(await screen.findByRole("button", { name: "1枚目を選ぶ" }));
        await userEvent.click(screen.getByRole("button", { name: "この写真を外す" }));
        await publish();
        await waitFor(() => expect(savedBodies()).toHaveLength(1));
        expect(savedBodies()[0].title).toBe("2枚のときの題");
    });

    it("🔴 次の表紙に自分の題があれば上書きせず、空いている説明にだけ移す", async () => {
        const { container } = render(<UploadPage />);
        await pick(container, 3);
        // まとめる前に、2枚目に自分の題を書いておく
        await userEvent.click(screen.getByRole("button", { name: "2枚目を選ぶ" }));
        await userEvent.type(screen.getByLabelText(/枚目のタイトル（任意）/), "2枚目の題");
        await userEvent.click(groupBox()!);
        // まとめた欄（表紙＝1枚目）に書く
        await userEvent.type(screen.getByLabelText(/枚目のタイトル（任意）/), "表紙の題");
        await userEvent.type(screen.getByLabelText(/枚目の説明（任意）/), "表紙の説明");
        await userEvent.click(await screen.findByRole("button", { name: "1枚目を選ぶ" }));
        await userEvent.click(screen.getByRole("button", { name: "この写真を外す" }));
        await publish();
        await waitFor(() => expect(savedBodies()).toHaveLength(1));
        expect(savedBodies()[0].title, "2枚目が自分で書いた題を上書きした").toBe("2枚目の題");
        expect(savedBodies()[0].description, "空いていた説明に移っていない").toBe("表紙の説明");
    });

    // 🔴 投稿が1件なら、枠（1000枚）も1件ぶんしか減らない。枚数ぶん引くと
    // 「あと N 枚」が実際より少なく出て、まだ上げられるのに諦めさせる
    it("🔴 まとめた回は、残り枚数が1件ぶんしか減らない", async () => {
        const { container } = render(<UploadPage />);
        await pick(container, 3);
        await userEvent.click(groupBox()!);
        await publish();
        await waitFor(() => expect(
            screen.getByText(new RegExp(`あと${PHOTO_LIMIT_PER_USER - 1}枚`)),
            "枚数ぶん引いている（投稿は1件しかできていない）",
        ).toBeTruthy());
    });

    it("まとめた回のトーストは「1件の投稿」と言う（枠も1件しか減らない）", async () => {
        const { container } = render(<UploadPage />);
        await pick(container, 2);
        await userEvent.click(groupBox()!);
        await publish();
        await waitFor(() => expect(
            mockShowToast.mock.calls.some(([m]) => typeof m === "string" && m.includes("1件の投稿")),
            "「N件を投稿しました」だと N 件できたように読める",
        ).toBe(true));
    });
});

// **まとめた保存の最中に「やめる」を押したら、失敗ではなく「やめた」。**
// 以前は全部を「エラー」にし、「2 件失敗しました」まで出していた。
// 押し直しは同じ表紙の鍵で送るので、サーバーが保存済みなら重複にならない
describe("まとめた保存の最中にやめる", () => {
    it("失敗扱いにせず「待ち」に戻し、押し直すと同じ表紙の鍵で送る", async () => {
        let hold = true;
        mockUserFetch.mockImplementation((url: string, init?: RequestInit) => {
            if (url === "/user/photos?kind=all") return Promise.resolve({ ok: true, json: async () => [] });
            if (url === "/upload/presigned-url") {
                const n = presignSeq++;
                return Promise.resolve({
                    ok: true,
                    json: async () => ({ presignedUrl: "https://s3/put", publicUrl: `https://cdn/uploads/me/p${n}.jpg`, key: `uploads/me/p${n}.jpg` }),
                });
            }
            if (url === "/upload/save" && hold) {
                return new Promise((_res, rej) => {
                    init?.signal?.addEventListener("abort", () => rej(new DOMException("cancelled", "AbortError")));
                });
            }
            return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
        });
        const { container } = render(<UploadPage />);
        await pick(container, 2);
        await userEvent.click(groupBox()!);
        await publish();
        await userEvent.click(await screen.findByRole("button", { name: "やめる" }));
        await waitFor(() => expect(screen.queryByRole("button", { name: /^(やめる|止めています…)$/ })).toBeNull());

        const calls = mockShowToast.mock.calls.map((c) => [String(c[0]), c[1]]);
        expect(calls.filter(([, kind]) => kind === "error"), "やめただけなのに失敗と言っている").toEqual([]);
        // 保存の要求は送ったあとなので、通っているかもしれないことを言う
        expect(screen.getByTestId("upload-save-in-doubt").textContent, "保存の途中だったことを言っていない").toContain("保存の途中でやめました");
        // 「エラー」の印（失敗した写真の文）が出ていない
        expect(screen.queryByText(/保存できませんでした|失敗/)).toBeNull();

        // 押し直すと、同じ表紙の鍵で1回だけ送る（S3 へ上げ直さない）
        hold = false;
        const presignBefore = presignSeq;
        await userEvent.click(await screen.findByRole("button", { name: /投稿する/ }));
        await waitFor(() => expect(savedBodies()).toHaveLength(2));
        expect(savedBodies()[1].key).toBe(savedBodies()[0].key);
        expect(presignSeq, "上げ直している").toBe(presignBefore);
    });
});

describe("まとめた保存の要求を出す前にやめる", () => {
    // 表紙の撮影情報を読んでいる間（`signal` を見ない待ち）にやめた回。
    // 要求は出ていないので、送らず、「保存されているかも」とも言わない
    it("保存を送らず、普通の「やめました」を出す", async () => {
        // 1枚ずつの読み取り（2回）は通し、表紙の読み取り（3回目）で止める
        let release: (() => void) | null = null;
        let n = 0;
        vi.mocked(exifModule.extractCameraExif).mockImplementation(async () => {
            if (++n === 3) await new Promise<void>((r) => { release = r; });
            return {};
        });
        try {
            const { container } = render(<UploadPage />);
            await pick(container, 2);
            await userEvent.click(groupBox()!);
            const btn = await screen.findByRole("button", { name: /投稿する/ });
            await waitFor(() => expect(btn).not.toBeDisabled());
            await userEvent.click(btn);
            await waitFor(() => expect(release).not.toBeNull());
            // 止まっているのが**表紙の段階**であること（2枚とも S3 に上がり終えている）。
            // 呼び出しの回数で決め打ちしているので、前提が崩れたらここで落とす
            expect(mockUserFetch.mock.calls.filter((c) => c[0] === "/upload/presigned-url")).toHaveLength(2);
            expect(vi.mocked(globalThis.fetch).mock.calls.filter((c) => c[0] === "https://s3/put")).toHaveLength(2);
            await userEvent.click(screen.getByRole("button", { name: "やめる" }));
            release!();
            await waitFor(() => expect(screen.queryByRole("button", { name: /^(やめる|止めています…)$/ })).toBeNull());
            expect(savedBodies(), "やめたのに保存を送っている").toHaveLength(0);
            const infos = mockShowToast.mock.calls.map((c) => String(c[0]));
            expect(infos).toContain("送るのをやめました");
            expect(screen.queryByTestId("upload-save-in-doubt")).toBeNull();
        } finally {
            vi.mocked(exifModule.extractCameraExif).mockImplementation(async () => ({}));
        }
    });
});

describe("まとめた保存が 5xx を返し、その本文を読む間にやめる", () => {
    // 5xx は「届いたか分からない」（504 でも保存が通っていることがある）
    it("「保存されているかも」と言う", async () => {
        let releaseBody: (() => void) | null = null;
        mockUserFetch.mockImplementation((url: string) => {
            if (url === "/user/photos?kind=all") return Promise.resolve({ ok: true, json: async () => [] });
            if (url === "/upload/presigned-url") {
                const n = presignSeq++;
                return Promise.resolve({
                    ok: true,
                    json: async () => ({ presignedUrl: "https://s3/put", publicUrl: `https://cdn/uploads/me/p${n}.jpg`, key: `uploads/me/p${n}.jpg` }),
                });
            }
            if (url === "/upload/save") {
                return Promise.resolve({ ok: false, status: 504, json: async () => ({}) });
            }
            return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
        });
        const api = await import("../../../../lib/utils/api");
        const spy = vi.spyOn(api, "readApiError").mockImplementation(() => new Promise<string>((r) => { releaseBody = () => r("x"); }));
        try {
            const { container } = render(<UploadPage />);
            await pick(container, 2);
            await userEvent.click(groupBox()!);
            await publish();
            await waitFor(() => expect(releaseBody).not.toBeNull());
            await userEvent.click(screen.getByRole("button", { name: "やめる" }));
            releaseBody!();
            await waitFor(() => expect(screen.queryByRole("button", { name: /^(やめる|止めています…)$/ })).toBeNull());
            expect(screen.getByTestId("upload-save-in-doubt").textContent).toContain("保存の途中でやめました");
        } finally {
            spy.mockRestore();
        }
    });
});

describe("まとめた保存が 4xx を返し、その本文を読む間にやめる", () => {
    // 4xx は「断られた」と分かる＝保存されていないので、確かめに行かせない
    it("普通の「やめました」を出す", async () => {
        let releaseBody: (() => void) | null = null;
        mockUserFetch.mockImplementation((url: string) => {
            if (url === "/user/photos?kind=all") return Promise.resolve({ ok: true, json: async () => [] });
            if (url === "/upload/presigned-url") {
                const n = presignSeq++;
                return Promise.resolve({
                    ok: true,
                    json: async () => ({ presignedUrl: "https://s3/put", publicUrl: `https://cdn/uploads/me/p${n}.jpg`, key: `uploads/me/p${n}.jpg` }),
                });
            }
            if (url === "/upload/save") {
                return Promise.resolve({ ok: false, status: 400, json: async () => ({}) });
            }
            return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
        });
        const api = await import("../../../../lib/utils/api");
        const spy = vi.spyOn(api, "readApiError").mockImplementation(() => new Promise<string>((r) => { releaseBody = () => r("x"); }));
        try {
            const { container } = render(<UploadPage />);
            await pick(container, 2);
            await userEvent.click(groupBox()!);
            await publish();
            await waitFor(() => expect(releaseBody).not.toBeNull());
            await userEvent.click(screen.getByRole("button", { name: "やめる" }));
            releaseBody!();
            await waitFor(() => expect(screen.queryByRole("button", { name: /^(やめる|止めています…)$/ })).toBeNull());
            const infos = mockShowToast.mock.calls.map((c) => String(c[0]));
            expect(infos.some((m) => m.startsWith("保存の途中でやめました")), infos.join(" / ")).toBe(false);
            expect(infos).toContain("送るのをやめました");
        } finally {
            spy.mockRestore();
        }
    });
});
