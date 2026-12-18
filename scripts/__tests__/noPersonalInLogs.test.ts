import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { presence } = require("../lib/personal.js") as { presence: (v: unknown) => string };
const { formatRow } = require("../list-users.js") as {
    formatRow: (u: object, row: object | null, photos: object, n: number) => string;
};

/**
 * 公開リポジトリの Actions のログに、利用者の個人の情報を出さない（2026-12-16）。
 *
 * journey.photo-web は公開で、Maintenance のログはだれでも読める。登録者の一覧（list-users）が
 * 表示名と @ユーザー名を、未確認の利用者を消す台本がメールの頭1文字とドメインを、ログに出していた。
 */
const ROOT = join(__dirname, "..", "..");

describe("有るか無いかだけを言う", () => {
    it("中身は返さない", () => {
        expect(presence("旅人 花子")).toBe("あり");
        expect(presence("  ")).toBe("なし");
        expect(presence(undefined)).toBe("なし");
        expect(presence(null)).toBe("なし");
    });
});

describe("登録者の一覧の1行", () => {
    const u = {
        sub: "67d49a68-80f1-7083-b0e0-c767886ef868",
        createdAt: "2026-07-03T04:35:00.000Z", modifiedAt: "2026-07-04T00:00:00.000Z",
        status: "CONFIRMED", enabled: true,
    };
    const row = { userId: u.sub, displayName: "旅人 花子", username: "hanako_trip" };
    const line = formatRow(u, row, { count: 3, more: false, last: "2026-08-01T00:00:00.000Z" }, 1);

    it("🔴 表示名、@ユーザー名、userId（頭の8桁も）を出さない", () => {
        expect(line).not.toContain("旅人");
        expect(line).not.toContain("hanako");
        expect(line).not.toContain("67d49a68");
    });
    it("状況をつかむ数と日付は出す", () => {
        expect(line).toContain("1.");
        expect(line).toContain("登録 2026-07-03");
        expect(line).toContain("@ユーザー名 あり");
        expect(line).toContain("表示名 あり");
        expect(line).toContain("写真 3枚");
        expect(line).toContain("最後の投稿 2026-08-01");
    });
});

/** Maintenance が呼ぶ台本の一覧（`node scripts/<名前>`） */
function maintenanceScripts(): string[] {
    const yml = readFileSync(join(ROOT, ".github/workflows/maintenance.yml"), "utf8");
    const names = new Set<string>();
    for (const m of yml.matchAll(/node (scripts\/[\w.-]+\.(?:m?js))/g)) names.add(m[1]);
    return [...names];
}

/** ログに出す行で、個人の情報の欄をそのまま差し込んでいる所（presence を通したものは除く） */
function personalLeaks(src: string): string[] {
    const out: string[] = [];
    for (const line of src.split("\n")) {
        if (!/console\.(log|error|warn|info)\(|\bsay(Error)?\(/.test(line)) continue;
        for (const m of line.matchAll(/\$\{([^}]*)\}/g)) {
            const expr = m[1];
            if (/presence\(/.test(expr)) continue;
            if (/displayName|\.username\b|\bemail\b|maskEmail/.test(expr)) out.push(line.trim());
        }
    }
    return out;
}

describe("🔴 Maintenance の台本はログに名前やメールを差し込まない", () => {
    const scripts = maintenanceScripts();
    it("台本を拾えている", () => {
        expect(scripts.length).toBeGreaterThan(20);
        expect(scripts).toContain("scripts/list-users.js");
    });
    for (const rel of scripts) {
        it(rel, () => {
            const path = join(ROOT, rel);
            if (!existsSync(path)) return;
            expect(personalLeaks(readFileSync(path, "utf8"))).toEqual([]);
        });
    }
    it("見張りが効く（前の書き方を落とす）", () => {
        expect(personalLeaks("console.log(`  表示名: ${row.displayName ?? \"（なし）\"}`);")).toHaveLength(1);
        expect(personalLeaks("console.log(`  ${u.username}  ${maskEmail(u.email)}`);")).toHaveLength(2);
        expect(personalLeaks("console.log(`表示名 ${presence(row.displayName)}`);")).toEqual([]);
    });
});

/**
 * 利用者の ID（userId・Cognito のユーザー名）も、公開のログに並べない（2026-12-18）。
 * ID は公開のプロフィールの URL につながる。人数、通し番号、日付だけを出す。
 * （restore-account と set-verified は、運営が自分で指定した対象の ID をそのまま出すので対象外）
 */
function idLeaks(src: string): string[] {
    const out: string[] = [];
    for (const line of src.split("\n")) {
        if (!/console\.(log|error|warn|info)\(|\bsay(Error)?\(|out\.push\(|\.push\(`/.test(line)) continue;
        if (/\$\{\s*(?:row\.)?userId\s*\}|\(`\s*\$\{u\}`\)|--username|\$\{[^}]*targets\.slice/.test(line)) out.push(line.trim());
    }
    return out;
}

describe("🔴 利用者の ID をログに並べない台本", () => {
    const files = [
        "diagnose-aws.js", "repair-user-groups.js", "backfill-badges.js",
        "purge-sandbox-pro-badges.js", "grant-early-user.js", "purge-unconfirmed-users.js",
    ];
    for (const f of files) {
        it(f, () => {
            expect(idLeaks(readFileSync(join(ROOT, "scripts", f), "utf8"))).toEqual([]);
        });
    }
    it("見張りが効く（前の書き方を落とす）", () => {
        expect(idLeaks("        out.push(`       ${u}`);")).toHaveLength(1);
        expect(idLeaks("console.error(`  ${userId}: 書けませんでした`);")).toHaveLength(1);
        expect(idLeaks("out.push(`aws cognito-idp admin-add-user-to-group --username x`);")).toHaveLength(1);
        expect(idLeaks("console.error(`  ${tally.failed} 人目: 書けませんでした`);")).toEqual([]);
    });
});
