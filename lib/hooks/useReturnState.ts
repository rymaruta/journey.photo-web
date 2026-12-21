"use client";

import { useEffect, useLayoutEffect } from "react";
import { currentPlace, forgetCameBack, readReturnState, takeCameBack, writeReturnState } from "../utils/returnState";

/**
 * **「戻る」で帰ってきたときだけ、画面の中の状態を戻す**（決まりは `lib/utils/returnState.ts`）。
 *
 * - `value` が変わるたびに、このタブの間だけ控える。新しく開いたときは既定の値で上書きされるので、
 *   前に打った語が後から出てくることはない
 * - 戻すのは**描いたあと、画面に出る前**（`useLayoutEffect`）。最初の描画はいつも既定の値なので、
 *   静的に書き出した HTML と食い違わない
 *
 * @param restore 控えを受け取って state に入れる。形は控えを書いた側でしか保証できないので、
 *   受け取る側で確かめる。**安定した関数を渡す**（`useCallback`）——変わるたびに読み直してしまう
 */
export function useReturnState(key: string, value: unknown, restore: (saved: unknown) => void): void {
    useLayoutEffect(() => {
        const at = currentPlace();
        if (takeCameBack(at)) {
            const saved = readReturnState(key);
            if (saved !== null) restore(saved);
        }
        return () => forgetCameBack(at);
    }, [key, restore]);

    const json = JSON.stringify(value);
    useEffect(() => { writeReturnState(key, json); }, [key, json]);
}
