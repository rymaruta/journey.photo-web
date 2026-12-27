import { fireEvent, screen, within } from "@testing-library/react";

/**
 * 自分の写真の「…」（固定、公開、編集、削除）を開いて選ぶ。以前は写真の四隅の丸いボタンだったので、
 * `title` で直に押していた（2026-12-26 に写真の上から外した）
 */
const CARD_MENU = /の操作（固定、公開、編集、削除）$/;
export const cardMenus = () => screen.queryAllByRole("button", { name: CARD_MENU });
/** いま「固定中」の写真の数の行 */
export const pinnedCards = () => Array.from(document.querySelectorAll('[data-testid="own-photo-state"][data-pinned]'));

const open = (button: HTMLElement) => {
    fireEvent.click(button);
    return within(screen.getByRole("menu"));
};

/** その項目を持つ写真の「…」（見たあとは閉じる） */
export function cardsWith(item: string): HTMLElement[] {
    return cardMenus().filter((b) => {
        const has = open(b).queryByRole("menuitem", { name: item }) !== null;
        fireEvent.click(b);
        return has;
    });
}

/** その項目を持つ `n` 番目の写真で、その項目を選ぶ */
export function choose(item: string, n = 0): void {
    const card = cardsWith(item)[n];
    if (!card) throw new Error(`「${item}」を持つ写真が無い`);
    fireEvent.click(open(card).getByRole("menuitem", { name: item }));
}
