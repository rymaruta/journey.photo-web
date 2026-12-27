import { currentUnsavedWork } from "../../../lib/utils/unsavedWork";
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import type { SpotRef } from "../../../lib/data/spotLink";

/**
 * 旅行プランの画面。
 *
 * 固定したいのは5つ:
 *
 *  1. **「まだ」「聞けなかった」「0件」を混ぜない**
 *  2. **未ログインはログインへ送る**（押してから断らない）
 *  3. **項目は「行きたい場所」から選ぶ**（自由入力を作らない）
 *  4. **消す前に一度聞く**（日程ごと消えて戻せない）
 *  5. **サーバーの言い分をそのまま出す**（上限・混雑を潰さない）
 */
const hooks = vi.hoisted(() => ({
    locale: "ja" as string,
    auth: { isAuthenticated: true, loading: false },
    trips: {
        plans: [] as unknown[],
        pending: false, failed: false, busy: null as string | null, error: null as string | null,
        retry: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(),
    },
    saved: { slugs: [] as string[], pending: false, failed: false, retry: vi.fn() },
    photos: { photos: [] as unknown[], loaded: true, failed: false, retry: vi.fn() },
    push: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: hooks.push, replace: vi.fn() }) }));

vi.mock("../../auth/context", () => ({ useAuth: () => hooks.auth }));
vi.mock("../../i18n/context", () => ({ useLocale: () => ({ locale: hooks.locale }) }));
vi.mock("../../../lib/hooks/useTripPlans", () => ({ useTripPlans: () => hooks.trips }));
vi.mock("../../../lib/hooks/useSavedSpots", () => ({ useSavedSpots: () => hooks.saved }));
vi.mock("../../../lib/hooks/usePhotos", () => ({ usePhotos: () => hooks.photos }));

const TripsClient = (await import("../TripsClient")).default;
const { splitChoice, itemLabel, itemHref } = await import("../tripItems");

const SPOTS: Record<string, SpotRef> = {
    sp_0123456789ab: { slug: "takaya-jinja", name: "高屋神社" },
    sp_nophoto00000: { slug: "nophoto", name: "写真の無い所", noThumb: true },
};
/** 押せるか（薄くしても、キーボードの居場所を失わせないよう `aria-disabled` で止める） */
const off = (el: HTMLElement) => el.getAttribute("aria-disabled") === "true";
/** 塗りのボタン（いつも1つ）。確認の窓は開いていない前提 */
const filled = () => [...document.querySelectorAll("main button")]
    .filter((b) => /(^| )bg-(primary|accent-fill)( |$)/.test(b.className)).map((b) => b.textContent);
const PLUS_DAY = "日を追加する";
const SAVE = "保存する";
const ADD = (n: number) => `${n}日目に行きたい場所から追加する`;
/** PC の幅で描く（jsdom は `matchMedia` を持たない） */
const asWide = () => vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(min-width: 64rem)", media: query, addEventListener: () => {}, removeEventListener: () => {},
}));

const draw = () => render(<TripsClient spots={SPOTS} />);

const plan = (planId: string, over: Record<string, unknown> = {}) =>
    ({ planId, title: `旅 ${planId}`, days: [], ...over });

beforeEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    hooks.locale = "ja";
    hooks.auth = { isAuthenticated: true, loading: false };
    hooks.trips = {
        plans: [], pending: false, failed: false, busy: null, error: null,
        retry: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(),
    };
    hooks.saved = { slugs: [], pending: false, failed: false, retry: vi.fn() };
    hooks.photos = { photos: [], loaded: true, failed: false, retry: vi.fn() };
    hooks.push = vi.fn();
});

describe("状態を混ぜない", () => {
    it("未ログインはログインへ送る（作る口を出さない）", () => {
        hooks.auth = { isAuthenticated: false, loading: false };
        draw();
        expect(screen.getByRole("link", { name: "ログインする" }).getAttribute("href")).toBe("/login?next=%2Ftrips");
        // 新規登録も同じ所に1回で（札 journey.photo-ios#630、2026-11-15）
        expect(screen.getByRole("link", { name: "新規登録する" }).getAttribute("href")).toBe("/signup?next=%2Ftrips");
        expect(screen.queryByRole("button", { name: /作る/ })).toBeNull();
    });

    it("取得中は「まだありません」と言わない", () => {
        hooks.trips.pending = true;
        draw();
        expect(screen.getByRole("status").textContent).toContain("読み込み中");
        expect(screen.queryByText(/まだ旅行プランがありません/)).toBeNull();
        expect(screen.queryByText("0件"), "件数まで出している").toBeNull();
        expect(screen.getByRole("button", { name: "作る" }), "読めるのを待たせている").toBeTruthy();
    });

    it("🔴 聞けなかった回は、断りと再試行を出して「0件」と言わない", () => {
        hooks.trips.failed = true;
        draw();
        expect(screen.getByRole("alert").textContent).toContain("読み込めませんでした");
        expect(screen.queryByText(/まだ旅行プランがありません/)).toBeNull();
        expect(screen.queryByText("0件")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(hooks.trips.retry).toHaveBeenCalled();
    });

    it("本当に0件のときだけ「まだありません」", () => {
        draw();
        expect(screen.getByText("まだ旅行プランがありません")).toBeTruthy();
        expect(screen.getByRole("button", { name: "旅行プランを作る" })).toBeTruthy();
        expect(screen.getByRole("link", { name: "行きたい場所を見る" }).getAttribute("href")).toBe("/saved-spots");
    });

    it("ログインしていれば「マイページに戻る」があり、説明は件数が分かっても消えない", () => {
        hooks.auth = { isAuthenticated: true, loading: false, userId: "me" } as never;
        hooks.trips.plans = [plan("a"), plan("b")];
        draw();
        expect(screen.getByRole("link", { name: "マイページに戻る" })).toBeTruthy();
        expect(screen.getByText("行きたい場所を、いつ、どの順で回るかに並べます。")).toBeTruthy();
        expect(screen.getByText("2件")).toBeTruthy();
    });
});

describe("作る", () => {
    const type = (v: string) => fireEvent.change(screen.getByLabelText("新しい旅行プランの名前"), { target: { value: v } });

    it("題を入れて押すと作る。空のまま押したら、名前の欄へ送る", async () => {
        hooks.trips.create = vi.fn(async () => plan("new1"));
        draw();
        const btn = screen.getByRole("button", { name: /作る/ });
        expect(off(btn), "空だと薄くしている").toBe(false);
        fireEvent.click(btn);
        expect(hooks.trips.create).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(screen.getByLabelText("新しい旅行プランの名前"));
        type(" 北欧の冬 ");
        fireEvent.click(btn);
        await waitFor(() => expect(hooks.trips.create).toHaveBeenCalledWith("北欧の冬"));
    });

    it("🔴 取得に失敗していても作る口は出す（新しく作るのに一覧は要らない）", () => {
        hooks.trips.failed = true;
        draw();
        expect(screen.getByRole("button", { name: /作る/ })).toBeTruthy();
    });

    it("🔴 作れなかったら、サーバーの言い分をそのまま欄のすぐ下に出し、打った名前は残す", async () => {
        hooks.trips.create = vi.fn(async () => { hooks.trips.error = "旅行プランは50個までです。使わないものを消してください"; return null; });
        draw();
        type("北欧の冬");
        fireEvent.click(screen.getByRole("button", { name: /作る/ }));
        expect((await screen.findByRole("alert")).textContent).toBe("旅行プランは50個までです。使わないものを消してください");
        const field = screen.getByLabelText("新しい旅行プランの名前") as HTMLInputElement;
        expect(field.value).toBe("北欧の冬");
        expect(document.getElementById(field.getAttribute("aria-describedby")!)!.textContent).toContain("50個まで");
    });

    it("言い分が無い失敗（通信が切れた）は、こちらの文で言う", async () => {
        hooks.trips.create = vi.fn(async () => { hooks.trips.error = ""; return null; });
        draw();
        type("北欧の冬");
        fireEvent.click(screen.getByRole("button", { name: /作る/ }));
        expect((await screen.findByRole("alert")).textContent).toContain("旅行プランを作れませんでした");
    });
});

describe("一覧と削除", () => {
    const thisYear = new Date().getFullYear();

    it("題・期間・何か所かを出す（今年の旅は年を省く・場所の無いプランは文で言う）", () => {
        hooks.trips.plans = [plan("a", {
            title: "冬のフィンランド", startDate: `${thisYear}-12-24`, endDate: `${thisYear}-12-28`,
            days: [{ items: [{ kind: "location", slug: "パリ" }, { kind: "spot", spotId: "sp_0123456789ab" }] }],
        }), plan("b")];
        draw();
        expect(screen.getByText("冬のフィンランド")).toBeTruthy();
        expect(screen.getByText(/^12月24日（.）〜28日（.）$/)).toBeTruthy();
        expect(screen.getByText("2か所")).toBeTruthy();
        expect(screen.getByText("まだ場所がありません")).toBeTruthy();
        expect(screen.queryByText(/-12-24/), "保存されている生の値がそのまま出ている").toBeNull();
    });

    /**
     * **日付を書いていないプランに、こちらで作った言葉を置かない。**
     * 「日程未定」のような字を足すと、書いたのか書いていないのかが
     * 画面から読めなくなる（`/saved-spots` の「不明な場所」と同じ判断）。
     */
    it("🔴 日付が無い、読めないときは、期間を出さない（作り話の日付を作らない）", () => {
        hooks.trips.plans = [plan("a", { startDate: "こわれ", endDate: "2026-13-99" }), plan("b")];
        draw();
        expect(screen.queryByText(/こわれ|2026|未定|〜/)).toBeNull();
    });

    it("片方だけの日付は、その1つを出す", () => {
        hooks.trips.plans = [plan("a", { startDate: `${thisYear}-12-24` })];
        draw();
        expect(screen.getByText(/^12月24日（.）$/)).toBeTruthy();
    });

    it("行の写真は最初の場所の物。小さい写真の無い所と、場所の無いプランは印", () => {
        const spot = (spotId: string) => ({ days: [{ items: [] }, { items: [{ kind: "spot", spotId }] }] });
        hooks.trips.plans = [plan("a", spot("sp_0123456789ab")), plan("b", spot("sp_nophoto00000")), plan("c")];
        draw();
        const rows = screen.getAllByRole("button", { expanded: false });
        expect(rows.map((r) => r.querySelector("img")?.getAttribute("src") ?? null)).toEqual(["/images/spots/thumb/takaya-jinja.jpg", null, null]);
        expect(screen.getByText(/写真の出典は/)).toBeTruthy();
        expect(rows[0].querySelector("img")!.getAttribute("loading")).toBe("lazy");
    });

    const openAndAsk = () => {
        fireEvent.click(screen.getByRole("button", { expanded: false }));
        fireEvent.click(screen.getByRole("button", { name: "このプランを削除する" }));
    };

    it("🔴 消す前に一度聞く（押しただけでは消えない）", () => {
        hooks.trips.plans = [plan("a")];
        hooks.trips.remove = vi.fn(async () => true);
        draw();
        openAndAsk();
        expect(hooks.trips.remove, "確認なしで消した").not.toHaveBeenCalled();
        const sheet = screen.getByRole("dialog", { name: "この旅行プランを削除しますか" });
        expect(sheet.textContent).toContain("「旅 a」を削除します。並べた日程も消え、元に戻せません。");
        fireEvent.click(screen.getByRole("button", { name: "削除する" }));
        expect(hooks.trips.remove).toHaveBeenCalledWith("a");
    });

    it("やめれば消さない", () => {
        hooks.trips.plans = [plan("a")];
        draw();
        openAndAsk();
        fireEvent.click(screen.getByRole("button", { name: "やめる" }));
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(hooks.trips.remove).not.toHaveBeenCalled();
    });

    it("消せなかったら、窓を閉じて、押した所の近くで言う", async () => {
        hooks.trips.plans = [plan("a")];
        hooks.trips.remove = vi.fn(async () => { hooks.trips.error = "混み合っています"; return false; });
        draw();
        openAndAsk();
        fireEvent.click(screen.getByRole("button", { name: "削除する" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual(["混み合っています"]);
    });
});

describe("PC は一覧と日程を並べる", () => {
    const TWO_PLANS = () => { hooks.trips.plans = [plan("a", { days: [{ items: [] }] }), plan("b", { days: [{ items: [] }] })]; };

    it("開いた直後は、いちばん上のプランが右に出る。行を押すと入れ替わり、開いている行は閉じない", () => {
        asWide();
        TWO_PLANS();
        draw();
        expect(screen.getByRole("region", { name: "旅 a" })).toBeTruthy();
        const [a, b] = [/旅 a/, /旅 b/].map((name) => screen.getByRole("button", { name }));
        expect([a, b].map((x) => x.getAttribute("aria-expanded"))).toEqual(["true", "false"]);
        fireEvent.click(a);
        expect(a.getAttribute("aria-expanded")).toBe("true");
        fireEvent.click(b);
        expect(screen.getByRole("region", { name: "旅 b" })).toBeTruthy();
        expect(screen.queryByRole("region", { name: "旅 a" })).toBeNull();
    });

    it("スマホは、押すまで何も開かない", () => {
        TWO_PLANS();
        draw();
        expect(screen.queryByRole("button", { expanded: true })).toBeNull();
    });

    it("スマホで開いた行は札に替わり、写真の行を二重に出さない", () => {
        hooks.trips.plans = [plan("a", { days: [{ items: [{ kind: "spot", spotId: "sp_0123456789ab" }] }] })];
        const { container } = draw();
        fireEvent.click(screen.getByRole("button", { name: /旅 a/ }));
        expect(container.querySelectorAll("img")).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", { name: "「旅 a」を閉じる" }));
        expect(screen.queryByRole("button", { expanded: true })).toBeNull();
    });
});

describe("塗りのボタンはいつも1つ", () => {
    const DAY = { days: [{ items: [{ kind: "spot", spotId: "sp_nophoto00000" }] }] };

    it("何も開いていない、変えていない間は「作る」。1つ変えたら「保存する」", () => {
        hooks.trips.plans = [plan("a", DAY)];
        draw();
        expect(filled()).toEqual(["作る"]);
        fireEvent.click(screen.getByRole("button", { expanded: false }));
        expect(filled()).toEqual(["作る"]);
        fireEvent.click(screen.getByRole("button", { name: PLUS_DAY }));
        expect(filled()).toEqual([SAVE]);
    });

    it("日が1つも無いプランは「日を追加する」。押したら「保存する」", () => {
        hooks.trips.plans = [plan("a")];
        draw();
        fireEvent.click(screen.getByRole("button", { expanded: false }));
        expect(filled()).toEqual([PLUS_DAY]);
        fireEvent.click(screen.getByRole("button", { name: PLUS_DAY }));
        expect(filled()).toEqual([SAVE]);
    });

    it("色は、小さい写真が出ていれば白、出ていなければ真鍮", () => {
        const color = () => screen.getByRole("button", { name: "作る" }).className.match(/bg-(primary|accent-fill)/)![1];
        hooks.trips.plans = [plan("a", DAY)];
        const { rerender } = draw();
        expect(color()).toBe("accent-fill");
        hooks.trips.plans = [plan("a", { days: [{ items: [{ kind: "spot", spotId: "sp_0123456789ab" }] }] })];
        rerender(<TripsClient spots={SPOTS} />);
        expect(color()).toBe("primary");
    });

    it("読み込み中、失敗、0件も1つ", () => {
        hooks.trips.pending = true;
        draw();
        expect(filled()).toEqual(["作る"]);
        cleanup();
        hooks.trips = { ...hooks.trips, pending: false, failed: true };
        draw();
        expect(filled()).toEqual(["作る"]);
        cleanup();
        hooks.trips = { ...hooks.trips, failed: false };
        draw();
        expect(filled()).toEqual(["旅行プランを作る"]);
    });
});

describe("日程の編集", () => {
    const open = (over: Record<string, unknown> = {}) => {
        hooks.trips.plans = [plan("a", over)];
        draw();
        fireEvent.click(screen.getByRole("button", { expanded: false }));
    };

    it("ひらくまで編集は出ない", () => {
        hooks.trips.plans = [plan("a")];
        draw();
        expect(screen.queryByRole("button", { name: PLUS_DAY })).toBeNull();
    });

    it("日を足して、保存で送る", async () => {
        open();
        fireEvent.click(screen.getByRole("button", { name: PLUS_DAY }));
        fireEvent.click(screen.getByRole("button", { name: SAVE }));
        await waitFor(() => expect(hooks.trips.update).toHaveBeenCalledWith("a", {
            days: [{ items: [] }], startDate: "", endDate: "",
        }));
    });

    it("🔴 変えていなければ保存を押せない（他のタブの編集を打ち消さない）", () => {
        open();
        const save = screen.getByRole("button", { name: SAVE });
        expect(off(save)).toBe(true);
        fireEvent.click(save);
        expect(hooks.trips.update).not.toHaveBeenCalled();
    });

    /**
     * 🔴 **日の見出しの日付も、サイトの形で出す。**
     * 期間（カードの上）だけ直して、日程の中の日付を生のまま残す
     * ——同じ画面に2つの見え方が並ぶ形を作らない。
     */
    it("🔴 日の見出しの日付も同じ形。その日の日付が無ければ、出発から数える", () => {
        open({ startDate: "2001-12-24", endDate: "2001-12-25", days: [{ items: [] }, { items: [] }, { items: [] }] });
        expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent))
            .toEqual(["1日目2001年12月24日（月）", "2日目2001年12月25日（火）", "3日目"]);
        expect(screen.queryByText(/2001-12-24/), "保存されている生の値がそのまま出ている").toBeNull();
    });

    it("読めない日付の日は、日付を出さずに「N日目」だけ", () => {
        open({ days: [{ date: "2026-13-99", items: [] }] });
        expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("1日目");
    });

    it("出発と帰着は曜日つきで見せ、選んだ日を保存する", async () => {
        open({ startDate: "2001-12-24" });
        expect(screen.getByLabelText("出発").parentElement!.textContent).toBe("12月24日（月）");
        expect(screen.getByLabelText("帰着").parentElement!.textContent).toBe("日付を選ぶ");
        fireEvent.change(screen.getByLabelText("帰着"), { target: { value: "2001-12-25" } });
        fireEvent.click(screen.getByRole("button", { name: SAVE }));
        await waitFor(() => expect(hooks.trips.update).toHaveBeenCalledWith("a", { days: [], startDate: "2001-12-24", endDate: "2001-12-25" }));
    });

    it("保存できなかったら、保存のすぐ下で言い、並べた日程は残す", async () => {
        hooks.trips.update = vi.fn(async () => { hooks.trips.error = ""; return false; });
        hooks.trips.plans = [plan("a")];
        const { rerender } = draw();
        fireEvent.click(screen.getByRole("button", { expanded: false }));
        fireEvent.click(screen.getByRole("button", { name: PLUS_DAY }));
        fireEvent.click(screen.getByRole("button", { name: SAVE }));
        rerender(<TripsClient spots={SPOTS} />);
        expect(screen.getByRole("alert").textContent).toBe("保存できませんでした。\n並べた日程は、この画面に残してあります。");
        expect(screen.getByText("1日目")).toBeTruthy();
    });

    it("🔴 項目は「行きたい場所」から選ぶ（自由入力の欄が無い）", () => {
        hooks.saved.slugs = ["SPOT-takaya-jinja"];
        open({ days: [{ items: [] }] });
        const select = screen.getByLabelText(ADD(1)) as HTMLSelectElement;
        expect([...select.options].map((o) => o.textContent)).toContain("高屋神社");
        // 日程の中に、場所を打ち込む入力欄は無い（日付の2つだけ）
        expect(screen.queryByPlaceholderText(/場所|place/i)).toBeNull();
    });

    it("保存した場所が1つも無ければ、選ぶ口を押させず、探しに行く道を最後の日の下に1つだけ出す", () => {
        open({ days: [{ items: [] }, { items: [] }] });
        const select = screen.getByLabelText(ADD(1)) as HTMLSelectElement;
        expect(select.disabled).toBe(true);
        expect(select.options[0].textContent).toBe("まだ行きたい場所がありません");
        expect(screen.getAllByRole("link", { name: "観光スポットを探す" }).map((a) => a.getAttribute("href"))).toEqual(["/spots"]);
    });

    it("保存はあるのに今は開けないときは、行きたい場所へ送る", () => {
        hooks.saved.slugs = ["SPOT-gone"];
        open({ days: [{ items: [] }] });
        expect((screen.getByLabelText(ADD(1)) as HTMLSelectElement).options[0].textContent).toBe("いま並べられる場所がありません");
        expect(screen.getByText("入れた場所は、今は開けません。")).toBeTruthy();
    });

    it("選ぶと日程に入り、外せる", async () => {
        hooks.saved.slugs = ["SPOT-takaya-jinja"];
        open({ days: [{ items: [] }] });
        // **名前で数えない**——同じ字が候補の `<option>` にも出る。
        // 日程に入ったことは「外す」ボタンの有無で見る
        expect(screen.queryByRole("button", { name: "「高屋神社」を外す" })).toBeNull();
        fireEvent.change(screen.getByLabelText(ADD(1)), { target: { value: "spot:sp_0123456789ab" } });
        const remove = screen.getByRole("button", { name: "「高屋神社」を外す" });
        expect(screen.getAllByText("高屋神社"), "候補と日程の2か所に出る").toHaveLength(2);
        fireEvent.click(remove);
        expect(screen.queryByRole("button", { name: "「高屋神社」を外す" })).toBeNull();
        expect(screen.getAllByText("高屋神社"), "候補からは消えない").toHaveLength(1);
    });

    it("🔴 開き直したらサーバーの姿に戻る（打ちかけを持ち越さない）", () => {
        hooks.trips.plans = [plan("a", { days: [] })];
        const { rerender } = draw();
        fireEvent.click(screen.getByRole("button", { expanded: false }));
        fireEvent.click(screen.getByRole("button", { name: PLUS_DAY }));
        expect(screen.getByText("1日目")).toBeTruthy();
        // サーバーが別の姿を返した（別のタブで直した）
        hooks.trips.plans = [plan("a", { days: [{ items: [] }, { items: [] }] })];
        rerender(<TripsClient spots={SPOTS} />);
        expect(screen.getByText("2日目")).toBeTruthy();
        expect(off(screen.getByRole("button", { name: SAVE })), "打ちかけが残っている").toBe(true);
    });
});

// 2026-12-21: 並べたあとに直せるのは「外す」だけで、名前から頁へも行けず、閉じると黙って消えていた
describe("日程の並べ替えとリンク", () => {
    const PARIS = { id: "p1", src: "https://cdn/p1.jpg", title: "塔", location: "パリ", published: true };
    const TWO = { days: [{ items: [{ kind: "location", slug: "パリ" }, { kind: "spot", spotId: "sp_0123456789ab" }] }] };
    const openPlan = (over: Record<string, unknown> = TWO) => {
        hooks.trips.plans = [plan("a", over)];
        const view = draw();
        fireEvent.click(screen.getByRole("button", { expanded: false }));
        return view;
    };
    const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
    const order = () => screen.getAllByRole("button", { name: /を外す$/ }).map((b) => b.getAttribute("aria-label"));

    it("名前は頁へのリンク（観光スポットは slug、撮影地は集約の頁）", () => {
        hooks.photos.photos = [PARIS];
        openPlan();
        expect(screen.getByRole("link", { name: "高屋神社" }).getAttribute("href")).toBe("/spots/takaya-jinja");
        expect(screen.getByRole("link", { name: "パリ" }).getAttribute("href")).toBe(`/location/${encodeURIComponent("パリ")}`);
    });

    it("頁が無いものはリンクにしない（台帳から下りた・写真が無くなった）", () => {
        openPlan({ days: [{ items: [{ kind: "location", slug: "パリ" }, { kind: "spot", spotId: "sp_unknown00000" }] }] });
        expect(screen.queryByRole("link", { name: "パリ" })).toBeNull();
        expect(screen.queryByRole("link", { name: "sp_unknown00000" })).toBeNull();
        expect(itemHref({ kind: "location", slug: "%E3%83%91%E3%83%AA" }, SPOTS, new Map([["パリ", 1]])), "控えの綴りが違うだけで引けていない")
            .toBe(`/location/${encodeURIComponent("パリ")}`);
    });

    it("「上へ」「下へ」で入れ替わり、先頭と末尾は押せない。押せる所は 44", () => {
        openPlan();
        expect(order()).toEqual(["「パリ」を外す", "「高屋神社」を外す"]);
        expect(button("「パリ」を上へ").disabled).toBe(true);
        expect(button("「パリ」を下へ").disabled).toBe(false);
        expect(button("「高屋神社」を下へ").disabled).toBe(true);
        for (const b of [button("「パリ」を下へ"), button("「高屋神社」を上へ")]) expect(b.className).toContain("w-[44px] h-[44px]");

        fireEvent.click(button("「高屋神社」を上へ"));
        expect(order()).toEqual(["「高屋神社」を外す", "「パリ」を外す"]);
        expect(button("「高屋神社」を上へ").disabled).toBe(true);
        // 続けて押したときに別の場所が動かないよう、動かした場所のボタンに残る
        expect(document.activeElement).toBe(button("「高屋神社」を下へ"));
    });

    it("幅 360 に満たない画面では、名前が1段を使い切り、操作は次の段へ回る（名前が1字ずつ折れない）", () => {
        openPlan();
        const row = button("「高屋神社」を外す").closest("li") as HTMLElement;
        expect(row.className).toContain("max-[359px]:flex-wrap");
        expect((row.firstElementChild as HTMLElement).className).toContain("max-[359px]:basis-full");
        // 出発と帰着も、曜日が切れる幅では縦に積む
        expect(document.querySelector("[class*='max-[374px]:flex-col']")?.contains(screen.getByLabelText("出発"))).toBe(true);
    });

    it("並べ替えた順で保存する", async () => {
        openPlan();
        fireEvent.click(button("「パリ」を下へ"));
        fireEvent.click(button(SAVE));
        await waitFor(() => expect(hooks.trips.update).toHaveBeenCalledWith("a", expect.objectContaining({
            days: [{ items: [{ kind: "spot", spotId: "sp_0123456789ab" }, { kind: "location", slug: "パリ" }] }],
        })));
    });
});

describe("行きたい場所の様子を混ぜない", () => {
    const openPlan = () => {
        hooks.trips.plans = [plan("a", { days: [{ items: [] }, { items: [] }] })];
        draw();
        fireEvent.click(screen.getByRole("button", { expanded: false }));
        return screen.getAllByLabelText(/に行きたい場所から追加する$/) as HTMLSelectElement[];
    };

    it("読み込み中は「先に保存してください」と言わない", () => {
        hooks.saved.pending = true;
        const [select] = openPlan();
        expect(select.disabled).toBe(true);
        expect(select.options[0].textContent).toBe("行きたい場所を読み込み中…");
        expect(screen.queryByText(/まだ行きたい場所がありません/)).toBeNull();
    });

    it("読めなかったら、そう言って「もう一度」を1つだけ出す（日の数だけ並べない）", () => {
        hooks.saved.failed = true;
        const [select] = openPlan();
        expect(select.options[0].textContent).toBe("行きたい場所を読み込めませんでした");
        expect(screen.getAllByRole("alert")).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(hooks.saved.retry).toHaveBeenCalledTimes(1);
        expect(hooks.photos.retry, "読めている方まで読み直している").not.toHaveBeenCalled();
    });

    it("保存はあるのに撮影地の名前をまだ引けない間も、読み込み中と言う", () => {
        hooks.saved.slugs = ["パリ"];
        hooks.photos.loaded = false;
        const [select] = openPlan();
        expect(select.options[0].textContent).toBe("行きたい場所を読み込み中…");
    });
});

describe("保存していない日程を、黙って消さない", () => {
    const openAndEdit = () => {
        hooks.trips.plans = [plan("a", { days: [{ items: [{ kind: "spot", spotId: "sp_0123456789ab" }] }] }), plan("b")];
        const view = draw();
        fireEvent.click(screen.getByRole("button", { name: /旅 a/, expanded: false }));
        fireEvent.click(screen.getByRole("button", { name: PLUS_DAY }));
        expect(screen.getByText("2日目")).toBeInTheDocument();
        return view;
    };
    const toggle = (id: string) => screen.getAllByRole("button").find((b) => b.hasAttribute("aria-expanded") && b.textContent?.includes(`旅 ${id}`))!;
    const sheet = () => screen.queryByRole("dialog", { name: "保存していない変更があります" });

    it("閉じる前に聞く。「編集を続ける」で残り、「保存せずに閉じる」で閉じる", () => {
        openAndEdit();
        fireEvent.click(toggle("a"));
        expect(sheet()).not.toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "編集を続ける" }));
        expect(sheet()).toBeNull();
        expect(screen.getByText("2日目"), "続けると言ったのに消えている").toBeInTheDocument();

        fireEvent.click(toggle("a"));
        fireEvent.click(screen.getByRole("button", { name: "保存せずに閉じる" }));
        expect(toggle("a").getAttribute("aria-expanded")).toBe("false");
    });

    it("変えていなければ聞かずに閉じる", () => {
        hooks.trips.plans = [plan("a")];
        draw();
        fireEvent.click(toggle("a"));
        fireEvent.click(toggle("a"));
        expect(sheet()).toBeNull();
        expect(toggle("a").getAttribute("aria-expanded")).toBe("false");
    });

    it("別のプランを開く前にも聞く", () => {
        openAndEdit();
        fireEvent.click(toggle("b"));
        expect(toggle("b").getAttribute("aria-expanded")).toBe("false");
        fireEvent.click(screen.getByRole("button", { name: "保存せずに進む" }));
        expect(toggle("b").getAttribute("aria-expanded")).toBe("true");
        expect(toggle("a").getAttribute("aria-expanded")).toBe("false");
    });

    it("新しく作る前にも聞く（聞くまで作らない）", async () => {
        hooks.trips.create = vi.fn(async () => plan("new1"));
        openAndEdit();
        fireEvent.change(screen.getByLabelText("新しい旅行プランの名前"), { target: { value: "北欧の冬" } });
        fireEvent.click(screen.getByRole("button", { name: /作る/ }));
        expect(hooks.trips.create).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "保存せずに進む" }));
        await waitFor(() => expect(hooks.trips.create).toHaveBeenCalledWith("北欧の冬"));
    });

    // 下のタブの「投稿」からストーリーを選ぶときも、同じ判定で聞く（`PostSheet`）
    it("書きかけがある間だけ、画面の外へ知らせる", () => {
        const { unmount } = openAndEdit();
        expect(currentUnsavedWork()).toBe("edits");
        // 画面に居るまま捨てたら、知らせも消える
        fireEvent.click(toggle("a"));
        fireEvent.click(screen.getByRole("button", { name: "保存せずに閉じる" }));
        expect(currentUnsavedWork()).toBeNull();
        fireEvent.click(toggle("a"));
        fireEvent.click(screen.getByRole("button", { name: PLUS_DAY }));
        expect(currentUnsavedWork()).toBe("edits");
        unmount();
        expect(currentUnsavedWork()).toBeNull();
    });

    it("場所のリンクで離れる前にも聞く", () => {
        openAndEdit();
        const link = screen.getByRole("link", { name: "高屋神社" });
        expect(fireEvent.click(link), "聞かずに離れている").toBe(false);
        expect(hooks.push).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "保存せずに進む" }));
        expect(hooks.push).toHaveBeenCalledWith("/spots/takaya-jinja");
    });

    // 一覧は書き込みのたびに新しい入れ物で届く。中身が同じなら、並べている途中のものを残す
    it("別のプランを消しても、並べている途中の日程は残る", () => {
        const { rerender } = openAndEdit();
        hooks.trips.plans = [plan("a", { days: [{ items: [{ kind: "spot", spotId: "sp_0123456789ab" }] }] })];
        rerender(<TripsClient spots={SPOTS} />);
        expect(screen.getByText("2日目"), "並べた日が黙って消えている").toBeInTheDocument();
    });

    it("保存の通信中は、日程も開け閉めも触れない", () => {
        const { rerender } = openAndEdit();
        fireEvent.click(screen.getByRole("button", { name: SAVE }));
        hooks.trips.busy = "a";
        rerender(<TripsClient spots={SPOTS} />);
        expect((screen.getByRole("group", { name: "日程" }) as HTMLFieldSetElement).disabled).toBe(true);
        expect((toggle("a") as HTMLButtonElement).disabled).toBe(true);
        // 字は替えず、前に回る印を足す
        const save = screen.getByRole("button", { name: SAVE });
        expect(off(save)).toBe(true);
        expect(save.querySelector("svg")).not.toBeNull();
        expect(fireEvent.click(screen.getByRole("link", { name: "高屋神社" }))).toBe(false);
        expect(sheet()).toBeNull();
    });
});

describe("道具の自己確認", () => {
    it("`splitChoice` は種別と ID に割る（知らない形は割らない）", () => {
        expect(splitChoice("spot:sp_1")).toEqual(["spot", "sp_1"]);
        expect(splitChoice("location:パリ, フランス")).toEqual(["location", "パリ, フランス"]);
        expect(splitChoice("hotel:x")).toEqual([null, ""]);
        expect(splitChoice("spot:")).toEqual([null, ""]);
        expect(splitChoice("spot")).toEqual([null, ""]);
    });
    it("`itemLabel` は引けないとき ID をそのまま出す（作り話の名前を置かない）", () => {
        expect(itemLabel({ kind: "spot", spotId: "sp_0123456789ab" }, SPOTS)).toBe("高屋神社");
        expect(itemLabel({ kind: "spot", spotId: "sp_unknown00000" }, SPOTS)).toBe("sp_unknown00000");
        expect(itemLabel({ kind: "location", slug: "%E3%83%91%E3%83%AA" }, SPOTS)).toBe("パリ");
        expect(itemLabel({ kind: "location", slug: "%" }, SPOTS), "壊れた % は素のまま").toBe("%");
    });
});

describe("仲間と共有したプラン（2026-11-12）", () => {
    it("共有の印と人数が出る。仲間は「抜ける」、作った人は全員から削除", async () => {
        (hooks.auth as Record<string, unknown>).userId = "me";
        hooks.trips.plans = [
            plan("a", { title: "秋の金沢", shared: { ownerId: "other", memberCount: 3 } }),
            plan("b", { title: "能登", shared: { ownerId: "me", memberCount: 2 } }),
        ];
        draw();
        expect(screen.getByText("3人で共有")).toBeInTheDocument();
        // 中黒で区切らない（2026-11-12 の決まり）
        expect(screen.getByText("3人で共有").parentElement!.textContent).not.toMatch(/[·・]/);
        fireEvent.click(screen.getByRole("button", { name: /秋の金沢/ }));
        expect(screen.getByTestId("trip-shared-note").textContent).toContain("3人で共有しています。保存すると、仲間の旅行プランも変わります。");
        expect(screen.queryByRole("button", { name: "このプランを削除する" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "このプランから抜ける" }));
        expect(screen.getByRole("dialog", { name: "この旅行プランから抜けますか" })).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "抜ける" }));
        expect(hooks.trips.remove).toHaveBeenCalledWith("a");
        cleanup();
        draw();
        fireEvent.click(screen.getByRole("button", { name: /能登/ }));
        fireEvent.click(screen.getByRole("button", { name: "このプランを削除する" }));
        expect(screen.getByRole("dialog", { name: "仲間全員からこの旅行プランを削除しますか" })).toBeInTheDocument();
    });
});

describe("英語の画面の共有の人数（2026-11-12 確かめ役の見直し4）", () => {
    it("「Shared with N」と出す（by ではない）", () => {
        hooks.locale = "en";
        hooks.trips.plans = [plan("a", { title: "Kanazawa", shared: { ownerId: "other", memberCount: 2 } })];
        draw();
        expect(screen.getByText("Shared with 2")).toBeInTheDocument();
        expect(screen.queryByText(/Shared by/)).toBeNull();
    });
});
