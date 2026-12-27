// 404 ページからの自動リダイレクト先を決める純関数。
// 静的エクスポートではビルド後に増えた写真/ユーザーの個別ページが存在しないため、
// クエリパラメータ版のURLに振り替えて表示を救済する。
//
// 集約ページ（/tag /location /category /camera）も同じ問題を持つ。写真を編集して
// 新しいタグや撮影地を付けると、その写真のページにはリンクが出るのに、
// 次のビルド（最大6時間後）までリンク先が存在せずハード404になる。
// **「さがす」（/search）が ?tags= / ?category= / ?q= で絞り込める**ので、
// そこへ振り替える（lib/hooks/useGallery.ts の readFiltersFromUrl が読む）。
//
// **トップではなく /search。** トップは1列のカードフィードになり、
// 絞り込みの欄を持たない（owner の新デザイン）——振り替えた先で
// 「なぜこの一覧なのか」も「どう外すのか」も見えなくなる。
// **写真と利用者の救済はトップのまま**（あちらはモーダルとクエリ版の
// プロフィールで、絞り込みとは別の仕組み）。
//
// 2026-12-21 判断: 振り替えを JS の束が付いてから（useEffect）行っていたので、投稿したての写真や人のリンクを開くと
// 「ページが見つかりません」が一瞬見えていた。404 の殻（`app/not-found.tsx`）が本文より前に置く小さなスクリプト
// （`notFoundRedirectScript`）で、描く前に移す。規則は下の表1つだけにし、関数とスクリプトの両方がこの表を読む
// （2か所に書かない。食い違わないことは試験で突き合わせる）。

/** [パスの形, 行き先の頭, 片をデコードしてから入れるか] */
type Rule = readonly [pattern: RegExp, prefix: string, decode: boolean];

const RULES: readonly Rule[] = [
    [/^\/photo\/([^/]+?)(?:\.html)?\/?$/, "/?photo=", false],
    [/^\/users\/([^/]+?)(?:\.html)?\/?$/, "/users?id=", false],
    [/^\/tag\/([^/]+?)(?:\.html)?\/?$/, "/search?tags=", true],
    // 機材ページも同じ振り替え。**`/?q=` に落とすので、検索の haystack に
    // カメラ名が入っていることが対になる**（`lib/hooks/useGallery.ts`）。
    // 無いと振り替えた先が必ず0件になる（撮影地で一度踏んだ形）。
    [/^\/camera\/([^/]+?)(?:\.html)?\/?$/, "/search?q=", true],
    [/^\/category\/([^/]+?)(?:\.html)?\/?$/, "/search?category=", true],
    // 撮影地は専用のフィルタが無いのでフリーワード検索に載せる
    // （useGallery の query は location も対象にしている）
    [/^\/location\/([^/]+?)(?:\.html)?\/?$/, "/search?q=", true],
];

export function resolveNotFoundRedirect(pathname: string): string | null {
    for (const [pattern, prefix, decode] of RULES) {
        const m = pathname.match(pattern);
        if (m && m[1]) return prefix + encodeURIComponent(decode ? decodeSlug(m[1]) : m[1]);
    }
    return null;
}

/** パス片は percent-encoded で来る。フィルタ値は生の文字列なので戻す。 */
function decodeSlug(slug: string): string {
    try {
        return decodeURIComponent(slug);
    } catch {
        return slug;
    }
}

/**
 * **場所ごとの戻る道**（板 Errors_404_sp_section・2026-12-26）。404 の主のボタンを、開こうとした頁の一覧へ戻す道に替える。
 * 静的な 404 は1枚なので、どの場所かは描く前のスクリプトが `<html>` に印を付け、CSS が見せる物を選ぶ
 * （JS の無い人には印が付かず「ホームに戻る」が見える）。写真、人、集約の頁は、振り替えても移れなかったときだけ見える
 */
export const NOT_FOUND_SECTIONS = [
    { key: "spots", pattern: /^\/(?:spots|food)(?:\/|$)/, href: "/spots", label: "観光スポットを探す" },
    { key: "learn", pattern: /^\/learn(?:\/|$)/, href: "/learn", label: "教科書の目次を見る" },
    { key: "today", pattern: /^\/today(?:\/|$)/, href: "/today", label: "地域を選び直す" },
    { key: "search", pattern: /^\/(?:photo|users|tag)(?:\/|$)/, href: "/search", label: "写真や人を探す" },
    { key: "category", pattern: /^\/category(?:\/|$)/, href: "/category", label: "カテゴリの一覧を見る" },
    { key: "location", pattern: /^\/location(?:\/|$)/, href: "/location", label: "撮影地の一覧を見る" },
    { key: "camera", pattern: /^\/camera(?:\/|$)/, href: "/camera", label: "カメラの一覧を見る" },
] as const;
export type NotFoundSection = (typeof NOT_FOUND_SECTIONS)[number]["key"] | "home";

export function notFoundSection(pathname: string): NotFoundSection {
    return NOT_FOUND_SECTIONS.find((s) => s.pattern.test(pathname))?.key ?? "home";
}

/** どの場所の 404 か（`<html>` の上）。無ければ「home」 */
export const NOT_FOUND_SECTION_ATTR = "data-nf-section";
/** どの場所のときに見せるか（空白で区切って並べる） */
export const NOT_FOUND_FOR_ATTR = "data-nf-for";

/** `except` 以外のどの場所でも見せる、の値 */
export function shownExcept(except: NotFoundSection): string {
    return ["home", ...NOT_FOUND_SECTIONS.map((s) => s.key)].filter((k) => k !== except).join(" ");
}

/** 振り替える形のパスだと分かった印（`<html>` の上）。印がある間は 404 の文を隠して骨組みを出す */
export const NOT_FOUND_REDIRECT_ATTR = "data-nf-redirect";
/** 印がある間は隠す（404 の文） */
export const HIDE_WHEN_REDIRECTING_ATTR = "data-hide-when-redirecting";
/** 印がある間だけ出す（骨組み） */
export const SHOW_WHEN_REDIRECTING_ATTR = "data-show-when-redirecting";
/**
 * 移れなかったときに骨組みのままにしない。この時間が過ぎてもまだこの頁にいたら印を外し、404 の文に戻す
 * （`lib/utils/signedInHint.ts` の `HINT_FALLBACK_MS` と同じ考え）
 */
export const NOT_FOUND_REDIRECT_FALLBACK_MS = 6000;

/** JS の無い人には印が付かないので、いつも 404 の文が見える */
export const NOT_FOUND_REDIRECT_CSS =
    `[${SHOW_WHEN_REDIRECTING_ATTR}]{display:none}`
    + `html[${NOT_FOUND_REDIRECT_ATTR}] [${SHOW_WHEN_REDIRECTING_ATTR}]{display:block}`
    + `html[${NOT_FOUND_REDIRECT_ATTR}] [${HIDE_WHEN_REDIRECTING_ATTR}]{display:none!important}`
    + `html:not([${NOT_FOUND_SECTION_ATTR}]) [${NOT_FOUND_FOR_ATTR}]:not([${NOT_FOUND_FOR_ATTR}~="home"]){display:none!important}`
    + NOT_FOUND_SECTIONS.map(({ key }) =>
        `html[${NOT_FOUND_SECTION_ATTR}="${key}"] [${NOT_FOUND_FOR_ATTR}]:not([${NOT_FOUND_FOR_ATTR}~="${key}"]){display:none!important}`).join("");

/**
 * 描く前に走らせる1行。規則は `RULES` を JSON にして埋める（`resolveNotFoundRedirect` と同じ表）。
 * `<` は `\u003c` にして、`</script>` で抜けられないようにする。本体にも `<` を書かない（HTML として読まれても崩れないように）
 */
export function notFoundRedirectScript(): string {
    const table = JSON.stringify(RULES.map(([pattern, prefix, decode]) => [pattern.source, prefix, decode ? 1 : 0]))
        .replace(/</g, "\\u003c");
    const sections = JSON.stringify(NOT_FOUND_SECTIONS.map(({ pattern, key }) => [pattern.source, key])).replace(/</g, "\\u003c");
    return `try{var R=${table},p=location.pathname,d=document.documentElement,S=${sections};`
        + `for(var j=0;j!=S.length;j++){if(new RegExp(S[j][0]).test(p)){d.setAttribute("${NOT_FOUND_SECTION_ATTR}",S[j][1]);break}}`
        + `for(var i=0;i!=R.length;i++){var m=p.match(new RegExp(R[i][0]));`
        + `if(m&&m[1]){var s=m[1];if(R[i][2]){try{s=decodeURIComponent(s)}catch(e){}}`
        + `d.setAttribute("${NOT_FOUND_REDIRECT_ATTR}","");`
        + `setTimeout(function(){d.removeAttribute("${NOT_FOUND_REDIRECT_ATTR}")},${NOT_FOUND_REDIRECT_FALLBACK_MS});`
        + `location.replace(R[i][1]+encodeURIComponent(s));break}}}catch(e){}`;
}
