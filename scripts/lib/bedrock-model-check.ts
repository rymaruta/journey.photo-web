/**
 * 当たり具合を比べる候補のモデルを、呼ぶ前に確かめる（`measure-photo-place.ts`）。読むだけで、申し込みも設定もしない。
 * 🔴 ほかの会社のモデルは、**初めて呼ぶこと自体が利用の契約への同意になる**（提供元の公開文書「Request access to models」）。
 *    同意がまだなら呼ばない。同意してよいと owner が決めたときだけ `agree` を渡す
 */
const JAPAN = new Set(["ap-northeast-1", "ap-northeast-3"]);

type Aws = (args: string[]) => unknown;
export type Check = { ok: boolean; note: string };

/** 推論プロファイルの行き先が、全部日本の中か */
export function staysInJapan(arns: unknown): boolean {
    return Array.isArray(arns) && arns.length > 0 && arns.every((a) => typeof a === "string" && JAPAN.has(a.split(":")[3] ?? ""));
}

export function checkModel(model: { id: string; agreement: boolean }, aws: Aws, agree: boolean): Check {
    if (/^(global|apac|us|eu|ca|au|in)\./.test(model.id)) return { ok: false, note: "日本の外で処理されうる形なので使わない" };
    const notes: string[] = [];
    if (model.id.startsWith("jp.")) {
        try {
            if (!staysInJapan(aws(["bedrock", "get-inference-profile", "--inference-profile-identifier", model.id, "--query", "models[].modelArn"]))) {
                return { ok: false, note: "行き先に日本の外が入っているので使わない" };
            }
            notes.push("行き先は日本の中だけ");
        } catch {
            notes.push("行き先は公開文書のとおり東京と大阪（この鍵では読めなかった）");
        }
    }
    if (model.agreement && !agree) {
        try {
            const a = aws(["bedrock", "get-foundation-model-availability", "--model-id", model.id.replace(/^jp\./, "")]) as
                { agreementAvailability?: { status?: string }; authorizationStatus?: string } | null;
            if (a?.agreementAvailability?.status !== "AVAILABLE") return { ok: false, note: "利用の契約への同意がまだ。呼ぶと同意したことになるので呼ばない" };
            if (a.authorizationStatus === "NOT_AUTHORIZED") return { ok: false, note: "このアカウントでは使えない" };
            notes.push("利用の契約は済み");
        } catch {
            return { ok: false, note: "利用の契約が済んでいるかを読めない。呼ぶと同意したことになりうるので呼ばない" };
        }
    }
    return { ok: true, note: notes.join("、") || "使える形" };
}

/** `PHOTO_PLACE_OPTIONS`（例「models=0,2 from=16 agree」）を読む。形が違えば null */
export function readOptions(raw: string, models: number): { models: number[]; from: number; agree: boolean } | null {
    const out = { models: Array.from({ length: models }, (_, i) => i), from: 0, agree: false };
    for (const w of raw.trim().split(/\s+/).filter(Boolean)) {
        const m = /^models=(\d(?:,\d)*)$/.exec(w), f = /^from=(\d{1,2})$/.exec(w);
        if (m) {
            out.models = [...new Set(m[1].split(",").map(Number))];
            if (out.models.some((i) => i >= models)) return null;
        } else if (f) out.from = Number(f[1]);
        else if (w === "agree") out.agree = true;
        else return null;
    }
    return out;
}
