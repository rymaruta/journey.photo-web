import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

/**
 * user API の HTTP API に経路を足す**別のスタック**（`api-user/serverless.*.yml`）の決まり
 * （札 journey.photo-ios#552 ②③・2026-11-12）。
 *
 * user API のスタック（`api-user/serverless.yml`）は CloudFormation の部品が上限 500 に近い（488）。
 * 機能のまとまりごとに別のスタックへ移し、新しい機能も別のスタックに置く。ここで縛ること:
 *  - 別のスタックは新しい HTTP API を作らず、user API が書き出す HttpApiId を取り込む（口の URL は変わらない）
 *  - ログインの要る口は、user API が書き出す認可（`CognitoAuthorizerId`）を使う。**自分で認可を作らない**
 *    （1つの HTTP API に置ける認可は 10 個まで。スタックごとに作ると増える一方）
 *  - 同じ経路（方法＋道）を2つのスタックが持たない（持つと後から配る方の反映が落ちる）
 *  - 移した関数は user API に残っていない（`MOVED`）
 *  - `deploy-api.yml` は user API の後に配る（取り込む値が先に要る）。例外は経路ごとの流量の設定を
 *    user API の段に付ける経路を持つスタック（`BEFORE_USER`）で、こちらは先に配る
 *
 * YAML パーサは使わない（`logRetention.test.ts` と同じ理由）。
 */

const ROOT = join(__dirname, "..", "..");
const API_USER = join(ROOT, "api-user");
const noComments = (s: string) => s.replace(/^\s*#.*$/gm, "");
const read = (name: string) => readFileSync(join(API_USER, name), "utf8");

const USER_YML = read("serverless.yml");
const SPLIT = readdirSync(API_USER)
    .filter((n) => /^serverless\.[\w-]+\.yml$/.test(n))
    .sort();

/** 移した関数（スタックの設定ファイル → 関数の handler）。user API に残っていてはいけない */
const MOVED: Record<string, string[]> = {
    "serverless.albums.yml": [
        "src/albums.createAlbum", "src/albums.listAlbums", "src/albums.renameAlbum", "src/albums.deleteAlbum",
        "src/albums.createInvite", "src/albums.revokeInvite", "src/albums.joinAlbum", "src/albums.getInvite",
        // 持ち主がアルバムの中を見る口は、移したのではなく新しい口（2026-12-27・札 journey.photo-ios#1099）
        "src/albums.getOwnAlbum",
    ],
    // お金のメモ（`src/tripMoney.handler`）は移したのではなく新しい口。同じまとまりなので同じスタックに置く
    "serverless.trips.yml": [
        "src/tripPlans.getMyTrips", "src/tripPlans.createTrip", "src/tripPlans.updateTrip", "src/tripPlans.deleteTrip", "src/tripMoney.handler",
        // 旅の一冊の「その日のことば」も新しい口（2026-12-16）
        "src/dayWords.handler",
    ],
    "serverless.notifications.yml": [
        "src/notifications.getNotifications", "src/notifications.readNotifications", "src/devices.registerDevice", "src/devices.unregisterDevice",
        // 夜の知らせを朝にまとめる毎時の仕事は、移したのではなく新しい関数（2026-12-12）
        "src/nightSummary.sendNightSummaries",
    ],
    "serverless.trunk.yml": ["src/trunk.handler"],
    // Web のトップの大きな写真の設定（2026-12-16）。移したのではなく新しい口
    "serverless.site-hero.yml": ["src/siteHero.handler"],
    // 管理画面の AI の使用量（読むだけ・2026-12-18）。移したのではなく新しい口
    "serverless.admin-ai-usage.yml": ["src/adminAiUsage.handler"],
    // 管理画面の意見箱と通報（読むだけ・2026-12-18）。移したのではなく新しい口
    "serverless.admin-inbox.yml": ["src/adminInbox.getAdminFeedback", "src/adminInbox.getAdminReports"],
    "serverless.stories.yml": [
        "src/stories.getStories", "src/stories.createStory", "src/stories.deleteStory", "src/stories.viewStory", "src/stories.getStoryViewers",
        "src/storyReplies.postStoryReply", "src/storyReplies.getStoryReplies", "src/storyReplies.reportStoryReply", "src/storyVotes.voteStory",
        "src/storyAnswers.answerStory", "src/storyAnswers.getStoryAnswers", "src/storyAnswers.reportStoryAnswer",
        "src/storyKeep.keepStory", "src/storyArchive.getStoryArchive", "src/stories.cleanupExpiredStories",
        "src/highlights.createHighlight", "src/highlights.updateHighlight", "src/highlights.deleteHighlight",
        "src/highlights.getUserHighlights", "src/highlights.getHighlight",
    ],
    // 人の通報（`src/report.reportUser`）は移したのではなく新しい口（札 journey.photo-ios#782）
    "serverless.dm.yml": ["src/dm.handler", "src/report.reportUser"],
    // 移したのではなく新しい口（札 journey.photo-ios#621）。同じ段で配り、provider をそろえる決まりに乗せる
    "serverless.trip-ai.yml": ["src/tripAi.handler", "src/photoPlace.handler"],
    // 移したのではなく新しい口（グループの DM・札 journey.photo-ios#582）。同じ段で配り、provider をそろえる決まりに乗せる
    "serverless.groups.yml": ["src/groups.handler"],
    // 移したのではなく新しい口（コメントにいいね・2026-12-12、自分の写真にいいねした人・2026-12-19）。同じ段で配り、provider をそろえる決まりに乗せる
    // 写真の「一緒に行った人」（`src/companions.handler`・2026-12-21）も新しい口
    // 自分の写真の並び順（`src/photoOrder.handler`・2026-12-30）、日常の写真（`src/dailyFeed.handler`・2026-12-31）、写真を見た人の数（`src/photoViews.handler`・2027-01-01）も新しい口
    "serverless.comments.yml": ["src/commentLikes.likeComment", "src/commentLikes.unlikeComment", "src/likers.getPhotoLikers", "src/companions.handler", "src/photoOrder.handler", "src/dailyFeed.handler", "src/photoViews.handler"],
};

/**
 * user API より**先に**配るスタック。user API の段（`HttpApiStage` の RouteSettings）がこれらの経路に
 * 流量の設定を付けるので、経路が先に要る。AI の口（trip-ai）は 2026-11-25 に足した（AWS の見直し 2・ほかより厳しくする）。
 * Apple の地図のトークンの口（mapkit）は 2026-12-02 に足した（札 journey.photo-ios#798・秒 2）。
 *
 * 🔴 Apple でサインイン（apple-signin）は 2026-12-01 に外し、ジョブの最後へ移した（`LAST_IN_JOB`）。11-29 から本番で
 * この段が毎回止まり、後ろの user API とほかのスタックが3日出なかった。経路は前から在る（`apiProtection.test.ts` の `AFTER_USER_EXISTING`）
 */
const BEFORE_USER = ["serverless.spot-wants.yml", "serverless.google-signin.yml", "serverless.trip-ai.yml", "serverless.mapkit.yml"];

/** ジョブの最後に配るスタック（止まっても、ほかのスタックは先に出ている） */
const LAST_IN_JOB = "serverless.apple-signin.yml";

/**
 * 通報の口があり、通報を運営の窓口へメールで知らせる（SES の送る権限と、宛先と送り元の環境変数を持つ）別のスタック
 * （札 journey.photo-ios#850・2026-12-10）。provider を user API とそろえる決まりの例外は、この権限だけ。
 * 口の無いスタックには送る権限を置かない
 */
const REPORT_NOTICE_STACKS = ["serverless.stories.yml", "serverless.dm.yml", "serverless.groups.yml"];

/** 通報の知らせの権限の文（行で数える。`- Effect` から宛先の行まで） */
const REPORT_NOTICE_STATEMENT_LINES = 11;
function withoutNoticeStatement(iam: string[]): string[] {
    const at = iam.indexOf("- ses:SendEmail");
    if (at < 2) return iam;
    // `- Effect: Allow` と `Action:` の2行前から、宛先の行まで
    return [...iam.slice(0, at - 2), ...iam.slice(at - 2 + REPORT_NOTICE_STATEMENT_LINES)];
}

const AUTH_IMPORT = "Fn::ImportValue: sls-photo-gallery-user-api-${sls:stage}-CognitoAuthorizerId";

/** 関数名 → その関数のブロック */
function functionBlocks(src: string): Map<string, string> {
    const body = noComments(src).split(/\nfunctions:\n/)[1].split(/\n(?=[a-zA-Z])/)[0];
    const out = new Map<string, string>();
    for (const part of ("\n" + body).split(/\n(?=  \w+:\n)/)) {
        const m = /^\n?  (\w+):/.exec(part);
        if (m) out.set(m[1], part);
    }
    return out;
}

/** httpApi の出来事（方法＋道・認可の書き方） */
function httpEvents(block: string): { route: string; auth: string | null }[] {
    return block
        .split(/- httpApi:\n/)
        .slice(1)
        .map((ev) => {
            const body = ev.split(/\n\s*- (?!\s)/)[0];
            const path = /path: (\S+)/.exec(body)?.[1];
            const method = /method: (\w+)/.exec(body)?.[1];
            const auth = /authorizer:\n([\s\S]*)/.exec(body)?.[1] ?? null;
            return { route: `${method?.toUpperCase()} ${path}`, auth };
        });
}

function allRoutes(src: string): string[] {
    return [...functionBlocks(src).values()].flatMap((b) => httpEvents(b).map((e) => e.route));
}

describe("user API が書き出すもの", () => {
    it("HTTP API の認可（cognitoAuthorizer）の ID を書き出す", () => {
        const out = noComments(USER_YML).split(/\n {2}Outputs:\n/)[1];
        expect(out).toBeDefined();
        expect(out).toMatch(/CognitoAuthorizerId:\n[\s\S]*?Ref: HttpApiAuthorizerCognitoAuthorizer\n[\s\S]*?Name: sls-\$\{self:service\}-\$\{sls:stage\}-CognitoAuthorizerId/);
        expect(USER_YML).toMatch(/^service: photo-gallery-user-api$/m);
        expect(noComments(USER_YML)).toMatch(/authorizers:\n\s+cognitoAuthorizer:\n\s+type: jwt/);
    });
});

describe("別のスタック（api-user/serverless.*.yml）", () => {
    it("別のスタックを見つけている", () => {
        expect(SPLIT).toEqual(expect.arrayContaining(["serverless.trip-share.yml", "serverless.profile-qr.yml", "serverless.spot-wants.yml"]));
    });

    for (const file of SPLIT) {
        const yml = read(file);
        const src = noComments(yml);

        describe(file, () => {
            it("HTTP API を新しく作らず、user API の HttpApiId を取り込む", () => {
                const provider = src.split(/\nfunctions:\n/)[0];
                expect(provider).toMatch(/httpApi:\n\s+id:\n\s+Fn::ImportValue: sls-photo-gallery-user-api-\$\{sls:stage\}-HttpApiId/);
                expect(provider).not.toMatch(/\n\s+cors:/);
                expect(src).not.toMatch(/AWS::ApiGatewayV2::Api\b/);
            });

            it("認可を自分で作らず、ログインの要る口は user API が書き出す認可を使う", () => {
                expect(src).not.toMatch(/AWS::ApiGatewayV2::Authorizer/);
                expect(src).not.toMatch(/\n\s+authorizers:/);
                for (const [name, block] of functionBlocks(yml)) {
                    for (const ev of httpEvents(block)) {
                        if (ev.auth === null) continue;
                        expect(ev.auth, `${name} ${ev.route}`).toMatch(/^\s+type: jwt\n\s+id:\n\s+Fn::ImportValue: sls-photo-gallery-user-api-\$\{sls:stage\}-CognitoAuthorizerId/);
                    }
                }
                expect(AUTH_IMPORT).toContain("CognitoAuthorizerId");
            });

            it("deploy-api.yml がこのスタックを配る（BEFORE_USER 以外は user API の後）", () => {
                const wf = readFileSync(join(ROOT, ".github/workflows/deploy-api.yml"), "utf8");
                // user API のジョブの中で見る（管理 API のジョブにも同じ書き方の段がある）
                const job = wf.indexOf("\n  deploy-user-api:");
                expect(job).toBeGreaterThan(0);
                const user = wf.indexOf("npx serverless@3 deploy --stage", job);
                // 移した機能のまとまりは1つの段（`STACKS:` の一覧）でまとめて配る
                const stacksLine = /^\s+STACKS: (.+)$/m.exec(wf.slice(job));
                const listed = stacksLine?.[1].split(/\s+/).includes(file);
                const mine = listed ? job + stacksLine!.index : wf.indexOf(`--config ${file} `, job);
                expect(user).toBeGreaterThan(0);
                expect(mine, `${file} を配る段が無い`).toBeGreaterThan(0);
                // 段の流量の設定（RouteSettings）を user API が付ける経路は、経路が先に要る
                if (BEFORE_USER.includes(file)) expect(mine).toBeLessThan(user);
                else expect(mine).toBeGreaterThan(user);
            });
        });
    }

    it("同じ経路（方法＋道）を2つのスタックが持たない", () => {
        const seen = new Map<string, string>();
        for (const [file, src] of [["serverless.yml", USER_YML], ...SPLIT.map((f) => [f, read(f)])]) {
            for (const r of allRoutes(src)) {
                expect(seen.has(r), `${r} が ${seen.get(r)} と ${file} の両方にある`).toBe(false);
                seen.set(r, file);
            }
        }
        expect(seen.size).toBeGreaterThan(100);
    });

    it("移した機能のまとまりは user API の直後の段で配る（間に段を挟むと止まる時間が延びる）", () => {
        const wf = readFileSync(join(ROOT, ".github/workflows/deploy-api.yml"), "utf8");
        const job = wf.slice(wf.indexOf("\n  deploy-user-api:"));
        const steps = job.split(/\n {6}- name: /).slice(1).map((st) => st.split("\n")[0]);
        const user = steps.indexOf("Serverless deploy");
        expect(user).toBeGreaterThan(0);
        expect(steps[user + 1]).toBe("Serverless deploy（user API から移した機能・別スタック）");
        const listed = /^\s+STACKS: (.+)$/m.exec(job)![1].split(/\s+/).sort();
        // user API より先に配るもの（BEFORE_USER）は、この段ではなく自分の段で配る
        expect(listed).toEqual(Object.keys(MOVED).filter((f) => !BEFORE_USER.includes(f)).sort());
    });

    it("移した機能のスタックは、環境変数と既定の役の権限が user API の provider と同じ（移す前と同じ環境で動く）", () => {
        const providerOf = (src: string) => noComments(src).split(/\nfunctions:\n/)[0];
        const envOf = (src: string) => providerOf(src).split(/\n {2}environment:\n/)[1].split(/\n {2}\w/)[0];
        const iamOf = (src: string) => providerOf(src).split(/\n {6}statements:\n/)[1].split(/\n {0,2}\w/)[0];
        const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);
        expect(lines(iamOf(USER_YML)).length).toBeGreaterThan(30);
        // 例外は通報の知らせ（SES の送る権限と、宛先と送り元の環境変数）だけ。通報の口が無いスタックには置かない
        const userEnv = lines(envOf(USER_YML));
        const userIam = lines(iamOf(USER_YML));
        const noticeEnv = userEnv.filter((l) => l.startsWith("REPORT_NOTICE_"));
        expect(noticeEnv, "user API に通報の知らせの環境変数が無い").toHaveLength(2);
        const iamWithoutNotice = withoutNoticeStatement(userIam);
        expect(iamWithoutNotice.length, "user API に通報の知らせの権限が無い").toBe(userIam.length - REPORT_NOTICE_STATEMENT_LINES);
        for (const file of Object.keys(MOVED)) {
            const src = read(file);
            const withNotice = REPORT_NOTICE_STACKS.includes(file);
            const env = withNotice ? userEnv : userEnv.filter((l) => !noticeEnv.includes(l));
            expect(lines(envOf(src)).sort(), file).toEqual([...env].sort());
            expect(lines(iamOf(src)), file).toEqual(withNotice ? userIam : iamWithoutNotice);
        }
    });

    it("通報の知らせ（ses:SendEmail）は、通報の口があるスタックだけが持つ", () => {
        const routes = (src: string) => allRoutes(src).filter((r) => /\/report$/.test(r));
        for (const file of [...Object.keys(MOVED), "serverless.yml"]) {
            const src = noComments(read(file));
            const hasReport = routes(src).length > 0;
            expect(src.includes("ses:SendEmail"), `${file}: 通報の口 ${hasReport ? "あり" : "なし"}`).toBe(hasReport);
            if (file !== "serverless.yml") expect(REPORT_NOTICE_STACKS.includes(file), file).toBe(hasReport);
        }
    });

    it("使っていない資源の洗い出し（unused-resources.js）が別のスタックの関数を知っている", () => {
        const js = readFileSync(join(ROOT, "scripts/unused-resources.js"), "utf8");
        for (const file of SPLIT) {
            const service = /^service: (\S+)$/m.exec(read(file))![1];
            for (const stage of ["prod", "staging"]) expect(js, `${service}-${stage}-`).toContain(`"${service}-${stage}-"`);
        }
    });

    it("移した関数は user API に残っていない", () => {
        const userHandlers = new Set([...functionBlocks(USER_YML).values()].map((b) => /handler: (\S+)/.exec(b)?.[1]));
        for (const [file, handlers] of Object.entries(MOVED)) {
            const theirs = new Set([...functionBlocks(read(file)).values()].map((b) => /handler: (\S+)/.exec(b)?.[1]));
            for (const h of handlers) {
                expect(userHandlers.has(h), `${h} が user API に残っている`).toBe(false);
                expect(theirs.has(h), `${h} が ${file} に無い`).toBe(true);
            }
        }
    });
});

describe("反映が1つの段で止まっても、ほかのスタックは出る（2026-12-01・apple-signin で 3 日止まった件）", () => {
    const wf = readFileSync(join(ROOT, ".github/workflows/deploy-api.yml"), "utf8");
    const job = wf.slice(wf.indexOf("\n  deploy-user-api:"));
    const steps = job.split(/\n {6}- (?=name: |uses: )/).slice(1);
    const deploySteps = steps.filter((st) => /npx serverless@3 deploy/.test(st));

    it("段を読めている", () => {
        expect(deploySteps.length).toBeGreaterThanOrEqual(8);
    });

    it("Apple でサインインの段はジョブの最後", () => {
        const last = steps[steps.length - 1];
        expect(last).toMatch(/^name: Serverless deploy（Apple でサインイン・別スタック）/);
        expect(last).toContain(`--config ${LAST_IN_JOB} `);
    });

    it("serverless で配る段は、どれも段ごとの時間の上限を持ち、ジョブの上限より短い", () => {
        const jobLimit = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(job)![1]);
        expect(jobLimit).toBeGreaterThan(0);
        for (const st of deploySteps) {
            const name = st.split("\n")[0];
            const m = /^ {8}timeout-minutes: (\d+)$/m.exec(st);
            expect(m, `${name} に timeout-minutes が無い`).not.toBeNull();
            expect(Number(m![1]), name).toBeLessThan(jobLimit);
        }
    });

    it("Apple でサインインの段の上限は、ほかの段を全部ふだんどおり配ったあとでもジョブの上限に収まる", () => {
        const jobLimit = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(job)![1]);
        const apple = Number(/^ {8}timeout-minutes: (\d+)$/m.exec(steps[steps.length - 1])![1]);
        // ふだんの1回は全部で 7 分前後（11-29 07:05 の成功の回・12-01 の staging の回）
        expect(apple + 8).toBeLessThanOrEqual(jobLimit);
    });
});

/**
 * serverless 3（aws-sdk v2）の問い合わせが返事を待ち続けて、Apple の段が何も出さずに6分止まった件（2026-12-02 判断・
 * run 46857721323）。(1) 問い合わせを 20 秒で切る `AWS_CLIENT_TIMEOUT` がワークフロー全体にある
 * (2) Apple の段は4分で切り、時間切れ（124）のときだけ1回だけ流し直す、を見る。
 * 外す条件: aws-sdk v3 を使う後継へ移したら、この試験ごと外す
 */
describe("serverless の問い合わせが止まっても、段の上限まで待たない（2026-12-02 判断・run 46857721323）", () => {
    const wf = readFileSync(join(ROOT, ".github/workflows/deploy-api.yml"), "utf8");
    const job = wf.slice(wf.indexOf("\n  deploy-user-api:"));
    const steps = job.split(/\n {6}- (?=name: |uses: )/).slice(1);
    const apple = steps.find((st) => st.startsWith("name: Serverless deploy（Apple でサインイン・別スタック）"))!;
    /** コメント行を落とす（注記に書いてあるだけで緑にしない） */
    const code = (src: string) => src.split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n");

    it("AWS_CLIENT_TIMEOUT はワークフロー全体の env にあり、SDK の既定（2分）より十分短い", () => {
        const top = code(wf.slice(0, wf.indexOf("\njobs:")));
        const env = top.slice(top.indexOf("\nenv:"));
        const m = /^ {2}AWS_CLIENT_TIMEOUT: "(\d+)"$/m.exec(env);
        expect(m, "ワークフローの env に AWS_CLIENT_TIMEOUT が無い").not.toBeNull();
        const ms = Number(m![1]);
        expect(ms).toBeGreaterThanOrEqual(10_000);
        expect(ms).toBeLessThanOrEqual(30_000);
        // ジョブや段で上書きして外していない
        expect(code(wf.slice(wf.indexOf("\njobs:")))).not.toMatch(/AWS_CLIENT_TIMEOUT/);
    });

    it("Apple の段は serverless を 240 秒で切って配り、段の上限は2回分より長い", () => {
        expect(apple).toBeDefined();
        const run = code(apple);
        expect(run).toMatch(/\n {12}timeout 240 npx serverless@3 deploy --verbose --config serverless\.apple-signin\.yml /);
        expect(run.match(/npx serverless@3 deploy/g)).toHaveLength(1);
        const limit = Number(/^ {8}timeout-minutes: (\d+)$/m.exec(apple)![1]);
        expect(limit * 60).toBeGreaterThanOrEqual(2 * 240 + 30);
    });

    /** 段の中の「流し直す」所だけを取り出し、serverless を差し替えて本当に流す */
    const retryBlock = (() => {
        const run = code(apple);
        const start = run.indexOf("\n          rc=0\n");
        const end = run.indexOf("\n          fi", start);
        return start > 0 && end > start ? run.slice(start, end + "\n          fi".length) : "";
    })();
    const runWith = (codes: number[]) => {
        const script = [
            "set -euo pipefail",
            `codes=(${codes.join(" ")}); n=0`,
            'deploy_apple() { n=$((n+1)); echo "call $n" >&2; return "${codes[$((n-1))]}"; }',
            retryBlock,
            'echo "calls=$n"',
        ].join("\n");
        const r = spawnSync("bash", ["-c", script], { encoding: "utf8" });
        const calls = (r.stderr.match(/^call \d+$/gm) ?? []).length;
        return { status: r.status, calls, stdout: r.stdout };
    };

    it("流し直す所を取り出せる", () => {
        expect(retryBlock).toContain("deploy_apple");
    });

    it("時間切れ（124）のときだけ1回だけ流し直し、2回目が通れば段は通る", () => {
        expect(runWith([124, 0])).toMatchObject({ status: 0, calls: 2 });
        expect(runWith([124, 0]).stdout).toContain("::warning::");
    });

    it("2回目も時間切れなら、3回目は流さずに落とす", () => {
        expect(runWith([124, 124, 0])).toMatchObject({ status: 124, calls: 2 });
    });

    it("124 以外の失敗は流し直さずにそのまま落とす", () => {
        expect(runWith([1, 0])).toMatchObject({ status: 1, calls: 1 });
    });

    it("1回目で通れば流し直さない", () => {
        expect(runWith([0, 0])).toMatchObject({ status: 0, calls: 1 });
    });
});

/**
 * 管理 API の段も、Apple の段と同じ形で止まった（2026-12-10・run 48656554953。本番で2回続けて、
 * 「Deploying photo-gallery-api」のあと何も出ないまま、ジョブの上限の 20 分まで止まった）。
 * 同じ形（`--verbose`・4分で切る・124 のときだけ1回だけ流し直す）を、本当に流して確かめる。
 * 外す条件: aws-sdk v3 を使う後継へ移したら、この試験ごと外す
 */
describe("管理 API の段も、serverless が止まったら4分で切って1回だけ流し直す（2026-12-10・run 48656554953）", () => {
    const wf = readFileSync(join(ROOT, ".github/workflows/deploy-api.yml"), "utf8");
    const job = wf.slice(wf.indexOf("\n  deploy-admin-api:"), wf.indexOf("\n  deploy-user-api:"));
    const steps = job.split(/\n {6}- (?=name: |uses: )/).slice(1);
    const admin = steps.find((st) => st.startsWith("name: Serverless deploy\n"))!;
    const code = (src: string) => src.split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n");

    it("serverless を 240 秒で切り、--verbose で配る。段の上限は2回分より長く、ジョブの上限より短い", () => {
        expect(admin).toBeDefined();
        const run = code(admin);
        expect(run).toMatch(/\n {12}timeout 240 npx serverless@3 deploy --verbose --stage /);
        expect(run.match(/npx serverless@3 deploy/g)).toHaveLength(1);
        const limit = Number(/^ {8}timeout-minutes: (\d+)$/m.exec(admin)![1]);
        const jobLimit = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(job)![1]);
        expect(limit * 60).toBeGreaterThanOrEqual(2 * 240 + 30);
        expect(limit).toBeLessThan(jobLimit);
    });

    const retryBlock = (() => {
        const run = code(admin);
        const start = run.indexOf("\n          rc=0\n");
        const end = run.indexOf("\n          fi", start);
        return start > 0 && end > start ? run.slice(start, end + "\n          fi".length) : "";
    })();
    const runWith = (codes: number[]) => {
        const script = [
            "set -euo pipefail",
            `codes=(${codes.join(" ")}); n=0`,
            'deploy_admin() { n=$((n+1)); echo "call $n" >&2; return "${codes[$((n-1))]}"; }',
            retryBlock,
            'echo "calls=$n"',
        ].join("\n");
        const r = spawnSync("bash", ["-c", script], { encoding: "utf8" });
        const calls = (r.stderr.match(/^call \d+$/gm) ?? []).length;
        return { status: r.status, calls, stdout: r.stdout };
    };

    it("流し直す所を取り出せる", () => {
        expect(retryBlock).toContain("deploy_admin");
    });

    it("時間切れ（124）のときだけ1回だけ流し直し、2回目が通れば段は通る", () => {
        expect(runWith([124, 0])).toMatchObject({ status: 0, calls: 2 });
        expect(runWith([124, 0]).stdout).toContain("::warning::");
    });

    it("2回目も時間切れなら、3回目は流さずに落とす", () => {
        expect(runWith([124, 124, 0])).toMatchObject({ status: 124, calls: 2 });
    });

    it("124 以外の失敗は流し直さずにそのまま落とす", () => {
        expect(runWith([1, 0])).toMatchObject({ status: 1, calls: 1 });
    });

    it("1回目で通れば流し直さない", () => {
        expect(runWith([0, 0])).toMatchObject({ status: 0, calls: 1 });
    });
});

describe("通報を受ける口を持つスタックは、通報の日の索引へ書ける（2026-12-18・管理画面の通報）", () => {
    // `saveReport` は通報を初めて受けたとき、`reportday#<日>` に UpdateItem する（`reportDay.ts`）。鍵の頭（LeadingKeys）で
    // 行を絞ったスタックがこれを許さないと、索引だけが AccessDenied になる（握りつぶすので通報とメールは成功し、気づけない）
    const SRC = join(API_USER, "src");
    const callers = new Set(
        readdirSync(SRC)
            .filter((n) => n.endsWith(".ts") && !n.endsWith(".d.ts"))
            .filter((n) => /\bsaveReport\(|\brecordReportDay\(/.test(readFileSync(join(SRC, n), "utf8")))
            .map((n) => n.replace(/\.ts$/, "")),
    );
    const handlerModules = (src: string) => [...noComments(src).matchAll(/^\s+handler: src\/(\w+)\./gm)].map((m) => m[1]);
    const statements = (src: string) => noComments(src).split(/\n\s*- Effect:/).slice(1);

    it("通報を保存する部品（saveReport を呼ぶファイル）を見つけている", () => {
        expect(callers.has("report")).toBe(true);
        expect(callers.has("tripShare")).toBe(true);
    });

    for (const name of SPLIT) {
        const src = read(name);
        if (!/dynamodb:LeadingKeys/.test(src)) continue;
        if (!handlerModules(src).some((m) => callers.has(m))) continue;
        it(`${name}: 鍵の頭で絞っていても、reportday#* への UpdateItem（だけ）を許す`, () => {
            const stmt = statements(src).find((s) => /^\s*Allow/.test(s) && /- reportday#\*/.test(s));
            expect(stmt, `${name} に reportday#* を許す項目が無い`).toBeDefined();
            const actions = [...(/Action:\n((?:\s+- [\w:*]+\n)+)/.exec(stmt!)?.[1] ?? "").matchAll(/- ([\w:*]+)/g)].map((m) => m[1]);
            expect(actions).toEqual(["dynamodb:UpdateItem"]);
            // 同じ項目で、ほかの行の頭を許さない（reportday だけ）
            expect([...stmt!.matchAll(/^\s+- ([\w-]+#\*)\s*$/gm)].map((m) => m[1])).toEqual(["reportday#*"]);
        });
    }
});
