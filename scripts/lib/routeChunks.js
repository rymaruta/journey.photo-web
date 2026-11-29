/**
 * `out/_next/static/` のモジュールと塊（JS・CSS・字）のうち、**2つ以上の頁の型（route）が読むもの**を、実際の参照から数えて決める
 * （2026-11-29 判断・料金を抑えるため・owner「変更があった箇所だけデプロイ」）。`stableBuildId.js` がビルドIDの指紋にするのに使う。
 *
 * **なぜ:** ビルドIDは `_next/static` の全部の指紋だったので、1頁のコードを変えただけでビルドIDが変わり、
 * ビルドIDの入った全頁（HTML と txt・約3.5万件）が S3 に書き直されていた。1つの頁の型だけが読むモジュールは、
 * ほかの頁の型を開いているタブとは混ざらないので、ビルドIDを変えなくてよい
 * （2026-11-29 の本番と同じ形のビルドで、571 個のうち 64 個。撮影スポットの頁の部品を1つ変えて確かめると、
 * ビルドIDは同じで、変わったのは `/spots/[slug]` の頁だけだった）。
 *
 * **ビルドIDを固定しない理由（混ざる仕組み）:** turbopack の土台は、同じ番号のモジュールを2回目以降は登録しない
 * （`turbopack-*.js` の `registerChunk`: `t.has(r)||t.set(r,i)`）。番号はモジュールの場所で決まり、中身では変わらない。
 * だから「開いているタブがもう登録したモジュール」の中身が変わったときは、ビルドIDを変えて頁を丸ごと読み直させる。
 *
 * **数え方（名前から推し量らない）:**
 *  1. 頁: `out/` の HTML と txt を、`.next/prerender-manifest.json` の `srcRoute` で頁の型に分ける
 *     （`spots/abukumado.html`・`spots/abukumado.txt`・`spots/abukumado/__next.*.txt` → `/spots/[slug]`）。
 *     分けられない頁（404.html など）と、頁でない文字のファイル（sw.js・JSON・`_next/static/<ビルドID>/` など）は
 *     「型の分からない読み手」として数え、そこから読まれる塊は共通の扱いにする
 *  2. 参照: 頁と塊の中の文字から、塊のファイル名（`0vubw9yw9a3vn.js` など）を全部拾い、塊から塊へもたどる
 *     （動的な import の `"static/chunks/….js"`、CSS の `url(../media/….woff2)`）。拾いすぎは「共通」に倒れるだけで安全
 *  3. モジュール: JS の塊を `vm` の中で動かし（`TURBOPACK.push` の引数だけを受け取り、モジュールを作る関数は呼ばない）、塊に入っている
 *     モジュールの番号を出す。**同じモジュールが別の塊に写されていても**、番号ごとに読む頁の型を合わせて数える
 *     縮めたときの短い名前は塊ごとに違うので、名前の付け方を除いた形でくらべる（`canonicalSource`）
 *  4. 指紋に入れるのは、2つ以上の型（か、型の分からない読み手）が読む**モジュールの番号と中身**と、
 *     読めない形の JS の塊・2つ以上の型が読む CSS と字の、塊の中身と、
 *     1つの型だけのモジュールを頁が指す「番号と export 名」の組（開いたままのタブが落ちないため・`stableBuildId.js`）。
 *     turbopack は共通のモジュールを頁ごとの塊に写すので（2026-11-29 の本番と同じ形のビルドで 570 個中 192 個が2つ以上の塊にあった）、
 *     塊ごとに数えると、頁の型だけの塊がほとんど無くなる。混ざるのはモジュールの番号の単位なので、番号の単位で数える
 *
 * **迷ったら全部の指紋（今までどおり）に戻す:** manifest が読めない・頁を型に分けられない・頁の型が2つ未満、など。
 * 読めない JS の塊（形が違う）や、どこからも参照の見つからない塊は、共通の扱い（指紋に入れる）にする。
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

/** ビルドIDが入りうる、文字のファイル（`stableBuildId.js` の置き換えと、ここでの参照の拾い出しが使う） */
const TEXT_EXT = new Set([".html", ".txt", ".js", ".json", ".css", ".xml", ".webmanifest", ".map", ".rsc", ".meta"]);
/** 型の分からない読み手（ここから読まれる塊は共通の扱い） */
const UNKNOWN = "\0unknown";
/**
 * RSC のクライアント参照 `I[番号,[塊…],"export 名"…]`（txt はそのまま、HTML の中は `\"` に包まれている）。
 * 番号は数字（今の turbopack の本番）か、引用符に包まれた文字（`I["abc",…]`・2026-11-29 判断で拾い漏れないように足した）。
 * export 名は空（`""`・名前空間ごと）や、別の行を指す `"$37"` もある（本番の txt で見た）
 */
const CLIENT_REF = /I\[(\d+|\\?"[^"\\]+\\?"),\[[^\]]*\],\\?"([^"\\]*)\\?"/y;
/** RSC の行の頭（`13:I[`）。txt は行の頭、HTML の中は `"` か `\n` のあと */
const CLIENT_ROW = /(?:^|\n|\\n|")[0-9a-f]+:I\[/g;

/**
 * 文字の中のクライアント参照（番号と export 名）を全部拾う。番号の引用符は外す（`moduleReaders` の鍵とそろえる）。
 * `13:I[` の行なのに形が読めない物があれば null（拾い漏れたまま指紋を作らない・呼び出し側が全部の指紋に倒す）
 */
function clientRefsIn(text) {
    const refs = [];
    for (const row of text.matchAll(CLIENT_ROW)) {
        CLIENT_REF.lastIndex = row.index + row[0].length - 2; // `I[` の位置
        const m = CLIENT_REF.exec(text);
        if (!m) return null;
        refs.push([m[1].replace(/^\\?"|\\?"$/g, ""), m[2]]);
    }
    return refs;
}
/** 塊のファイル名らしい文字の並び（前後は名前に使わない字で区切られている） */
const NAME_TOKEN = /[A-Za-z0-9_~.-]+\.(?:js|css|woff2?|ttf|otf|eot|png|jpe?g|gif|svg|webp|avif|ico|wasm|json|map|txt)/g;

function walk(dir, base = dir, out = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full, base, out);
        else out.push(path.relative(base, full).split(path.sep).join("/"));
    }
    return out;
}

/**
 * `out/` の中の頁のファイル（HTML・txt）から、その頁の URL を出す。頁の形でなければ null。
 *  - `index.html` → `/`、`spots/abukumado.html`・`.txt` → `/spots/abukumado`
 *  - `spots/abukumado/__next.spots.$d$slug.__PAGE__.txt`（区切りの先読みの txt）→ `/spots/abukumado`、`__next._tree.txt` → `/`
 */
function pageUrlOf(rel) {
    const ext = path.posix.extname(rel);
    if (ext !== ".html" && ext !== ".txt") return null;
    if (rel.startsWith("_next/")) return null;
    const dir = path.posix.dirname(rel);
    const base = path.posix.basename(rel, ext);
    if (base.startsWith("__next.")) return dir === "." ? "/" : `/${dir}`;
    if (dir === ".") return base === "index" ? "/" : `/${base}`;
    return `/${dir}/${base}`;
}

/** `.next/prerender-manifest.json` から「頁の URL → 頁の型」。読めなければ null */
function loadRouteTypes(nextDir) {
    try {
        const { routes } = JSON.parse(fs.readFileSync(path.join(nextDir, "prerender-manifest.json"), "utf8"));
        if (!routes || typeof routes !== "object") return null;
        const map = new Map();
        for (const [url, r] of Object.entries(routes)) map.set(url, (r && r.srcRoute) || url);
        return map;
    } catch {
        return null;
    }
}

/**
 * JS の塊に入っているモジュール（番号 → 作る関数の文）。**作る関数は呼ばない**——`TURBOPACK.push([塊, 番号…, 作る関数, …])` の
 * 引数を受け取るだけ。この形でなければ null（塊ごと共通の扱いにする）。
 * 1つの関数を複数の番号が使うこともある（`番号, 番号, 関数`）。
 */
function chunkModules(code) {
    const pushed = [];
    const sandbox = { TURBOPACK: { push: (entry) => { pushed.push(entry); } } };
    try {
        vm.runInNewContext(code, sandbox, { timeout: 5000 });
    } catch {
        return null;
    }
    if (pushed.length === 0) return null;
    const modules = new Map();
    for (const entry of pushed) {
        if (!Array.isArray(entry) || entry.length < 3 || typeof entry[entry.length - 1] !== "function") return null;
        // 先頭は塊そのもの（document.currentScript）。そのあとは「番号…, 関数」の繰り返し
        let ids = [];
        for (let i = 1; i < entry.length; i++) {
            const v = entry[i];
            if (typeof v === "function") {
                if (ids.length === 0) return null;
                const source = Function.prototype.toString.call(v);
                for (const id of ids) {
                    if (!modules.has(id)) modules.set(id, []);
                    modules.get(id).push(source);
                }
                ids = [];
            } else if (typeof v === "number" || typeof v === "string") {
                ids.push(String(v));
            } else {
                return null;
            }
        }
    }
    return modules;
}

/**
 * モジュールの文を「名前の付け方を除いた形」にそろえる。**縮めるときの短い名前は塊ごとに違う**
 * （2026-11-29 の本番と同じ形のビルドで、2つ以上の塊にあるモジュール 192 個のうち 174 個が、`n`/`a`/`s` のような
 * 名前だけ違っていた。塊の中の別のモジュールを変えると、同じ共通のモジュールの名前も変わりうる）。
 * 関数の中で宣言された名前（引数・変数・関数）だけを、出てくる順に `$0`, `$1`… へ置き換える。
 * 外の名前（`document` など）・プロパティの名前・文字列は変えない。`{i}` の略記は `{i:$5}` に、`{i=1}` は `{i:$5=1}` に開く（キーの名前は残す）。
 * 読めない文は、そのまま返す（違いを見逃さない側）。
 */
function canonicalSource(source) {
    const acorn = require("acorn");
    const eslintScope = require("eslint-scope");
    const code = `(${source})`;
    let ast;
    try {
        ast = acorn.parse(code, { ecmaVersion: "latest", sourceType: "script", ranges: true });
    } catch {
        return source;
    }
    const scopes = eslintScope.analyze(ast, { ecmaVersion: 2022, sourceType: "script" }).scopes;
    const shorthand = new Set();
    (function visit(node) {
        if (node.type === "Property" && node.shorthand) {
            // `{a}` と、既定値つきの `{a=1}`（分割代入。value は AssignmentPattern で、left が名前）
            const id = node.value.type === "AssignmentPattern" ? node.value.left : node.value;
            if (id.type === "Identifier") shorthand.add(id.range[0]);
        }
        for (const key of Object.keys(node)) {
            const v = node[key];
            if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === "string") visit(c); }
            else if (v && typeof v.type === "string") visit(v);
        }
    })(ast);
    const occurrences = [];
    for (const scope of scopes) {
        if (scope.type === "global") continue;
        for (const variable of scope.variables) {
            const ids = new Set(variable.identifiers);
            for (const ref of variable.references) ids.add(ref.identifier);
            for (const id of ids) occurrences.push({ start: id.range[0], end: id.range[1], name: id.name, variable });
        }
    }
    occurrences.sort((a, b) => a.start - b.start);
    const names = new Map();
    let out = "";
    let pos = 0;
    for (const o of occurrences) {
        if (o.start < pos) continue; // 同じ識別子を2つの変数から見ている（引数の既定値の中など）。先の方だけ置き換える
        if (!names.has(o.variable)) names.set(o.variable, `$${names.size}`);
        const canonical = names.get(o.variable);
        out += code.slice(pos, o.start) + (shorthand.has(o.start) ? `${o.name}:${canonical}` : canonical);
        pos = o.end;
    }
    return out + code.slice(pos);
}

/** 文字の中に出てくる塊（`_next/static/` からの相対の名前）を拾う */
function makeRefFinder(staticFiles) {
    const byName = new Map();
    for (const f of staticFiles) {
        const name = path.posix.basename(f);
        if (!byName.has(name)) byName.set(name, []);
        byName.get(name).push(f);
    }
    return (text, into) => {
        for (const m of text.matchAll(NAME_TOKEN)) {
            const hit = byName.get(m[0]);
            if (hit) for (const f of hit) into.add(f);
        }
        return into;
    };
}

/**
 * ビルドIDの指紋に入れるもの（2つ以上の頁の型が読むもの）を決める。
 * 戻り値: `{ ok: true, entries: 指紋に入れる行（並べ済み）, privateModules: 1つの型だけのモジュールの数, modules, routes }`、
 * 迷うときは `{ ok: false, reason }`。塊は `_next/static/` からの相対（`chunks/0vubw9yw9a3vn.js`）。
 */
function sharedFingerprintEntries(outDir, { nextDir, buildId }) {
    const routeTypes = loadRouteTypes(nextDir);
    if (!routeTypes) return { ok: false, reason: "prerender-manifest.json を読めない" };

    const staticDir = path.join(outDir, "_next", "static");
    if (!fs.existsSync(staticDir)) return { ok: false, reason: "out/_next/static が無い" };
    const staticFiles = walk(staticDir).filter((f) => !f.startsWith(`${buildId}/`));
    const findRefs = makeRefFinder(staticFiles);

    // 1. 読み手（頁の型 or 型の分からない読み手）ごとに、直に参照する塊
    const direct = new Map();
    const addDirect = (reader, refs) => {
        if (refs.size === 0) return;
        if (!direct.has(reader)) direct.set(reader, new Set());
        const set = direct.get(reader);
        for (const r of refs) set.add(r);
    };
    let pages = 0;
    /** 頁が指すクライアント参照（番号と export 名）。HTML の中では `\"` に包まれている */
    const clientRefs = new Set();
    const staticSet = new Set(staticFiles.map((f) => `_next/static/${f}`));
    for (const rel of walk(outDir)) {
        if (staticSet.has(rel)) continue; // 塊どうしの参照は下でたどる
        if (!TEXT_EXT.has(path.posix.extname(rel))) continue;
        const text = fs.readFileSync(path.join(outDir, rel), "utf8");
        const url = pageUrlOf(rel);
        let reader = UNKNOWN;
        if (url !== null) {
            const type = routeTypes.get(url) ?? routeTypes.get(safeDecode(url));
            if (type) { reader = type; pages++; }
        }
        addDirect(reader, findRefs(text, new Set()));
        const refs = clientRefsIn(text);
        if (!refs) return { ok: false, reason: `クライアント参照の形が読めない（${rel}）` };
        for (const [id, name] of refs) clientRefs.add(`${id}\0${name}`);
    }
    const knownRoutes = [...direct.keys()].filter((k) => k !== UNKNOWN);
    if (pages === 0) return { ok: false, reason: "頁を頁の型に分けられない" };
    if (knownRoutes.length < 2) return { ok: false, reason: `塊を読む頁の型が ${knownRoutes.length} つしか無い` };

    // 2. 塊から塊への参照（動的な import・CSS の字）と、JS の塊の中のモジュール
    const edges = new Map();
    const modulesOf = new Map();
    for (const f of staticFiles) {
        const ext = path.posix.extname(f);
        if (!TEXT_EXT.has(ext)) continue;
        const text = fs.readFileSync(path.join(staticDir, f), "utf8");
        const refs = findRefs(text, new Set());
        refs.delete(f);
        edges.set(f, refs);
        if (ext === ".js") modulesOf.set(f, chunkModules(text));
    }

    // 3. 塊ごとに、読む読み手（たどった先まで）
    const readers = new Map(staticFiles.map((f) => [f, new Set()]));
    for (const [reader, starts] of direct) {
        const seen = new Set();
        const stack = [...starts];
        while (stack.length) {
            const f = stack.pop();
            if (seen.has(f)) continue;
            seen.add(f);
            readers.get(f).add(reader);
            for (const next of edges.get(f) ?? []) stack.push(next);
        }
    }
    const onlyRouteOf = (set) => {
        if (set.size !== 1) return null; // 共通・どこからも見つからない
        const [r] = set;
        return r === UNKNOWN ? null : r;
    };

    // 4. モジュールごとに、読む読み手（同じモジュールが別の塊に写されていても合わせる）
    const moduleReaders = new Map();
    const moduleSources = new Map();
    for (const [f, modules] of modulesOf) {
        if (!modules) continue;
        for (const [id, sources] of modules) {
            if (!moduleReaders.has(id)) { moduleReaders.set(id, new Set()); moduleSources.set(id, new Set()); }
            for (const r of readers.get(f)) moduleReaders.get(id).add(r);
            for (const src of sources) moduleSources.get(id).add(src);
        }
    }

    // 5. 指紋に入れるもの
    //  - JS の塊（読めた形）: 中のモジュールのうち、1つの型だけが読むもの以外の「番号と関数の文」
    //    （塊の名前や並びは入れない。共通のモジュールの中身が同じなら、どの塊に写されていても混ざって困らない）
    //  - 読めない形の JS: 塊の中身まるごと
    //  - CSS・字など: 1つの型だけが読むもの以外の、塊の中身まるごと
    const entries = new Set();
    let privateModules = 0;
    const digest = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
    for (const f of staticFiles) {
        const modules = path.posix.extname(f) === ".js" ? modulesOf.get(f) : undefined;
        if (modules) continue; // 読めた JS は、下でモジュールごとに入れる
        if (modules === undefined && onlyRouteOf(readers.get(f))) continue; // 1つの型だけが読む CSS・字
        entries.add(`file\0${f}\0${digest(fs.readFileSync(path.join(staticDir, f)))}`);
    }
    // 1つの型だけのモジュールは中身を入れない代わりに、頁が指す export 名を入れる（`stableBuildId.js` の「落ちる形は防ぐ」）
    for (const ref of clientRefs) {
        const [id] = ref.split("\0");
        if (moduleReaders.has(id) && onlyRouteOf(moduleReaders.get(id))) entries.add(`export\0${ref}`);
    }
    for (const [id, set] of moduleReaders) {
        if (onlyRouteOf(set)) { privateModules++; continue; }
        for (const src of moduleSources.get(id)) entries.add(`module\0${id}\0${digest(canonicalSource(src))}`);
    }
    return { ok: true, entries: [...entries].sort(), privateModules, modules: moduleReaders.size, routes: knownRoutes.length };
}

function safeDecode(s) {
    try { return decodeURIComponent(s); } catch { return s; }
}

module.exports = { sharedFingerprintEntries, clientRefsIn, chunkModules, canonicalSource, pageUrlOf, walk, TEXT_EXT };
