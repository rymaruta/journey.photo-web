import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
    currentPlace, forgetCameBack, handToNextPage, readReturnState, resetReturnStateForTest, takeCameBack, writeReturnState,
} from "../returnState";

/** 「戻る」「進む」。リンクを押した移動（`pushState`）では `popstate` は来ない */
const pop = () => window.dispatchEvent(new PopStateEvent("popstate"));
const openedAs = (type: string, path: string) => vi.spyOn(performance, "getEntriesByType")
    .mockReturnValue([{ type, name: `${window.location.origin}${path}` }] as unknown as PerformanceEntryList);

beforeEach(() => {
    window.history.replaceState(null, "", "/map");
    window.sessionStorage.clear();
    resetReturnStateForTest();
});
afterEach(() => { vi.restoreAllMocks(); });

describe("戻って着いたか（サイトの中の移動）", () => {
    it("`popstate` で着いた頁だけ真。1回使ったら終わり", () => {
        pop();
        expect(takeCameBack()).toBe(true);
        expect(takeCameBack(), "同じ「戻る」を2回数えている").toBe(false);
    });

    it("リンクで開いた頁は偽", () => {
        expect(takeCameBack()).toBe(false);
    });

    it("別の頁へ戻ったあとにリンクで開いた頁は偽", () => {
        window.history.replaceState(null, "", "/spots/takaya");
        pop();
        window.history.replaceState(null, "", "/map");
        expect(takeCameBack()).toBe(false);
    });

    it("`?` の後ろまで見る（人のページは /users?id= が人ごとに違う）", () => {
        window.history.replaceState(null, "", "/users?id=a");
        pop();
        window.history.replaceState(null, "", "/users?id=b");
        expect(takeCameBack()).toBe(false);
    });

    it("頁の中の移動（`#`）で来た `popstate` は、離れるときに消す", () => {
        const at = currentPlace();
        pop();
        forgetCameBack(at);
        expect(takeCameBack()).toBe(false);
    });
});

describe("次の頁へ、初めの状態を渡す", () => {
    it("渡した先だけが、1回だけ受け取る", () => {
        handToNextPage("/map", "k", { query: "京都" });
        expect(readReturnState("k")).toEqual({ query: "京都" });
        expect(takeCameBack("/map")).toBe(true);
        expect(takeCameBack("/map")).toBe(false);
        handToNextPage("/map", "k", { query: "京都" });
        expect(takeCameBack("/spots"), "別の頁が受け取っている").toBe(false);
        expect(takeCameBack("/map"), "あとから開いた地図に残っている").toBe(false);
    });
});

describe("戻って着いたか（頁ごと読み込んだとき）", () => {
    it("ブラウザが「戻る」で読み込んだ頁は真。同じ文書であとから開いた分は偽", () => {
        openedAs("back_forward", "/map");
        expect(takeCameBack()).toBe(true);
        expect(takeCameBack()).toBe(false);
    });

    it("新しく開いた・読み直した頁は偽", () => {
        openedAs("navigate", "/map");
        expect(takeCameBack()).toBe(false);
        resetReturnStateForTest();
        vi.restoreAllMocks();
        openedAs("reload", "/map");
        expect(takeCameBack()).toBe(false);
    });

    it("別の頁を「戻る」で読み込んで、そこからリンクで来た分は偽", () => {
        openedAs("back_forward", "/photo/abc");
        expect(takeCameBack()).toBe(false);
    });
});

describe("控え", () => {
    it("書いたものを読める。無い・壊れているときは null", () => {
        expect(readReturnState("k")).toBeNull();
        writeReturnState("k", JSON.stringify({ q: "雲海" }));
        expect(readReturnState("k")).toEqual({ q: "雲海" });
        window.sessionStorage.setItem("k", "{こわれ");
        expect(readReturnState("k")).toBeNull();
    });
});
