import React from "react";
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * 🔴 **中身が同じなら、反映のたびに頁を書き直さない**（2026-11-29 判断・owner「変更があった箇所だけデプロイ」
 * 「料金を抑えるため精密さにこだわる」）。
 *
 * run 46221557838 の前後で本番の頁を取り比べると、同じ日の2回目の反映でも HTML と txt が 14,461 件書き直されていた。
 * 中身は同じで、変わっていたのは RSC の行の番号と並びだけ。原因は `loadAllPhotos()` が呼ばれるたびに
 * `await readFile` で読み直していたこと: Next は `generateMetadata` と本文を並べて流すので、**読み終わる順**で
 * 行の番号が揺れる。ここでは Next の流し方を写して（並べて走らせ、終わった順に行を足す）、
 *
 *   - 読み込みを遅らせる・順を入れ替えても、同じ入力ならバイト単位で同じになること
 *   - 同じ月の別の日にビルドしても同じになること（新月の起点・`lib/utils/spotSky.ts`）
 *   - 本当に中身が変わったとき（写真が増えた・noindex が変わった）は変わること（上げ漏れを作らない）
 *
 * を見る。写真は本物の読み込み（`lib/server/photos.ts`）を通す。置き場だけ試験用の場所に替える
 */

/** 読み込みの遅れ（ms）。呼ばれた順に使う。前の形（`await readFile`）に戻すと、ここで終わる順が入れ替わる */
const io = vi.hoisted(() => ({ delays: [] as number[], calls: 0 }));
vi.mock("fs/promises", async (orig) => {
    const real = await orig<typeof import("fs/promises")>();
    const readFile = (async (...args: Parameters<typeof real.readFile>) => {
        const d = io.delays[io.calls++ % Math.max(io.delays.length, 1)] ?? 0;
        if (d > 0) await new Promise((r) => setTimeout(r, d));
        return real.readFile(...args);
    }) as typeof real.readFile;
    return { ...real, default: { ...real, readFile }, readFile };
});
// ビルドの時（サーバーの描画）はログインの状態がまだ分からない（`loading: true`）。本番の HTML と同じ形で描く
vi.mock("@/app/auth/context", () => ({ useAuth: () => ({ isAuthenticated: false, loading: true }) }));
vi.mock("@/app/i18n/context", () => ({ useLocale: () => ({ locale: "ja", labels: {} }) }));
vi.mock("@/lib/utils/api", () => ({ userFetch: vi.fn(), publicFetch: vi.fn() }));
vi.mock("next/navigation", () => ({
    notFound: () => { throw new Error("notFound"); },
    useRouter: () => ({ push: () => {}, replace: () => {}, back: () => {}, prefetch: () => {} }),
    usePathname: () => "/",
    useSearchParams: () => new URLSearchParams(),
}));

import type { Photo } from "@/lib/data/photos";
import { SPOTS } from "@/lib/data/spots";
import { visibleSpots, isPublished } from "@/lib/utils/spotGuide";
import { ToastProvider } from "@/lib/hooks/useToast";
import { resetPhotosCache } from "@/lib/server/photos";
import { spotPageIndexable } from "@/lib/server/spotPagePhotos";
import { spotSky } from "@/lib/utils/spotSky";
import SpotGuidePage from "@/app/components/SpotGuidePage";
import * as spotRoute from "@/app/spots/[slug]/page";
import * as photoRoute from "@/app/photo/[id]/page";
import * as userRoute from "@/app/users/[id]/page";

const REAL = JSON.parse(readFileSync(path.join(__dirname, "..", "data", "photos.json"), "utf-8")) as Photo[];

let dir = "";
const write = (photos: readonly Photo[]) => {
    writeFileSync(path.join(dir, "app", "data", "photos.json"), JSON.stringify(photos));
    // 控えの鍵（更新時刻と大きさ）が同じミリ秒で同じ大きさになっても、読み直させる
    resetPhotosCache();
};

beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "stable-html-"));
    mkdirSync(path.join(dir, "app", "data"), { recursive: true });
});
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    write(REAL);
    io.delays = [];
    io.calls = 0;
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

/** Next の流し方を写す: メタ情報と本文を並べて走らせ、**終わった順**に行を足す */
async function stream(parts: Array<() => Promise<string>>): Promise<string> {
    const rows: string[] = [];
    await Promise.all(parts.map((run) => run().then((s) => { rows.push(s); })));
    return rows.map((r, i) => `${i}:${r}`).join("\n");
}

const json = (v: unknown) => JSON.stringify(v);

/** 公開中で座標があり、利用者の写真が結ばれている観光スポット（写真の増減で頁が変わるもの） */
function pickSpot() {
    const spot = visibleSpots(SPOTS).find((s) => isPublished(s) && s.coords && spotSky(s.coords, s.region?.country, s.timeZone));
    if (!spot) throw new Error("座標のある公開スポットが無い（この見張りが空回りする）");
    return spot;
}

/** 検索の質の基準に届かない公開スポット。利用者の写真が結ばれると noindex が外れる（`spotPageIndexable`） */
function pickBareSpot() {
    const spot = visibleSpots(SPOTS).find((s) => isPublished(s) && s.coords && !spotPageIndexable(s, []));
    if (!spot) throw new Error("質の基準に届かない公開スポットが無い（noindex の見張りが空回りする）");
    return spot;
}

async function spotPage(slug: string): Promise<string> {
    const params = () => Promise.resolve({ slug });
    return stream([
        async () => json(await spotRoute.generateMetadata({ params: params() })),
        async () => renderToStaticMarkup(<ToastProvider>{await SpotGuidePage({ slug })}</ToastProvider>),
    ]);
}

async function photoPage(id: string): Promise<string> {
    const params = () => Promise.resolve({ id });
    return stream([
        async () => json(await photoRoute.generateMetadata({ params: params() })),
        // 本文は画面の部品に渡す値（＝RSC で頁に埋まるもの）をそのまま並べる
        async () => json(((await photoRoute.default({ params: params() })) as React.ReactElement).props),
    ]);
}

async function userPage(id: string): Promise<string> {
    const params = () => Promise.resolve({ id });
    return stream([
        async () => json(await userRoute.generateMetadata({ params: params() })),
        // 部品は描かず、木をそのまま並べる（渡す値と構造化データが RSC で頁に埋まる）
        async () => json(await userRoute.default({ params: params() })),
    ]);
}

const photo = (id: string, extra: Partial<Photo> = {}): Photo => ({
    id, src: `https://cdn.example.com/uploads/${id}.jpg`, title: { ja: `試験の写真 ${id}` },
    published: true, createdAt: "2026-11-01T00:00:00.000Z", userId: "u-test", displayName: "試験",
    ...extra,
} as Photo);

describe("同じ入力なら、頁はバイト単位で同じ", () => {
    it("🔴 スポットの頁: 読み込みを遅らせて終わる順を入れ替えても同じ", async () => {
        const { slug } = pickSpot();
        io.delays = [];
        const plain = await spotPage(slug);
        // メタ情報の読み込みを遅く・本文を速く
        resetPhotosCache(); io.calls = 0; io.delays = [30, 0];
        const metaSlow = await spotPage(slug);
        // 逆
        resetPhotosCache(); io.calls = 0; io.delays = [0, 30];
        const bodySlow = await spotPage(slug);
        expect(metaSlow).toBe(plain);
        expect(bodySlow).toBe(plain);
        expect(plain).toContain("spot-night-sky");
    });

    it("🔴 写真の頁: 読み込みを遅らせて終わる順を入れ替えても同じ", async () => {
        const id = REAL.find((p) => p.published !== false)!.id;
        const plain = await photoPage(id);
        resetPhotosCache(); io.calls = 0; io.delays = [30, 0, 0];
        const metaSlow = await photoPage(id);
        resetPhotosCache(); io.calls = 0; io.delays = [0, 30, 30];
        const bodySlow = await photoPage(id);
        expect(metaSlow).toBe(plain);
        expect(bodySlow).toBe(plain);
    });

    it("🔴 投稿者の頁: 読み込みを遅らせて終わる順を入れ替えても同じ（前はこの頁だけ別の読み込みを持っていた）", async () => {
        const id = REAL.find((p) => p.published !== false && p.userId)!.userId!;
        const plain = await userPage(id);
        resetPhotosCache(); io.calls = 0; io.delays = [30, 0];
        const metaSlow = await userPage(id);
        resetPhotosCache(); io.calls = 0; io.delays = [0, 30];
        const bodySlow = await userPage(id);
        expect(metaSlow).toBe(plain);
        expect(bodySlow).toBe(plain);
    });

    it("🔴 同じ月の別の日にビルドしても、スポットの頁は同じ（新月の起点が月の初め）", async () => {
        const { slug } = pickSpot();
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date("2026-11-01T03:00:00Z"));
        const first = await spotPage(slug);
        vi.setSystemTime(new Date("2026-11-27T03:00:00Z"));
        const later = await spotPage(slug);
        expect(later).toBe(first);
        // 月が変われば新月の部分が変わる
        vi.setSystemTime(new Date("2026-12-02T03:00:00Z"));
        const next = await spotPage(slug);
        expect(next).not.toBe(first);
        expect(next).toContain("12月からの新月");
    });

});

describe("中身が変わったら、頁も変わる（上げ漏れを作らない）", () => {
    it("写真が増えたら、その写真の頁が建ち、前の写真の頁の「関連」も変わりうる", async () => {
        const id = REAL.find((p) => p.published !== false)!.id;
        const before = await photoPage(id);
        const added = photo("zz-added", { userId: REAL.find((p) => p.id === id)!.userId, location: REAL.find((p) => p.id === id)!.location });
        write([...REAL, added]);
        const after = await photoPage(id);
        expect(after).not.toBe(before);
        expect(after).toContain("zz-added");
        expect(await photoPage("zz-added")).toContain("試験の写真 zz-added");
    });

    it("写真が結ばれたら、写真の無かったスポットの noindex が外れ、本文も変わる", async () => {
        const spot = pickBareSpot();
        write([]);
        const bare = await spotPage(spot.slug);
        expect(bare).toContain('"index":false');
        write([photo("zz-linked", { spotId: spot.spotId, location: spot.name })]);
        const linked = await spotPage(spot.slug);
        expect(linked).not.toBe(bare);
        expect(linked).not.toContain('"index":false');
        expect(linked).toContain("zz-linked");
    });
});
