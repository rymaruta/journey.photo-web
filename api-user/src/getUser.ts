import { requireEnv } from "./env";
import { getFrom, type GetOptions } from "./getRow";

const USERS_TABLE = requireEnv("USERS_TABLE");

/**
 * users の表の1行。
 * 🔴 退会したかを見るなら `fields` に `deletedAt` を入れる。外すと、退会した人がいつも「生きている」と読める
 */
export const getUser = <T = Record<string, unknown>>(userId: string, opts?: GetOptions) => getFrom<T>(USERS_TABLE, { userId }, opts);
