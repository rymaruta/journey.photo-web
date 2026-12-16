/**
 * ログに利用者の個人の情報を出さないための小さな道具（2026-12-16）。
 *
 * journey.photo-web は公開のリポジトリで、Actions のログはだれでも読める。
 * Maintenance の台本は、表示名・@ユーザー名・メール（伏せた形も）・userId の一部を出さない。
 * 出すのは「あるか、ないか」と数と日付だけ。どの人かを確かめたいときは、
 * 運営がアプリか管理の画面で、指定した userId のプロフィールを開いて見る。
 * 見張りは `scripts/__tests__/noPersonalInLogs.test.ts`。
 */

/** 値があるかだけを言う（中身は出さない・純関数） */
function presence(v) {
    return typeof v === "string" ? (v.trim() ? "あり" : "なし") : v ? "あり" : "なし";
}

module.exports = { presence };
