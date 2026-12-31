type Row = Record<string, unknown>;
type Page = { Items?: unknown[]; LastEvaluatedKey?: Row };

/** 続き（`LastEvaluatedKey`）が無くなるまで `page` を呼んで、行を全部集める */
export async function readAll(page: (ExclusiveStartKey: Row | undefined) => Promise<Page>): Promise<Row[]> {
    const items: Row[] = [];
    let start: Row | undefined;
    do {
        const res = await page(start);
        items.push(...((res.Items ?? []) as Row[]));
        start = res.LastEvaluatedKey;
    } while (start);
    return items;
}
