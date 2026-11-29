/**
 * サイト全体の CSS（`app/globals.css` を Tailwind で書き出したもの）を、名前の変わらない
 * `public/styles/site.css` に作る（2026-11-29 判断・料金を抑えるため・owner「変更があった箇所だけデプロイ」）。
 *
 * **なぜ:** `app/layout.tsx` が `import "./globals.css"` していた間は、turbopack が中身の指紋の名前
 * （`/_next/static/chunks/<指紋>.css`）で書き出し、その名前が全頁の HTML の `<link>` と txt の `:HL[...]` に入っていた。
 * Tailwind の CSS はサイトで1枚なので、**どこか1頁に新しい class を1つ足すだけで、全頁（約3.5万件）が書き直されていた**。
 * 名前を固定して layout から `<link>` で読めば、CSS が変わっても HTML と txt は変わらない。
 *
 * **配り方:** `site.css` は HTML と同じ `no-cache`（`scripts/deploy-static-site.js` の `isRevalidatedEachTime`）。
 * 開くたびに配信元へ確かめる（変わっていなければ 304 で中身は送らない）。
 *  - **増える要求:** 頁を丸ごと開くたびに 304 の確かめが1往復増える（前は指紋の名前で1年控えていたので0）。
 *    画面の切り替え（txt を読む）では増えない。CloudFront の日本の HTTPS の要求は 1万件あたり約 0.012 ドルなので、
 *    頁を丸ごと開くのが月 10 万回なら約 0.12 ドル、100 万回でも約 1.2 ドル。書き直しを減らす分（毎回 約3.5万件の PUT が
 *    1,000 件あたり 0.0047 ドル＝1回 約 0.17 ドル）の方がずっと大きい
 *  - **減らす形を選ばなかった理由:** HTML が指す名前は変わらないので、その名前の物は毎回確かめるしかない。
 *    「固定の名前の小さな入口（`@import` で指紋の名前の本体を読む）」に分けても、入口の確かめは同じ数だけ残り、
 *    最初の表示で CSS の読み込みが1段直列に増えて遅くなる。短い `max-age` を付けると、新しい HTML に古い CSS が
 *    その間当たり、新しい class が崩れる
 *
 * **版の印:** 末尾に `:root{--jp-site-css:"<中身の指紋>"}` を足す。開いたままのタブが、頁を切り替えたときに
 * 「読み込んである CSS が、配っている CSS と同じか」を比べるのに使う（`app/components/SiteCssRefresh.tsx`）。
 *
 * **`next dev` では使わない。** 開発中は `app/layout.tsx` が今までどおり `globals.css` を読み込み、
 * 書き換えるとすぐ画面に出る（ここで作ったファイルは見ない）。
 *
 * `npm run build`（`prepare-static-build.js`）が `next build` の前に呼ぶ。単独でも `node scripts/build-site-css.js` で作れる。
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = path.resolve(__dirname, "..");
const SOURCE = path.join(root, "app", "globals.css");
const OUTPUT = path.join(root, "public", "styles", "site.css");
/** 頁から見る版の印の名前（`app/components/SiteCssRefresh.tsx` と同じ） */
const VERSION_PROPERTY = "--jp-site-css";

/** 版の印（中身の指紋 16 桁）を足した CSS を返す */
function withVersionMarker(css) {
    const version = crypto.createHash("sha256").update(css).digest("hex").slice(0, 16);
    return { css: `${css.trimEnd()}\n:root{${VERSION_PROPERTY}:"${version}"}\n`, version };
}

/** Next の既定の対象ブラウザが読めないときに使う値（next@16.4.6 の `modern-browserslist-target` と同じ） */
const FALLBACK_TARGETS = ["chrome 111", "edge 111", "firefox 111", "safari 16.4"];

/**
 * Next の既定の対象ブラウザ。Next の中のファイル（公開の道ではない）なので、版が上がって読めなくなったら
 * 上の控えの値に倒し、ビルドのログに警告を出す（CSS は作れるが、turbopack の出力とずれうる）
 */
function nextBrowserTargets(load = () => require("next/dist/shared/lib/modern-browserslist-target.js")) {
    try {
        const targets = load();
        if (Array.isArray(targets) && targets.length > 0 && targets.every((t) => typeof t === "string")) return targets;
        throw new Error(`想定の形ではない（${JSON.stringify(targets)}）`);
    } catch (e) {
        console.warn(`[build] ⚠️ Next の既定の対象ブラウザを読めないので、控えの値（${FALLBACK_TARGETS.join(", ")}）で作ります: ${e.message}`);
        return FALLBACK_TARGETS;
    }
}

/**
 * `globals.css` を Tailwind で書き出す。**turbopack が書き出していた CSS と1バイトまで同じになる組み合わせ**にしてある
 * （2026-11-29 に本番と同じ形のビルドの `_next/static/chunks/<指紋>.css` と突き合わせて決めた。違ったのは末尾の改行だけ）:
 *  1. `postcss.config.mjs` と同じ `@tailwindcss/postcss`（縮めて出す）
 *  2. turbopack と同じ lightningcss を、Next の既定の対象ブラウザ（`modern-browserslist-target`）で通す。
 *     メディアクエリは古い書き方（`min-width:`）に直す（`Features.MediaQueries`。turbopack の出力がそうなっている。
 *     範囲の書き方 `width>=` は iOS 16.4 より前の Safari で効かない）
 *  3. Tailwind の版の注記（`/*! tailwindcss … *\/`）を外す（turbopack の出力に無い）
 */
async function compileSiteCss(source = SOURCE) {
    const postcss = require("postcss");
    const tailwind = require("@tailwindcss/postcss");
    const { transform, browserslistToTargets, Features } = require("lightningcss");
    const browserslist = require("browserslist");
    const targets = nextBrowserTargets();
    // `base` は Tailwind が class を探す起点。turbopack はリポジトリの直下で動かすので、同じにする
    // （.gitignore の物は見ない＝作った `public/styles/site.css` 自身や `out/` は拾わない）
    const compiled = await postcss([tailwind({ base: root, optimize: true })])
        .process(fs.readFileSync(source, "utf8"), { from: source });
    const { code } = transform({
        filename: "site.css",
        code: Buffer.from(compiled.css),
        minify: true,
        targets: browserslistToTargets(browserslist(targets)),
        include: Features.MediaQueries,
    });
    return code.toString().replace(/^\/\*![^*]*\*\/\s*/, "");
}

async function main() {
    const { css, version } = withVersionMarker(await compileSiteCss());
    fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
    fs.writeFileSync(OUTPUT, css);
    console.log(`[build] サイトの CSS を作りました: ${path.relative(root, OUTPUT)}（${css.length} バイト・版 ${version}）`);
}

if (require.main === module) {
    main().catch((e) => {
        console.error("[build] サイトの CSS を作れませんでした:", e);
        process.exit(1);
    });
}

module.exports = { compileSiteCss, withVersionMarker, nextBrowserTargets, FALLBACK_TARGETS, VERSION_PROPERTY, OUTPUT };
