import { describe, it, expect, vi } from "vitest";
import { isDraftFresh, DRAFT_MAX_AGE_MS, readUploadDraft, saveUploadDraft, clearUploadDraft } from "../uploadDraft";

describe("書きかけの控え（docs/ios-bug-audit-2026-09-25.md #8）", () => {
    it("6時間より新しいものだけ戻す。時計を巻き戻した端末の負の経過時間は「新しい」にしない", () => {
        const now = 1_000_000_000;
        expect(isDraftFresh({ t: now - 1000 }, now)).toBe(true);
        expect(isDraftFresh({ t: now - DRAFT_MAX_AGE_MS }, now)).toBe(false);
        expect(isDraftFresh({ t: now + 5000 }, now)).toBe(false);
    });

    it("IndexedDB が無い環境では何もしない（投げない）", async () => {
        expect(typeof indexedDB).toBe("undefined");
        await expect(saveUploadDraft({ t: 1, userId: "u1", category: "", tags: "", asOnePost: false, items: [] })).resolves.toBeUndefined();
        await expect(readUploadDraft("u1")).resolves.toBeNull();
        await expect(clearUploadDraft()).resolves.toBeUndefined();
    });
});

// 投稿画面はログアウトの直後に閉じ、閉じるときに今の状態を書き直す。
// 消した控えを前の人の写真で書き戻さないよう、次にログインするまで書かない。
describe("ログアウト・退会のあと", () => {
    it("forgetUploadDraftOnSignOut のあとは、allowUploadDraft まで書かない", async () => {
        const { forgetUploadDraftOnSignOut, allowUploadDraft, saveUploadDraft: save } = await import("../uploadDraft");
        const opened: string[] = [];
        const fakeIdb = { open: (name: string) => { opened.push(name); return { set onsuccess(_f: unknown) {}, set onerror(_f: unknown) {}, set onupgradeneeded(_f: unknown) {} }; } };
        vi.stubGlobal("indexedDB", fakeIdb);
        try {
            void forgetUploadDraftOnSignOut();
            opened.length = 0;
            void save({ t: 1, userId: "a", category: "", tags: "", asOnePost: false, items: [] });
            expect(opened, "ログアウトのあとに書いた").toEqual([]);
            allowUploadDraft();
            void save({ t: 1, userId: "b", category: "", tags: "", asOnePost: false, items: [] });
            expect(opened).toEqual(["journey-photo-draft"]);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

// 投稿画面を開いた別のタブは、こちらのタブのモジュール変数に気づかない（76f7c7b のレビュー）
describe("別のタブでのログアウト", () => {
    it("localStorage の印があれば、このタブのモジュール変数に関係なく書かない", async () => {
        const { allowUploadDraft, saveUploadDraft: save } = await import("../uploadDraft");
        allowUploadDraft();
        const opened: string[] = [];
        vi.stubGlobal("indexedDB", { open: (name: string) => { opened.push(name); return {}; } });
        try {
            localStorage.setItem("jp_upload_draft_signed_out", "1"); // 別のタブがログアウトした
            void save({ t: 1, userId: "a", category: "", tags: "", asOnePost: false, items: [] });
            expect(opened, "別のタブでログアウトしたのに書いた").toEqual([]);
            allowUploadDraft(); // 次にログインした
            expect(localStorage.getItem("jp_upload_draft_signed_out")).toBeNull();
        } finally {
            vi.unstubAllGlobals();
            localStorage.removeItem("jp_upload_draft_signed_out");
        }
    });
});

/**
 * **行き先ごとに置き場を分ける**（2026-12-10 点検・7eb059b8 のレビュー）。置き場が1つだと、
 * アルバムの画面の控えと普通の画面の控えが上書きし合うか取り違えた。小さな IndexedDB の偽物で、
 * 置き場が分かれること・消すのは指定した置き場だけ・ログアウトは全部消すことを見る
 */
describe("行き先ごとの置き場", () => {
    function memoryIdb() {
        const data = new Map<string, unknown>();
        let pending = 0;
        const later = (f: () => void) => { pending++; setTimeout(() => { pending--; f(); }, 0); };
        const request = <T>(run: () => T) => {
            const req: { result?: T; onsuccess?: () => void; onerror?: () => void } = {};
            later(() => { req.result = run(); });
            return req;
        };
        // 読み取り専用かは**トランザクションごと**に持つ（共有の印だと、並んで走るトランザクションで食い違う）
        const storeFor = (readonly: boolean) => {
            const guard = () => { if (readonly) throw new DOMException("readonly", "ReadOnlyError"); };
            const store = {
                get: (k: string) => request(() => data.get(k)),
                put: (v: unknown, k: string) => { guard(); return request(() => { data.set(k, structuredClone(v)); return k; }); },
                delete: (k: string) => { guard(); return request(() => { data.delete(k); }); },
                clear: () => { guard(); return request(() => { data.clear(); }); },
                getAllKeys: () => request(() => [...data.keys()]),
                // 本物と同じく、1件ずつ onsuccess を呼び、`continue` で次へ・`delete` でその行を消す
                openCursor: () => {
                    const keys = [...data.keys()];
                    let i = 0;
                    const req: { result?: unknown; onsuccess?: () => void } = {};
                    const step = () => later(() => {
                        if (i >= keys.length) { req.result = null; req.onsuccess?.(); return; }
                        const key = keys[i++];
                        req.result = { key, value: data.get(key), delete: () => { guard(); data.delete(key); }, continue: step };
                        req.onsuccess?.();
                    });
                    step();
                    return req;
                },
            };
            return store;
        };
        const db = {
            // 本物と同じく、読み取り専用のトランザクションでは書けない（書き込みの退化を見張る）
            transaction: (_name: string, mode?: string) => {
                const store = storeFor(mode !== "readwrite");
                const tx: { objectStore: () => typeof store; oncomplete?: () => void; onerror?: () => void; onabort?: () => void } = {
                    objectStore: () => store,
                };
                // 中の要求が全部終わってから完了にする（カーソルは何回も行き来する）
                const done = () => (pending > 0 ? setTimeout(done, 1) : tx.oncomplete?.());
                setTimeout(done, 5);
                return tx;
            },
            close: () => undefined,
            createObjectStore: () => undefined,
        };
        return {
            data,
            idb: {
                open: () => {
                    const req: { result?: typeof db; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void } = {};
                    later(() => { req.result = db; req.onsuccess?.(); });
                    return req;
                },
            },
        };
    }
    const draftFor = (dest: { albumId?: string; inspiredBy?: string }, title: string) => ({
        t: Date.now(), userId: "u1", category: "", tags: "", asOnePost: false, ...dest,
        items: [{ file: new Blob(["x"]) as File, title, description: "", location: "" }],
    });

    it("鍵は行き先ごとに違い、普通の画面は今までどおりの鍵", async () => {
        const { draftSlot } = await import("../uploadDraft");
        expect(draftSlot({})).toBe("current");
        expect(draftSlot({ albumId: "a1" })).not.toBe(draftSlot({}));
        expect(draftSlot({ albumId: "a1" })).not.toBe(draftSlot({ albumId: "a2" }));
        expect(draftSlot({ inspiredBy: "p1" })).not.toBe(draftSlot({ albumId: "p1" }));
    });

    it("🔴 アルバムの控えと普通の控えは上書きし合わず、それぞれの画面にだけ戻る", async () => {
        const mem = memoryIdb();
        vi.stubGlobal("indexedDB", mem.idb);
        try {
            const m = await import("../uploadDraft");
            m.allowUploadDraft();
            await m.saveUploadDraft(draftFor({}, "普通"));
            await m.saveUploadDraft(draftFor({ albumId: "a1" }, "アルバム"));
            expect((await m.readUploadDraft("u1"))?.items[0].title).toBe("普通");
            expect((await m.readUploadDraft("u1", Date.now(), { albumId: "a1" }))?.items[0].title).toBe("アルバム");
            expect(await m.readUploadDraft("u1", Date.now(), { albumId: "a2" }), "別のアルバムに戻した").toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("🔴 行き先を渡して消すとその置き場だけ、渡さなければ（ログアウト）全部消す", async () => {
        const mem = memoryIdb();
        vi.stubGlobal("indexedDB", mem.idb);
        try {
            const m = await import("../uploadDraft");
            m.allowUploadDraft();
            await m.saveUploadDraft(draftFor({}, "普通"));
            await m.saveUploadDraft(draftFor({ albumId: "a1" }, "アルバム"));
            await m.clearUploadDraft({ albumId: "a1" });
            expect(await m.readUploadDraft("u1", Date.now(), { albumId: "a1" })).toBeNull();
            expect((await m.readUploadDraft("u1"))?.items[0].title, "別の置き場まで消した").toBe("普通");
            await m.saveUploadDraft(draftFor({ albumId: "a1" }, "アルバム"));
            await m.clearUploadDraft();
            expect(mem.data.size, "ログアウトで消し残した").toBe(0);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    // 17492df2 のレビュー: 読んだ置き場しか片付けなかったので、開き直さない行き先（「この写真を見て撮影」は
    // 写真ごとに置き場ができる）の古い控えが、原本を抱えたままログアウトまで溜まった
    it("🔴 読むついでに、ほかの行き先の古い控え・別の人の控えを片付け、今の人の新しい控えは残す", async () => {
        const mem = memoryIdb();
        vi.stubGlobal("indexedDB", mem.idb);
        try {
            const m = await import("../uploadDraft");
            m.allowUploadDraft();
            await m.saveUploadDraft(draftFor({ albumId: "a1" }, "新しいアルバム"));
            await m.saveUploadDraft({ ...draftFor({ inspiredBy: "p1" }, "古い"), t: Date.now() - m.DRAFT_MAX_AGE_MS - 1000 });
            await m.saveUploadDraft({ ...draftFor({ inspiredBy: "p2" }, "別の人"), userId: "u2" });
            await m.readUploadDraft("u1");
            expect([...mem.data.keys()], "古い控え・別の人の控えが残った／新しい控えまで消した").toEqual([m.draftSlot({ albumId: "a1" })]);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    // 7db50d54・0475c5cf のレビュー: 判定は片付けのトランザクションの中で時刻を取る（あとから書かれた控えは見えない）。
    // 時刻が少し先（時刻合わせの小さな戻り・5分まで）は残し、それを超えた先（時計の巻き戻し）と壊れた時刻は消す
    it("🔴 片付けは、時刻が少し先（時刻合わせの小さな戻り）の控えは消さず、大きく先（時計の巻き戻し）なら消す", async () => {
        const mem = memoryIdb();
        vi.stubGlobal("indexedDB", mem.idb);
        try {
            const m = await import("../uploadDraft");
            m.allowUploadDraft();
            await m.saveUploadDraft({ ...draftFor({ inspiredBy: "p1" }, "少し先"), t: Date.now() + 60_000 });
            await m.saveUploadDraft({ ...draftFor({ inspiredBy: "p2" }, "1日先"), t: Date.now() + 24 * 3600_000 });
            await m.saveUploadDraft({ ...draftFor({ inspiredBy: "p3" }, "壊れた時刻"), t: Number.NaN });
            await m.saveUploadDraft({ ...draftFor({ inspiredBy: "p4" }, "6分先"), t: Date.now() + 6 * 60_000 });
            await m.readUploadDraft("u1");
            // 1日先・壊れた時刻は、戻さないのに消えもしないと原本の写真ごと残り続ける
            expect([...mem.data.keys()], "少し先の控えを消した／巻き戻しの控えが残った").toEqual([m.draftSlot({ inspiredBy: "p1" })]);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("誰の控えか分からない（userId が空）ときは片付けない（全員の控えを消さない）", async () => {
        const mem = memoryIdb();
        vi.stubGlobal("indexedDB", mem.idb);
        try {
            const m = await import("../uploadDraft");
            m.allowUploadDraft();
            await m.saveUploadDraft(draftFor({ albumId: "a1" }, "残す"));
            await m.sweepStaleDrafts("");
            expect(mem.data.size).toBe(1);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
