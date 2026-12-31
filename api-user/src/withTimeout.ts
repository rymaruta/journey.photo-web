/** `p` が `ms` 以内に終わらなければ `fallback`。**`p` は止めない**（裏で続く）。タイマーは必ず片付ける */
export async function withTimeout<T, F>(p: Promise<T>, ms: number, fallback: F): Promise<T | F> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([p, new Promise<F>((resolve) => { timer = setTimeout(() => resolve(fallback), ms); })]);
    } finally {
        clearTimeout(timer);
    }
}
