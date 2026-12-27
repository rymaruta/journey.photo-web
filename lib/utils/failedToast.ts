import type { useToast } from "../hooks/useToast";

/**
 * できなかった操作の知らせ（板 People_profile_sp_error の3）。何ができなかったかを1段目に、次にする事を2段目に置く。
 * サーバーが理由を返したときは、呼ぶ側がその文をそのまま出す（こちらは使わない）
 */
export function toastFailed(
    showToast: ReturnType<typeof useToast>["showToast"],
    title: { ja: string; en: string },
    locale: string,
    detail?: { ja: string; en: string },
): void {
    const en = locale === "en";
    showToast(en ? title.en : title.ja, "error", 5000, undefined, undefined,
        detail ? (en ? detail.en : detail.ja) : en ? "Please try again." : "もう一度お試しください。");
}
