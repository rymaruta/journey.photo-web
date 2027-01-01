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

/**
 * 「この失敗は、書き込みが**適用されていない**と言い切れるか」。
 *
 * 戻してよいのは、言い切れる失敗だけ。タイムアウトなど**どちらか分からない**失敗でマーカーを消すと、
 * 実際には +1 されていたとき、誰にも減らせない数が残る。分からないときはマーカーを残す。
 */
export function definitelyNotApplied(e: unknown): boolean {
    const name = (e as { name?: string }).name ?? "";
    return [
        "ConditionalCheckFailedException",
        "ValidationException",
        "ResourceNotFoundException",
        "AccessDeniedException",
        "SerializationException",
        // 資格情報切れ。Lambda の実行中にも起こりうる（確実に未適用）
        "ExpiredTokenException",
        "UnrecognizedClientException",
        "InvalidSignatureException",
        // スロットリングは SDK が再試行を使い切ってから投げる＝未適用
        "ProvisionedThroughputExceededException",
        "ThrottlingException",
        "RequestLimitExceeded",
    ].includes(name);
}
