import { describe, it, expect } from "vitest";
import {
    parseYoutubeLink, youtubeSeconds, youtubeTimeLabel, parseTimeInput,
    fullLengthEmbedSrc, youtubeWatchUrl, youtubeSearchUrl,
} from "../songFullLength";

// マイページの曲のフル尺（YouTube）。アプリの YouTubeLinkTests と同じ例で確かめる
describe("parseYoutubeLink", () => {
    it("共有のリンクと、アドレスの形を読む", () => {
        expect(parseYoutubeLink("https://youtu.be/dQw4w9WgXcQ?si=abc")).toEqual({ id: "dQw4w9WgXcQ" });
        expect(parseYoutubeLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x")?.id).toBe("dQw4w9WgXcQ");
        expect(parseYoutubeLink("https://music.youtube.com/watch?v=dQw4w9WgXcQ")?.id).toBe("dQw4w9WgXcQ");
        expect(parseYoutubeLink("https://youtube.com/shorts/dQw4w9WgXcQ")?.id).toBe("dQw4w9WgXcQ");
        expect(parseYoutubeLink("youtu.be/dQw4w9WgXcQ")?.id).toBe("dQw4w9WgXcQ");
        expect(parseYoutubeLink("この曲いいよ\nhttps://youtu.be/dQw4w9WgXcQ")?.id).toBe("dQw4w9WgXcQ");
    });
    it("開始位置つきのリンクは、その位置を流し始めにする", () => {
        expect(parseYoutubeLink("https://youtu.be/dQw4w9WgXcQ?t=95")).toEqual({ id: "dQw4w9WgXcQ", start: 95 });
        expect(parseYoutubeLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m35s")?.start).toBe(95);
        expect(parseYoutubeLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1h2m3s")?.start).toBe(3723);
        expect(parseYoutubeLink("https://youtu.be/dQw4w9WgXcQ?t=abc")?.start).toBeUndefined();
    });
    it("YouTube 以外と、形の合わない ID は読まない", () => {
        expect(parseYoutubeLink("https://example.com/watch?v=dQw4w9WgXcQ")).toBeNull();
        expect(parseYoutubeLink("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ")).toBeNull();
        expect(parseYoutubeLink("https://youtu.be/abc")).toBeNull();
        expect(parseYoutubeLink("ただの文")).toBeNull();
    });
});

describe("時刻の読み書き", () => {
    it("t= の値", () => {
        expect(youtubeSeconds("95")).toBe(95);
        expect(youtubeSeconds("95s")).toBe(95);
        expect(youtubeSeconds("1m35s")).toBe(95);
        expect(youtubeSeconds("abc")).toBeUndefined();
    });
    it("表示と入力", () => {
        expect(youtubeTimeLabel(72)).toBe("1:12");
        expect(youtubeTimeLabel(3723)).toBe("1:02:03");
        expect(parseTimeInput("1:12")).toBe(72);
        expect(parseTimeInput("72")).toBe(72);
        expect(parseTimeInput("1:02:03")).toBe(3723);
        expect(parseTimeInput("")).toBe(0);
        expect(parseTimeInput("1:75")).toBeUndefined();
        expect(parseTimeInput("abc")).toBeUndefined();
    });
});

describe("URL", () => {
    it("埋め込みは確かめた ID だけ・流し始めつき", () => {
        expect(fullLengthEmbedSrc("dQw4w9WgXcQ", 72)).toBe("https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&playsinline=1&rel=0&start=72");
        expect(fullLengthEmbedSrc("dQw4w9WgXcQ")).toBe("https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&playsinline=1&rel=0");
        expect(fullLengthEmbedSrc("x\"><script>", 72)).toBeNull();
        expect(fullLengthEmbedSrc("dQw4w9WgXcQ", 72, { autoplay: false })).toContain("autoplay=0");
    });
    it("YouTube で開く・探す", () => {
        expect(youtubeWatchUrl("dQw4w9WgXcQ", 72)).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=72s");
        expect(youtubeWatchUrl("bad")).toBeNull();
        expect(youtubeSearchUrl("夜に駆ける", "YOASOBI")).toBe(`https://www.youtube.com/results?search_query=${encodeURIComponent("夜に駆ける YOASOBI")}`);
    });
});
