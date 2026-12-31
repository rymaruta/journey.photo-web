// lib/utils/returnState.ts
//
// **「戻る」で帰ってきたときだけ、見ていた形を戻す**ための控え（2026-12-21）。
//
// 頁を1つ開いて戻ると、画面の中だけで持っている状態（地図の検索語と絞り込み、プロフィールの札）は
// 作り直されて消えていた。URL に持たせると、共有や検索に余計な形が混じるので、`sessionStorage`
// （このタブの間だけ）に控える。
//
// 控えがあるだけでは戻さない。メニューから新しく開いた人に、前に打った語が残って見えるため。
// 戻すのは**履歴を動いてきたとき**だけで、次の2つで見分ける（履歴の state には書かない。Next の内部の鍵を
// 潰すと、戻ったときに頁ごと読み直しになる・`historyState.ts`）:
//
//   1. サイトの中の移動: 「戻る」「進む」のときだけ `popstate` が来る（リンクを押した移動では来ない）
//   2. 頁ごと読み込んで戻ったとき: ブラウザの記録（`PerformanceNavigationTiming.type`）が `back_forward`
//
// どちらも1回使ったら消す。すべて try/catch（控えが使えない環境でも画面は今までどおり動く）。

/** 「戻る」「進む」で着いた所（道と `?` の後ろ）。使ったら null に戻す */
let poppedTo: string | null = null;
/** この文書の開き方（2 の見分け）をもう使ったか。使えるのは、最初に描いた頁の1回だけ */
let documentUsed = false;

const here = () => window.location.pathname + window.location.search;

if (typeof window !== "undefined") {
    window.addEventListener("popstate", () => { poppedTo = here(); });
}

/** いま描いた頁（`at`）が、履歴を戻って（進んで）着いた頁か。**1回の表示につき1回だけ**呼ぶ */
export function takeCameBack(at: string = here()): boolean {
    const popped = poppedTo;
    poppedTo = null;
    const first = !documentUsed;
    documentUsed = true;
    if (popped !== null) return popped === at;
    if (!first) return false;
    try {
        const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
        if (nav?.type !== "back_forward") return false;
        const opened = new URL(nav.name);
        return opened.pathname + opened.search === at;
    } catch {
        return false;
    }
}

/** `takeCameBack` と同じ見分けを、**使い切らずに**見る（同じ頁に何個もある部品用）。頁の中の移動だけ */
export function peekCameBack(at: string = here()): boolean { return poppedTo === at; }

/** その頁を離れるとき。頁の中の `#` への移動でも `popstate` は来るので、残っていれば消す */
export function forgetCameBack(at: string): void {
    if (poppedTo === at) poppedTo = null;
}

export function currentPlace(): string { return here(); }

export function readReturnState(key: string): unknown {
    try {
        const raw = window.sessionStorage.getItem(key);
        return raw ? JSON.parse(raw) as unknown : null;
    } catch { return null; }
}

export function writeReturnState(key: string, json: string): void {
    try { window.sessionStorage.setItem(key, json); } catch { /* 控えられなくても画面は動く */ }
}

/**
 * 次に開く頁（`at`）へ、初めの状態を1回だけ渡す（「探す」の0件から、打った語を地図へ）。URL に語を残さない。
 * 行き先は `takeCameBack` で受け取るので、「戻る」で帰ってきたときと同じに戻る。**すぐ後に同じタブで移るときだけ**呼ぶ
 */
export function handToNextPage(at: string, key: string, value: unknown): void {
    writeReturnState(key, JSON.stringify(value));
    poppedTo = at;
}

/** 試験だけ */
export function resetReturnStateForTest(): void {
    poppedTo = null;
    documentUsed = false;
}
