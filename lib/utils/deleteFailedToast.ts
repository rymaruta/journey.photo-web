import type { ToastAction, ToastType } from "../hooks/useToast";

type Show = (message: string, type?: ToastType, duration?: number, action?: ToastAction, secondaryAction?: ToastAction, detail?: string) => void;

/** 写真を消せなかった知らせ。確認の窓は開いたままなので、次に押す所を言う。サーバーや通信の理由が分かれば、それを添える */
export function toastDeleteFailed(showToast: Show, en: boolean, why?: string | null) {
    showToast(en ? "Couldn't finish deleting" : "削除を終えられませんでした", "error", 6000, undefined, undefined,
        why || (en ? "Press “Delete” again." : "もう一度「削除する」を押してください。"));
}
