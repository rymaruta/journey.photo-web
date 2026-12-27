import { afterEach, describe, expect, it, vi } from "vitest";
import { connectionMessage, NETWORK_UNREACHABLE_MESSAGE, offlineMessage } from "../networkCopy";
import { sessionErrorMessage } from "../api";

afterEach(() => { vi.unstubAllGlobals(); });
const offline = () => vi.stubGlobal("navigator", { onLine: false });

// 電波が無いときと、サーバーに届かないときを混ぜない（2026-12-26）
describe("届かなかったときの文", () => {
    it("つながっているときは圏外と言わない", () => {
        vi.stubGlobal("navigator", { onLine: true });
        expect(offlineMessage()).toBeNull();
        expect(connectionMessage()).toBe(NETWORK_UNREACHABLE_MESSAGE);
    });

    it("圏外なら電波のことを言い、書いた文や入れた内容が残っていることを添える", () => {
        offline();
        expect(offlineMessage()).toContain("電波が届いていません");
        expect(offlineMessage("written")).toContain("書いた文は残してあります");
        expect(connectionMessage(false, "filled")).toContain("入れた内容は残っています");
        expect(connectionMessage(true, "filled")).not.toMatch(/[ぁ-んァ-ヶ一-龠]/);
    });

    it("userFetch が届かなかった印は、圏外なら圏外の文に替わる", () => {
        offline();
        expect(sessionErrorMessage(new Error(NETWORK_UNREACHABLE_MESSAGE))).toBe(offlineMessage());
    });
});
