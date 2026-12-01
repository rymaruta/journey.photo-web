#!/usr/bin/env node
/**
 * 「Apple でサインイン」のスタックを配る前の確かめ（読むだけ・`deploy-api.yml` の Apple の段の頭で流す）。
 *
 * 2段目（`events` の `existing: true` を外した形）を配ると、CloudFormation は雛形から外れたカスタムリソース
 * `AppleAuthChallengeCustomCognitoUserPool1` を消す。そのとき `DeletionPolicy: Retain` が付いていないと、
 * serverless の消す処理が走り、プールからトリガー3つ（Define・Create・Verify）と呼び出し許可を外す（利用者が
 * Apple と Google で入れなくなる）。1段目（Retain を付けた形）が配られていないうちは、ここで段を止める。
 *
 * 標準入力に `aws cloudformation get-template --query TemplateBody --output json` の出力を受ける。
 * スタックがまだ無いとき（新しい環境）は、段のほうで「無い」と判断してここを呼ばない。
 *
 *   aws cloudformation get-template ... | node scripts/apple-retain-guard.js
 */

const RESOURCE = "AppleAuthChallengeCustomCognitoUserPool1";

/**
 * 今のスタックの雛形で、カスタムリソースがどうなっているか（純関数）。
 * @param {unknown} body get-template の TemplateBody（JSON の雛形は CLI がオブジェクトにする。文字列で来たら JSON として読む）
 * @returns {"absent" | "retain" | "unsafe"}
 */
function retainState(body) {
    let tpl = body;
    if (typeof tpl === "string") tpl = JSON.parse(tpl);
    if (!tpl || typeof tpl !== "object" || !tpl.Resources || typeof tpl.Resources !== "object") {
        throw new Error("雛形の Resources を読めませんでした");
    }
    const r = tpl.Resources[RESOURCE];
    if (!r) return "absent";
    return r.DeletionPolicy === "Retain" ? "retain" : "unsafe";
}

function main() {
    let input = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => { input += d; });
    process.stdin.on("end", () => {
        let state;
        try {
            state = retainState(JSON.parse(input));
        } catch (e) {
            console.error(`::error::今のスタックの雛形を読めませんでした（${e.message}）。トリガーを外さないよう、ここで止めます`);
            process.exit(1);
        }
        if (state === "unsafe") {
            console.error(`::error::今のスタックの ${RESOURCE} に DeletionPolicy: Retain がありません。`
                + "このまま配るとプールからトリガー3つが外れるので止めます。先に1段目（Retain を付けた形）を配ってください");
            process.exit(1);
        }
        console.log(state === "retain"
            ? `今のスタックの ${RESOURCE} は Retain なので、外してもトリガーは残る。進みます`
            : `今のスタックに ${RESOURCE} は無いので、進みます`);
    });
}

module.exports = { RESOURCE, retainState };
if (require.main === module) main();
