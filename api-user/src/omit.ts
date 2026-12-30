/** `keys` を除いた写し（元は変えない） */
export function omit<T extends object, K extends keyof T>(o: T, ...keys: K[]): Omit<T, K> {
    const rest = { ...o };
    for (const k of keys) delete rest[k];
    return rest;
}
