import { CognitoUserPool, AuthenticationDetails, CognitoUser, CognitoUserSession, CognitoUserAttribute } from "amazon-cognito-identity-js";
import { cognitoConfig, ADMIN_GROUP_NAME, USER_GROUP_NAME } from "./config";
import { v4 as uuidv4 } from "uuid";
import { log } from "../utils/log";

// Cognito User Poolの初期化（遅延初期化）
function getUserPool(): CognitoUserPool {
    if (!cognitoConfig.userPoolId || !cognitoConfig.clientId) {
        throw new Error("Cognito User Pool ID and Client ID must be set. Please check your environment variables.");
    }
    return new CognitoUserPool({ UserPoolId: cognitoConfig.userPoolId, ClientId: cognitoConfig.clientId });
}

const cognitoUserOf = (username: string) => new CognitoUser({ Username: username, Pool: getUserPool() });

type Result = { success: boolean; error?: string };
type CodedResult = Result & {
    /** Cognito の例外の名前。画面は、失敗の文の置き場所と次の一手をこれで決める */
    code?: string;
};

/**
 * 例外の名前。**つながらなかったときは `name` が "Error" のままで、名前は `code`（"NetworkError"）にしか入らない**
 * （`amazon-cognito-identity-js` の `lib/Client.js`）。`name` だけを返すと、画面が通信の失敗を見分けられない
 */
const errorCode = (err: unknown): string | undefined => {
    const e = err as { code?: string; name?: string } | undefined;
    return e?.code ?? e?.name;
};

/** コールバック式のライブラリを Promise にする。その場で投げた例外も「失敗」として返す */
function attempt<T extends Result>(fallback: string, run: (resolve: (result: T | Result) => void) => void): Promise<T> {
    return new Promise((resolve) => {
        const settle = (result: T | Result) => resolve(result as T);
        try {
            run(settle);
        } catch (e) {
            settle({ success: false, error: e instanceof Error ? e.message : fallback });
        }
    });
}

const groupsOf = (session: CognitoUserSession): string[] => {
    const groups = session.getIdToken().payload["cognito:groups"];
    return Array.isArray(groups) ? groups : [];
};

/** ログインの失敗の文面。**生の英語を既定にしない**（進む先が書いていない） */
function signInErrorMessage(err: { code?: string; message?: string }): string {
    // **「そのメールアドレスは登録されている」を教えない。** 分けて答えると、ログイン画面が
    // アカウントの有無を確かめる道具になる（プール側の `PreventUserExistenceErrors` には頼らない）
    if (err.code === "NotAuthorizedException" || err.code === "UserNotFoundException") {
        return "メールアドレスまたはパスワードが正しくありません。";
    }
    // 管理者がパスワードをリセットした状態。画面は `code` を見て「パスワードを決め直す」を出す
    if (err.code === "PasswordResetRequiredException") return "パスワードの再設定が必要です。";
    if (err.code === "InvalidParameterException") return "入力内容に誤りがあります";
    if (err.message?.includes("SECRET_HASH")) return "認証設定エラー: アプリクライアントのシークレット設定を確認してください";
    return "ログインに失敗しました。しばらくしてからもう一度お試しください";
}

// ログイン
export async function signIn(username: string, password: string): Promise<CodedResult & {
    session?: CognitoUserSession;
    groups?: string[];
    needsVerification?: boolean;
}> {
    if (!cognitoConfig.userPoolId || !cognitoConfig.clientId) {
        log.error("Cognito設定エラー:", {
            hasUserPoolId: !!cognitoConfig.userPoolId,
            hasClientId: !!cognitoConfig.clientId,
        });
        return { success: false, error: "Cognitoの設定が正しくありません。環境変数を確認してください。" };
    }
    return attempt("ログイン処理中にエラーが発生しました", (resolve) => {
        cognitoUserOf(username).authenticateUser(new AuthenticationDetails({ Username: username, Password: password }), {
            onSuccess: (session) => {
                const groups = groupsOf(session);
                log.debug("認証成功", { groups, isAdmin: groups.includes(ADMIN_GROUP_NAME) });
                resolve({ success: true, session, groups });
            },
            onFailure: (err) => {
                log.error("認証失敗:", err);
                resolve(err.code === "UserNotConfirmedException"
                    ? { success: false, error: "メールアドレスの確認が済んでいません。", needsVerification: true, code: err.code }
                    : { success: false, error: signInErrorMessage(err), code: err.code });
            },
            newPasswordRequired: () => {
                log.info("新しいパスワードが必要");
                resolve({
                    success: false,
                    error: "初回ログイン時はパスワードの変更が必要です。AWSコンソールからパスワードを変更してください。",
                });
            },
        });
    });
}

/**
 * 外のアカウント（Apple・Google）でのログインの最後の段（札 journey.photo-ios#730）。
 * サーバー（`POST /auth/apple`・`/auth/google`）が確かめて返したユーザー名と使い捨ての券で、
 * Cognito の CUSTOM_AUTH に入る（iOS と同じ流れ。トリガーは `api-user/src/appleAuthTrigger.ts`）。
 * 出てくるのはメールのログインと同じ Cognito のトークンなので、そのあとの作り（更新・退会）はそのまま
 */
export async function signInWithTicket(username: string, challengeAnswer: string): Promise<Result & {
    session?: CognitoUserSession;
    groups?: string[];
}> {
    const fail = { success: false, error: "ログインできませんでした。もう一度お試しください" };
    if (!cognitoConfig.userPoolId || !cognitoConfig.clientId) return fail;
    return new Promise((resolve) => {
        try {
            const cognitoUser = cognitoUserOf(username);
            cognitoUser.setAuthenticationFlowType("CUSTOM_AUTH");
            let answered = false;
            const callbacks = {
                onSuccess: (session: CognitoUserSession) => resolve({ success: true, session, groups: groupsOf(session) }),
                onFailure: (err: unknown) => {
                    log.error("券でのログインに失敗:", errorCode(err));
                    resolve(fail);
                },
                // 問いは1回だけ（トリガーは2回目を断る）。券をそのまま答える
                customChallenge: () => {
                    if (answered) { resolve(fail); return; }
                    answered = true;
                    cognitoUser.sendCustomChallengeAnswer(challengeAnswer, callbacks);
                },
            };
            cognitoUser.initiateAuth(new AuthenticationDetails({ Username: username }), callbacks);
        } catch (e) {
            log.error("券でのログインの例外:", (e as { name?: string })?.name);
            resolve(fail);
        }
    });
}

// ログアウト
export function signOut(): void {
    try {
        getUserPool().getCurrentUser()?.signOut();
    } catch (error) {
        // 環境変数が設定されていない場合は何もしない
        log.warn("Failed to sign out:", error);
    }
}

/**
 * セッションを引いた結果。
 *
 * **「ログインしていない」と「確かめられなかった」を分ける。** 両方 `null` に潰すと、
 * 電波の悪い場所で画面を移っただけで `useMemberGate` が `/login` へ追い出す
 * （トークンは端末に残っているのに、編集中の文章ごと画面が入れ替わる）。
 */
export type SessionLookup = {
    session: CognitoUserSession | null;
    /** セッションの有無を確かめられなかった（通信が届かない）。`session` は必ず null */
    unreachable: boolean;
};

/**
 * セッションの有無を確かめられなかった回か（ライブラリに通して測った形で見分ける）。
 *
 * 1. 通信そのものが落ちた → `Error("Network error")`・`code = "NetworkError"`
 * 2. 返ってきたのが Cognito の応答ではなかった（キャプティブポータルの HTML など）
 *    → 本文を読もうとして `TypeError`。**外出先で一番多いのはこちら**
 *
 * 本当にログインしていない側・サーバーの 5xx は、必ず素の `Error` で理由を名乗って来る。
 * 名乗っているものはそれが答えなので保たない
 */
function isUnreachable(err: unknown): boolean {
    const e = err as { code?: unknown; message?: unknown } | null;
    return e?.code === "NetworkError" || e?.message === "Network error" || err instanceof TypeError;
}

// 現在のセッションを取得（理由は捨てる。**新しい呼び出しでは `lookupSession` を使う**）
export async function getCurrentSession(): Promise<CognitoUserSession | null> {
    return (await lookupSession()).session;
}

export async function lookupSession(): Promise<SessionLookup> {
    return new Promise((resolve) => {
        const none = (reason: string) => {
            log.debug(`[lookupSession] ${reason}`);
            resolve({ session: null, unreachable: false });
        };
        try {
            const cognitoUser = getUserPool().getCurrentUser();
            if (!cognitoUser) return none("cognitoUserが見つかりません");
            cognitoUser.getSession((err: Error | null, session: CognitoUserSession | null) => {
                if (err) {
                    log.error("[lookupSession] セッション取得エラー:", err.message);
                    resolve({ session: null, unreachable: isUnreachable(err) });
                    return;
                }
                if (!session?.isValid()) return none("セッションが無効です");
                resolve({ session, unreachable: false });
            });
        } catch (error) {
            // 設定が無い等。**通信の問題ではない**ので保たない
            log.error("[lookupSession] 例外が発生しました:", error instanceof Error ? error.message : String(error));
            resolve({ session: null, unreachable: false });
        }
    });
}

// 現在のユーザーのグループを取得
export async function getCurrentUserGroups(): Promise<string[]> {
    const session = await getCurrentSession();
    return session ? groupsOf(session) : [];
}

// 管理者かどうかをチェック
export async function isAdmin(): Promise<boolean> {
    const groups = await getCurrentUserGroups();
    return groups.includes(ADMIN_GROUP_NAME);
}

// 一般ユーザー（userグループ、adminは含まない）かどうかをチェック
export async function isGeneralUser(): Promise<boolean> {
    const groups = await getCurrentUserGroups();
    return groups.includes(USER_GROUP_NAME) && !groups.includes(ADMIN_GROUP_NAME);
}

// 認証されているかチェック
export async function isAuthenticated(): Promise<boolean> {
    return !!(await getCurrentSession())?.isValid();
}

// パスワードリセットコードを送信
export async function forgotPassword(username: string): Promise<CodedResult> {
    return attempt("エラーが発生しました", (resolve) => {
        cognitoUserOf(username).forgotPassword({
            onSuccess: () => resolve({ success: true }),
            onFailure: (err: { message?: string; code?: string }) => {
                // ここも「登録の有無」を教えない。送信したかどうかは、届いたかどうかで分かる
                if (err.code === "UserNotFoundException") return resolve({ success: true });
                resolve({
                    success: false,
                    error: err.code === "LimitExceededException"
                        ? "しばらく時間をおいてから、もう一度お試しください。"
                        : "エラーが発生しました。しばらくしてからもう一度お試しください",
                    code: err.code,
                });
            },
        });
    });
}

// パスワードリセットを確定
export async function confirmForgotPassword(username: string, code: string, newPassword: string): Promise<CodedResult> {
    // 未登録もコード違いと同じ文面にする（forgotPassword が未登録でも成功を返すので、
    // ここで文面や `code` が分かれると登録の有無が分かる）
    const messages: Record<string, string> = {
        CodeMismatchException: "確認コードが違います。\nメールの数字と見比べてください。",
        ExpiredCodeException: "確認コードの期限が切れています。",
        InvalidPasswordException: PASSWORD_RULE_MESSAGE,
    };
    return attempt("エラーが発生しました", (resolve) => {
        cognitoUserOf(username).confirmPassword(code, newPassword, {
            onSuccess: () => resolve({ success: true }),
            onFailure: (err: { message?: string; code?: string }) => {
                const name = err.code === "UserNotFoundException" ? "CodeMismatchException" : err.code;
                resolve({
                    success: false,
                    error: messages[name ?? ""] ?? "エラーが発生しました。しばらくしてからもう一度お試しください",
                    code: name,
                });
            },
        });
    });
}

/** パスワードの規則。**`scripts/provision-env.js` のプールの設定と食い違わせない**（条件を1つでも言い落とすと抜けられない） */
export const PASSWORD_RULE_MESSAGE =
    "パスワードは8文字以上で、英大文字、小文字、数字、記号（!@#$%など）をそれぞれ1文字以上含める必要があります";

// 新規ユーザー登録
// このプールは AliasAttributes:email なので username は UUID、email は属性として渡す
export async function signUp(email: string, password: string): Promise<CodedResult & {
    username?: string;  // 確認コード送信に使うUUID
    aliasExists?: boolean;
}> {
    // AWS の英文（正規表現つき）は読んでも直し方が分からないので出さない。
    // `InvalidParameterException` に落ちるのはパスワードかメールの形なので、その2つを言う
    const messages: Record<string, string> = {
        InvalidPasswordException: PASSWORD_RULE_MESSAGE,
        InvalidParameterException: `メールアドレスの形式か、${PASSWORD_RULE_MESSAGE}`,
    };
    return attempt("登録処理中にエラーが発生しました", (resolve) => {
        const username = uuidv4();
        // **前後の空白を落とす**（スマホの補完が付ける空白のまま登録すると、ログインで打ち直したメールと一致しない）。
        // 大文字小文字は触らない——揃え方を間違えると既にあるアカウントでログインできなくなる
        const attributes = [new CognitoUserAttribute({ Name: "email", Value: email.trim() })];
        getUserPool().signUp(username, password, attributes, [], (err) => {
            if (!err) return resolve({ success: true, username });
            log.error("signUp error:", { name: err.name, message: err.message });
            if (err.name === "UsernameExistsException" || err.name === "AliasExistsException") {
                return resolve({ success: false, error: "このメールアドレスはすでに登録されています", aliasExists: true, code: errorCode(err) });
            }
            const error = messages[err.name] ?? "登録に失敗しました。しばらくしてからもう一度お試しください";
            resolve({ success: false, error, code: errorCode(err) });
        });
    });
}

// メール確認コードで登録を確定（username は signUp が返した UUID）
export async function confirmSignUp(username: string, code: string, clientMetadata?: Record<string, string>): Promise<CodedResult & {
    /** もう確認済みだった（この回で登録したのではない）。登録の数を二重に数えないために返す */
    alreadyConfirmed?: boolean;
}> {
    const messages: Record<string, string> = {
        CodeMismatchException: "確認コードが違います。\nメールの数字と見比べてください。",
        ExpiredCodeException: "確認コードの期限が切れています。",
        // ここに落ちる人の多くは、持っているのを忘れて登録し直した本人。**進む先を必ず添える**
        AliasExistsException: "このメールアドレスはすでに別のアカウントで使われています。"
            + "そのアカウントでログインするか、パスワードをお忘れの場合は再設定してください。",
    };
    return attempt("確認処理中にエラーが発生しました", (resolve) => {
        // 第2引数は forceAliasCreation。**false にすること。** true だと、他人のメールで登録した人に
        // 本人が確認コードを渡しただけで、メールが相手のアカウントへ移り、本人がログインできなくなる
        cognitoUserOf(username).confirmRegistration(code, false, (err) => {
            if (!err) return resolve({ success: true });
            // 「すでに確認済み」は成功として扱う。PostConfirmation トリガーが失敗した回は Cognito 側の確認が
            // 済んでいるので、ここで失敗を返すとコードを入れ直しても確認画面から永久に出られない
            if (err.name === "NotAuthorizedException") return resolve({ success: true, alreadyConfirmed: true });
            const error = messages[err.name] ?? "確認に失敗しました。しばらくしてからもう一度お試しください";
            resolve({ success: false, error, code: errorCode(err) });
        // `ClientMetadata` は PostConfirmation のトリガーに届く（登録の数を出どころ別に数える・#432）。
        // 中身は決まった値だけ（`app/signup` が渡す platform・from）。個人の情報は入れない
        }, clientMetadata);
    });
}

// 確認コードを再送（username は signUp が返した UUID）
export async function resendConfirmationCode(username: string): Promise<Result & {
    /**
     * 例外の名前。呼び出し側が「一時的な失敗」と「この控えはもう使えない」を見分けるために返す。
     * **見分けずに控え（UUID）を捨てない**——回数制限や通信断で捨てると、確認画面に二度と戻れない
     */
    code?: string;
}> {
    return attempt("再送処理中にエラーが発生しました", (resolve) => {
        cognitoUserOf(username).resendConfirmationCode((err) => {
            if (!err) return resolve({ success: true });
            const error = err.name === "LimitExceededException"
                ? "送信回数の上限に達しました。しばらく時間をおいてからもう一度お試しください"
                : "再送に失敗しました。しばらくしてからもう一度お試しください";
            resolve({ success: false, error, code: errorCode(err) });
        });
    });
}

/** ログイン中に自分のパスワードを変える。失敗は訳（`AccountFailure`）で返し、文は画面が決める */
export function changePassword(oldPassword: string, newPassword: string): Promise<AccountResult> {
    return withOwnSession("changePassword", (user, done) => user.changePassword(oldPassword, newPassword, (err) => done(err)));
}

/**
 * ログイン中の本人がする変更（パスワード、メール、まとめてログアウト）が止まった訳。
 * 文は画面が決める（どの欄の下に出すか、ログインし直す道に替えるかが、訳で変わる）
 */
export type AccountFailure =
    | "session"   // ログインが切れていた
    | "network"   // 届かなかった
    | "limit"     // 回数が多すぎる
    | "password"  // いまのパスワードが違う
    | "input"     // 決まりや形に合わない（新しいパスワード、メールアドレス、コードの字）
    | "taken"     // そのメールアドレスは使えない
    | "code"      // 確認コードが違う
    | "expired"   // 確認コードの期限が切れた
    | "failed";   // そのほか
export type AccountResult = { success: true } | { success: false; failure: AccountFailure };

/** Cognito の例外を訳に分ける（**純関数**）。`action` で意味の変わる `NotAuthorizedException` だけ注意 */
export function accountFailure(action: string, err: unknown): AccountFailure {
    if (isUnreachable(err)) return "network";
    switch (errorCode(err)) {
        case "NotAuthorizedException":
            // パスワードの変更では「いまのパスワードが違う」もこの名前で来る。券が失効した回だけ文に Token が入る
            return action === "changePassword" && !/token/i.test((err as { message?: string }).message ?? "") ? "password" : "session";
        case "InvalidPasswordException":
        case "InvalidParameterException": return "input";
        case "AliasExistsException": return "taken";
        case "CodeMismatchException": return "code";
        case "ExpiredCodeException": return "expired";
        case "LimitExceededException":
        case "TooManyRequestsException": return "limit";
        default: return "failed";
    }
}

/** 有効なセッションを取ってから `run` を呼ぶ。**通信断を「セッション切れ」と言わない**（圏外でログインし直せと言う形になる） */
function withOwnSession(action: string, run: (user: CognitoUser, done: (err?: unknown) => void) => void): Promise<AccountResult> {
    return new Promise((resolve) => {
        const stop = (failure: AccountFailure) => resolve({ success: false, failure });
        const done = (err?: unknown) => {
            if (!err) { resolve({ success: true }); return; }
            log.warn(`${action} error:`, errorCode(err));
            stop(accountFailure(action, err));
        };
        try {
            const user = getUserPool().getCurrentUser();
            if (!user) { stop("session"); return; }
            user.getSession((err: Error | null, session: CognitoUserSession | null) => {
                if (err || !session?.isValid()) stop(isUnreachable(err) ? "network" : "session");
                else run(user, done);
            });
        } catch (e) {
            done(e);
        }
    });
}

/**
 * いま登録されているメールアドレス（ID トークンの `email`。サーバーには聞かない）。
 *
 * ⚠️ **変更した直後は古い値のまま**——トークンは作られた時点の写し。
 * 変えたあとは、呼ぶ側が自分の知っている新しい値を出すこと（この関数で読み直さない）
 */
export async function getCurrentEmail(): Promise<string | null> {
    const session = await getCurrentSession();
    if (!session?.isValid()) return null;
    const v = session.getIdToken().payload["email"];
    return typeof v === "string" && v ? v : null;
}

/**
 * メールアドレスの変更を始める（新しいアドレスに確認コードを送る）。`confirmEmailChange` まで通して1組。
 *
 * メールがログインID なので、変更中に古いアドレスが死ぬと締め出しになる。それを塞ぐのはプール側の
 * `AttributesRequireVerificationBeforeUpdate`（本番に入っていることは `diagnose` で確かめた）
 */
export function startEmailChange(newEmail: string): Promise<AccountResult> {
    return withOwnSession("startEmailChange", (user, done) =>
        user.updateAttributes([new CognitoUserAttribute({ Name: "email", Value: newEmail.trim() })], (err) => done(err)));
}

/** 新しいメールアドレスに届いたコードで変更を確定する。ここが通って初めて、ログインに使えるアドレスが入れ替わる */
export function confirmEmailChange(code: string): Promise<AccountResult> {
    return withOwnSession("confirmEmailChange", (user, done) =>
        user.verifyAttribute("email", code.trim(), { onSuccess: () => done(), onFailure: done }));
}

/**
 * すべての端末からログアウトする（`GlobalSignOut`＝リフレッシュトークンを全部無効にする）。
 * パスワードを変えても他の端末は生きたままなので、止める手段はこれだけ。
 * **いまの端末も含む**——呼ぶ側はそれを画面で言うこと。
 *
 * ふつうの `signOut` に失効まで頼ませないこと。`getSession` が落ちると手元の控えを消さずに終わり、
 * 圏外でログアウトを押した人がログインしたまま残る
 */
export function signOutEverywhere(): Promise<AccountResult> {
    return withOwnSession("signOutEverywhere", (user, done) => user.globalSignOut({
        onSuccess: () => {
            // ライブラリは手元の控えを消さない。残すと「ログイン中の顔のまま、押すたびに失敗する」
            try { user.signOut(); } catch { /* 消せなくても先へ */ }
            done();
        },
        onFailure: done,
    }));
}

/** Cognito アカウントを削除（退会）。現在ログイン中のユーザーが対象 */
export async function deleteAccount(): Promise<Result> {
    return attempt("アカウント削除中にエラーが発生しました", (resolve) => {
        const cognitoUser = getUserPool().getCurrentUser();
        if (!cognitoUser) return resolve({ success: false, error: "ログインしていません" });
        cognitoUser.getSession((err: Error | null, session: CognitoUserSession | null) => {
            if (err || !session?.isValid()) {
                return resolve({ success: false, error: "セッションが無効です。再度ログインしてください" });
            }
            cognitoUser.deleteUser((deleteErr) => {
                if (!deleteErr) return resolve({ success: true });
                log.error("deleteUser error:", deleteErr);
                resolve({ success: false, error: deleteErr.message || "アカウント削除に失敗しました" });
            });
        });
    });
}

// IDトークンを取得（JWT文字列として）
export async function getIdToken(): Promise<string | null> {
    const session = await getCurrentSession();
    return session?.isValid() ? session.getIdToken().getJwtToken() : null;
}
