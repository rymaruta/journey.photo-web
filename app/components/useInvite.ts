import { useCallback, useEffect, useState } from "react";
import { useToast } from "../../lib/hooks/useToast";
import { userPublicFetch, userFetch, readApiError, sessionErrorMessage } from "../../lib/utils/api";

/**
 * 招待リンクを開いて参加する（共同アルバム `/j` と旅行プラン `/t`）。
 * **見るのはログイン不要、参加はログイン。**
 *
 * @param read サーバーの返事から中身を取り出す（形が違えば null）。**モジュールの外側に置いた関数を渡す**
 *   ——毎回作り直すと、そのたびに読み直す
 */
export function useInvite<T>({ path, token, read, onJoined, joinedMessage, alreadyMessage }: {
    path: "invites" | "trip-invites";
    token: string;
    read: (data: unknown) => T | null;
    onJoined?: (invite: T) => void;
    joinedMessage: string;
    alreadyMessage: string;
}) {
    const { showToast } = useToast();
    const [invite, setInvite] = useState<T | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [joined, setJoined] = useState(false);
    const [joining, setJoining] = useState(false);

    useEffect(() => {
        if (!token) {
            setError("招待リンクが正しくありません");
            setInvite(null);
            return;
        }
        let alive = true;
        const load = async (): Promise<T | string> => {
            try {
                const res = await userPublicFetch(`/${path}/${encodeURIComponent(token)}`);
                // **理由をそのまま出す。** サーバーは「期限が切れた」「取り消された」「見つからない」を書き分けている
                if (!res.ok) return await readApiError(res, "この招待リンクは開けませんでした");
                return read(await res.json()) ?? "この招待リンクは開けませんでした";
            } catch (e) {
                // 圏外とセッション切れを混ぜない（見分けが付かないときは null が返る）
                return sessionErrorMessage(e) ?? "この招待リンクを開けませんでした";
            }
        };
        void load().then((result) => {
            if (!alive) return;
            setError(typeof result === "string" ? result : null);
            setInvite(typeof result === "string" ? null : result);
        });
        return () => { alive = false; };
    }, [path, token, read]);

    const join = useCallback(async () => {
        if (joining) return;
        setJoining(true);
        try {
            const res = await userFetch(`/${path}/${encodeURIComponent(token)}/join`, { method: "POST" });
            if (!res.ok) {
                showToast(await readApiError(res, "参加できませんでした"), "error");
                return;
            }
            setJoined(true);
            if (invite) onJoined?.(invite);
            // 招待リンクは共有されるので、同じ人が二度開くのは普通に起きる
            const data = await res.json().catch(() => ({})) as { already?: boolean };
            showToast(data.already ? alreadyMessage : joinedMessage, "success");
        } catch (e) {
            showToast(sessionErrorMessage(e) ?? "参加できませんでした", "error");
        } finally {
            setJoining(false);
        }
    }, [path, token, joining, showToast, invite, onJoined, joinedMessage, alreadyMessage]);

    return { invite, error, joined, joining, join };
}
