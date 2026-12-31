import { hiddenUserIds } from "./blockCheck";

/** 見せない相手の集まり。**読めなければ空**（記録だけして、一覧は出す側に倒す） */
export const hiddenOrNone = (uid: string, where: string): Promise<Set<string>> =>
    hiddenUserIds(uid).catch((e) => {
        console.error(`${where}: ブロック一覧を読めませんでした:`, e);
        return new Set<string>();
    });
