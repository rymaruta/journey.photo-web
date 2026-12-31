/** `value` を先頭に足した・除いた一覧。変わらなければ null（`updateUserList` は書き込みを省く） */
export function toggled(list: string[], value: string, add: boolean): string[] | null {
    if (list.includes(value) === add) return null;
    return add ? [value, ...list] : list.filter((x) => x !== value);
}
