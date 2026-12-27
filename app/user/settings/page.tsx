"use client";

/**
 * 設定（板 Settings・2026-12-26。節の順は iOS の新しい設定と同じ）。
 *
 *     アカウント        メールアドレスを変える（Web だけ）、パスワードを変える
 *     Pro               名前の横のバッジと Pro マーク、朝焼けと夕焼けの予報と知らせの入切（Pro の人だけ）
 *     見せる相手        親しい友達、ブロックした人
 *     プライバシー      Google などの検索に出さない
 *     旅の準備          共同アルバム、旅行プラン（Web だけの節）
 *     旅と写真          いいねした写真、構図一覧
 *     ヘルプ            使い方、利用規約とプライバシーポリシー、意見を送る、問い合わせ（宛先があるときだけ）
 *     ログアウトと削除  札を分ける（押し間違い）。削除は名前だけ danger で、確認の窓を開く
 *
 * ## iOS にあって置かなかったもの（Web に中身が無い）
 *
 *   Journey Photo Pro の行、サポーター証、保存した旅   Web では何も売らない／電波なしの旅はアプリだけ
 *   お知らせ（プッシュ通知）   Web にプッシュを受け取る設定の実装が無い
 *   データとストレージ         操作できる実体が SW の写真キャッシュだけで、消す口は新機能
 *   新しくなったこと、バージョンの行   Web に履歴もバージョン文字列も無い
 *
 * owner の指示「デザインだけ完成して操作できない画面は作らない」に従い、**中身の無い枠は並べない**。
 *
 * ## 門は `useMemberGate` を使わない（`SettingsShell`）
 *
 * あれは**グループ（投稿権限）まで見る**。登録直後の `AdminAddUserToGroup` が落ちた人は
 * `no-group` になるが、その人にもパスワードの変更と退会は要る——むしろ**権限が付かなかった人ほど
 * 退会したい**。ここはログインしているかどうかだけ見る。
 */

import React, { useRef, useState } from "react";
import { useAuth, type DeleteAccountFailure } from "../../auth/context";
import { useLocale } from "../../i18n/context";
import { useRelogin } from "../../../lib/hooks/useRelogin";
import { useToast } from "../../../lib/hooks/useToast";
import { ROUTES } from "../../../lib/routes";
import { siteConfig } from "../../../lib/utils/seo";
import DeleteAccountModal from "../../components/DeleteAccountModal";
import LightAlertSettings from "./LightAlertSettings";
import SearchHiddenSetting from "./SearchHiddenSetting";
import { useOwnSettings } from "./ownSettings";
import { SETTINGS_CARD, SettingsGroup, SettingsRowButton, SettingsRowLink, SettingsShell, SettingsTopBones } from "./SettingsParts";

/** 下の画面の行き先（`ROUTES.SETTINGS` の下） */
const SETTINGS_SUBPAGES = {
    blocked: `${ROUTES.SETTINGS}/blocked`,
    closeFriends: `${ROUTES.SETTINGS}/close-friends`,
    legal: `${ROUTES.SETTINGS}/legal`,
    email: `${ROUTES.SETTINGS}/email`,
    password: `${ROUTES.SETTINGS}/password`,
} as const;

export default function SettingsPage() {
    const { locale } = useLocale();
    const en = locale === "en";
    return (
        <SettingsShell
            section="spy"
            title={en ? "Settings" : "設定"}
            lead={en ? "Change your login details and who can see your posts." : "ログインの情報と、見せる相手を変えられます。"}
            guest={en ? "Settings are for people who are logged in." : "設定は、ログインした人だけの画面です。"}
            guestNote={en ? "You can also delete your account at the bottom\nof Settings after you log in." : "アカウントの削除も、ログインの後に\n設定のいちばん下からできます。"}
            bones={<SettingsTopBones />}
        >
            <SettingsBody />
        </SettingsShell>
    );
}

function SettingsBody() {
    const { deleteAccount, logout } = useAuth();
    const { locale } = useLocale();
    const en = locale === "en";
    const own = useOwnSettings();
    const { showToast } = useToast();

    // アカウントの削除
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    // 窓を閉じたときの戻り先
    const deleteAccountBtnRef = useRef<HTMLButtonElement | null>(null);
    const [deletingAccount, setDeletingAccount] = useState(false);
    const [deleteFailure, setDeleteFailure] = useState<DeleteAccountFailure | null>(null);
    const relogin = useRelogin();
    // ログアウトの最中。二度押させず、進み具合を見せる（iOS `isSigningOut`）
    const [signingOut, setSigningOut] = useState(false);

    const handleDeleteAccount = async () => {
        setDeletingAccount(true);
        setDeleteFailure(null);
        const result = await deleteAccount();
        setDeletingAccount(false);
        // 終わればトップへ遷移済み。失敗は窓を閉じず、欄の下に言う
        if (result.success) showToast(en ? "Your account has been deleted. Thank you for using Journey Photo." : "アカウントを削除しました。ご利用ありがとうございました。", "success");
        else setDeleteFailure(result.failure);
    };

    const handleLogout = async () => {
        if (signingOut) return;
        setSigningOut(true);
        try {
            // 終わるとトップへ送られる（`AuthProvider.logout`・ヘッダーのメニューと同じ口）
            await logout();
        } finally {
            setSigningOut(false);
        }
    };

    return (
        <>
            <SettingsGroup id="account">
                {/* メールアドレスの変更は Web だけ（メールがログインID・`email/page.tsx` の注記） */}
                <SettingsRowLink href={SETTINGS_SUBPAGES.email} title={en ? "Change email address" : "メールアドレスを変える"}
                                 detail={en ? "The email address you log in with." : "ログインに使うメールアドレスです。"} />
                <SettingsRowLink href={SETTINGS_SUBPAGES.password} title={en ? "Change password" : "パスワードを変える"}
                                 detail={en ? "You can also log out of every device here." : "すべての端末からのログアウトも、ここでできます。"} />
            </SettingsGroup>

            <SettingsGroup id="pro" testId="settings-pro">
                <SettingsRowLink href={ROUTES.BADGES} title={en ? "Badge & Pro mark next to your name" : "名前の横のバッジと Pro マーク"}
                                 detail={en ? "Choose the medal and Pro mark next to your name." : "名前の横に出すメダルと、Pro の印を選びます。"} />
                <LightAlertSettings locale={en ? "en" : "ja"} own={own} />
            </SettingsGroup>
            {/* Pro かどうか分からないので、誰に見えてもよい1文にする */}
            {own.status === "error" && (
                <p role="status" className="m-0 mt-3 text-sm text-text-2">{en ? "Some settings couldn't be loaded." : "一部の設定を読み込めませんでした。"}</p>
            )}

            <SettingsGroup id="audience">
                <SettingsRowLink href={SETTINGS_SUBPAGES.closeFriends} title={en ? "Close friends" : "親しい友達"}
                                 detail={en ? "Choose who can see posts shared with close friends." : "「親しい友達だけ」の投稿を見られる人を選びます。"} />
                {/* **解除できる場所がここしか無い**——ストーリーの返信からブロックできるぶん、戻す口が要る */}
                <SettingsRowLink href={SETTINGS_SUBPAGES.blocked} title={en ? "Blocked people" : "ブロックした人"}
                                 detail={en ? "See and unblock people you blocked." : "ブロックした人の確認と解除ができます。"} />
            </SettingsGroup>

            <SearchHiddenSetting locale={en ? "en" : "ja"} own={own} />

            <SettingsGroup id="plan">
                <SettingsRowLink href={ROUTES.ALBUMS} title={en ? "Shared albums" : "共同アルバム"}
                                 detail={en ? "Collect photos with your travel companions via an invite link." : "招待リンクで、旅の仲間と写真を集めます。"} />
                <SettingsRowLink href={ROUTES.TRIPS} title={en ? "Trip plans" : "旅行プラン"}
                                 detail={en ? "Put the places you want to visit in order." : "行きたい場所を、回る順に並べます。"} />
            </SettingsGroup>

            <SettingsGroup id="photos">
                <SettingsRowLink href={ROUTES.FAVORITES} title={en ? "Liked photos" : "いいねした写真"}
                                 detail={en ? "See all the photos you liked." : "いいねした写真を、まとめて見ます。"} />
                <SettingsRowLink href={ROUTES.COMPOSITION} title={en ? "Composition guide" : "構図一覧"}
                                 detail={en ? "See compositions and their layouts." : "構図の説明と配置図を見ます。"} />
            </SettingsGroup>

            <SettingsGroup id="help">
                <SettingsRowLink href={ROUTES.HELP} title={en ? "How to use" : "使い方"}
                                 detail={en ? "See how to use the site and the app, with pictures." : "サイトとアプリの使い方を、図で見ます。"} />
                <SettingsRowLink href={SETTINGS_SUBPAGES.legal} title={en ? "Terms & Privacy" : "利用規約とプライバシーポリシー"}
                                 detail={en ? "The rules for using this site, and how we handle your information." : "サイトを使うときの決まりと、情報の扱いです。"} />
                <SettingsRowLink href={ROUTES.FEEDBACK("settings")} title={en ? "Send feedback" : "意見を送る"}
                                 detail={en ? "Tell us what went wrong or what to improve." : "困ったことや、直してほしいことを送ります。"} testId="settings-feedback" />
                {/* **宛先が空なら行を描かない。** `NEXT_PUBLIC_CONTACT_EMAIL` は `deploy.yml` が直書きで渡していて
                    （`publicEnvWiring.test.ts` が見張る）本番では出るが、押しても何も起きない行を残さない */}
                {siteConfig.contactEmail && (
                    <SettingsRowLink href={`mailto:${siteConfig.contactEmail}`} external title={en ? "Contact" : "問い合わせ"}
                                     detail={en ? "Opens your mail app." : "メールのアプリが開きます。"} />
                )}
            </SettingsGroup>

            {/* ログアウトは削除と同じ札に並べない（押し間違い・確認なしで効く） */}
            <SettingsGroup id="leave" bare>
                <div className={SETTINGS_CARD} data-testid="settings-logout">
                    <SettingsRowButton title={en ? "Log out" : "ログアウト"} detail={en ? "Logs out on this device only." : "この端末だけログアウトします。"}
                                       onClick={() => void handleLogout()} busy={signingOut} />
                </div>
                <div className={`${SETTINGS_CARD} mt-4`} data-testid="settings-delete">
                    <SettingsRowButton ref={deleteAccountBtnRef} danger chevron title={en ? "Delete account" : "アカウントの削除"}
                                       detail={en ? "Your photos and profile are removed. You can't undo this." : "写真とプロフィールが消えて、元に戻せません。"}
                                       onClick={() => { setDeleteFailure(null); setShowDeleteModal(true); }} />
                </div>
            </SettingsGroup>

            <DeleteAccountModal
                openerRef={deleteAccountBtnRef}
                isOpen={showDeleteModal}
                onClose={() => setShowDeleteModal(false)}
                onConfirm={() => void handleDeleteAccount()}
                locale={locale}
                onRelogin={() => void relogin()}
                deleting={deletingAccount}
                failure={deleteFailure}
                pro={own.pro}
            />
        </>
    );
}
