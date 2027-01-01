import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ userId: null as string | null, loading: false }));
const send = vi.hoisted(() => vi.fn());
vi.mock("@/app/auth/context", () => ({ useAuth: () => auth }));
vi.mock("@/lib/utils/photoView", () => ({ WATCH_MS: 1_000, sendPhotoView: send }));
const { useCountPhotoView } = await import("../useCountPhotoView");

beforeEach(() => { vi.useFakeTimers(); send.mockReset(); Object.assign(auth, { userId: null, loading: false }); });
afterEach(() => vi.useRealTimers());
const A = { id: "a", userId: "owner" }, B = { id: "b", userId: "owner" };

describe("useCountPhotoView", () => {
    it("1秒開いていた写真だけ送る。送って通り過ぎた写真と、写真の無い回は送らない", () => {
        const h = renderHook(({ p }) => useCountPhotoView(p), { initialProps: { p: A as typeof A | null } });
        vi.advanceTimersByTime(900);
        h.rerender({ p: B });
        vi.advanceTimersByTime(1_000);
        h.rerender({ p: null });
        vi.advanceTimersByTime(5_000);
        expect(send.mock.calls).toEqual([["b", null]]);
    });

    it("自分の写真は数えない。ログインを確かめている間も送らない", () => {
        auth.loading = true;
        const h = renderHook(() => useCountPhotoView(A));
        vi.advanceTimersByTime(5_000);
        Object.assign(auth, { userId: "owner", loading: false });
        h.rerender();
        vi.advanceTimersByTime(5_000);
        expect(send).not.toHaveBeenCalled();
    });
});
