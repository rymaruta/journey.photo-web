/** 失敗の名前。無ければ "Error"。記録に残すのは名前だけにする（本文には利用者の情報が入りうる） */
export const errName = (e: unknown) => (e as { name?: string } | null | undefined)?.name ?? "Error";

/** 条件つきの書き込みが、条件に外れて断られた失敗か */
export const isConditionFailed = (e: unknown) => errName(e) === "ConditionalCheckFailedException";

/** 条件つきの書き込みを待つ。書けたら true、条件に外れたら false。ほかの失敗はそのまま投げる */
export async function wrote(write: Promise<unknown>): Promise<boolean> {
    try {
        await write;
        return true;
    } catch (e) {
        if (isConditionFailed(e)) return false;
        throw e;
    }
}
