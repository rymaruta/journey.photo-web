"use client";

import React, { useCallback, useState, useEffect, useRef, Suspense } from "react";
import Link from "next/link";
import { CheckIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../auth/context";
import { useToast } from "../../lib/hooks/useToast";
import { signUp, confirmSignUp, resendConfirmationCode } from "../../lib/auth/cognito";
import { LIMIT, REGISTERED, emailProblem, failureOf, sentence, type AuthFailure } from "../../lib/auth/authFailure";
import { FEDERATED_FAIL_MESSAGE } from "../../lib/auth/federated";
import { passwordProblem } from "../../lib/auth/passwordRule";
import { pendingVerifyKey } from "../../lib/utils/pendingName";
import { newestGuestSpot } from "../../lib/utils/guestSpots";
import { safeNextPath } from "../../lib/routes";
import { publicImageUrl } from "../../lib/utils/seo";
import { AUTH_INPUT_CLASS, AUTH_STACK_CLASS, SETTINGS_LABEL_CLASS, AUTH_PRIMARY_CLASS, AUTH_ACCENT_PRIMARY_CLASS, AUTH_OUTLINE_CLASS, AUTH_TOP_PAD_CLASS } from "../components/accountFormStyles";
import { AuthPhotoBand, AuthBrand, AUTH_PHRASE_CLASS, phraseBreaks } from "../components/AuthPhotoBand";
import { FederatedSignIn } from "../components/FederatedSignIn";
import { SIGNUP_BENEFIT_JA } from "../../lib/auth/loginVia";
import CodeBoxes, { isFullCode, normalizeCode } from "../components/CodeBoxes";
import PasswordRules from "../components/PasswordRules";
import SendError from "../components/SendError";
import { LoadingState } from "../components/StateViews";
import { track, signupFromVia, signupErrorReason, type SignupFrom } from "../../lib/utils/analytics";

type Step = "register" | "verify" | "done";

/** 直す欄。文はその欄のすぐ下に出す（ログインの頁と同じ） */
type FieldName = "email" | "password" | "code";
type FieldErrors = Partial<Record<FieldName, string>>;
/** 欄のせいではない失敗。ボタンのすぐ上に出す。`pair` はどちらの欄か分からない断り、`login` はログインへ進むしかないとき */
type Failure = AuthFailure & { pair?: boolean; login?: boolean };

const PENDING_TTL = 24 * 60 * 60 * 1000;

/**
 * 控えた UUID を捨ててよい再送の失敗。**一時的な失敗を入れてはいけない**
 * （`LimitExceededException`・通信断は残して押し直させる）。
 *   NotAuthorizedException    … 無効化された／もう確認済み
 *   UserNotFoundException     … そんなユーザーは居ない（消された等）
 *   InvalidParameterException … 確認済み（"User is already confirmed."）
 *
 * **どの例外がどの状態かは、この環境から本物の Cognito で確かめられて
 * いない**（ネットワークが遮断されている）。3つとも入れてあるので
 * 挙動は変わらないが、名前と説明の対応はそのまま信じないこと。
 *
 * **足りない側に倒す。** 足りなければ控えが残り、24時間の TTL で
 * 自然に回復する（元の形と同じ）。多すぎると、直したはずの
 * 「確認画面に二度と戻れない」がそのまま戻る。
 */
const PERMANENT_RESEND_FAILURES = new Set([
    "NotAuthorizedException",
    "UserNotFoundException",
    "InvalidParameterException",
]);

function savePending(em: string, username: string, from: SignupFrom) {
    // `from`（どこから登録に来たか）も控える。確認コードの入力へは、ログイン画面の
    // 「確認コードを入力、再送する」から `via` 無しで戻ってくることがある（#432）
    try { localStorage.setItem(pendingVerifyKey(em), JSON.stringify({ username, t: Date.now(), from })); } catch { /* ignore */ }
}
/** 控えた `from`。無い・読めないときは null（呼ぶ側が URL の値を使う） */
function loadPendingFrom(em: string): SignupFrom | null {
    try {
        const raw = localStorage.getItem(pendingVerifyKey(em));
        const from = raw ? (JSON.parse(raw) as { from?: unknown })?.from : null;
        return from === "wish" || from === "swipe" || from === "other" ? from : null;
    } catch { return null; }
}
function loadPending(em: string): string | null {
    try {
        const raw = localStorage.getItem(pendingVerifyKey(em));
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return null;
        const { username, t } = parsed as Record<string, unknown>;
        if (typeof username !== "string" || typeof t !== "number") return null;
        if (Date.now() - t > PENDING_TTL) { localStorage.removeItem(pendingVerifyKey(em)); return null; }
        return username;
    } catch { return null; }
}
function clearPending(em: string) {
    try { localStorage.removeItem(pendingVerifyKey(em)); } catch { /* ignore */ }
}

/** 文字だけの真鍮のボタン（黒い地の上だけ・当たり 44） */
const BRASS_TEXT_BUTTON = "inline-flex items-center min-h-[44px] rounded text-sm font-semibold text-accent hover:text-accent-strong transition-colors disabled:opacity-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

/** 登録の頁の上に載せる場所 */
type WishSpot = { name: string; image?: string; place?: string };

/** 「行きたい」から来た回に並べる、登録で得られるもの（事実だけ。見頃の知らせはアプリの機能） */
const WISH_GETS = ["見頃が近づいたらお知らせ（アプリ）", "スマホでもパソコンでも同じ一覧", "地図に行きたい場所が並ぶ"] as const;

function SignupForm() {
    const router = useRouter();
    const searchParams = useSearchParams();
    // **戻り先を登録の向こう側まで運ぶ。** 招待リンク（`/j?t=…`）で来た
    // 未登録の人は、ログイン画面の「新規登録」を押した時点で `next` を
    // 落としていた——登録を終えると必ず自分の空プロフィールに着地し、
    // 招待に戻る手段が履歴しか無かった。**招待から入った新規ユーザーが
    // いちばん最後で必ず落ちる**形。値は `safeNextPath` に通す
    // （外へ飛ばす値を素通しすると、この画面がオープンリダイレクトの
    // 踏み台になる。`safeNextPath` は過去に2回抜かれている）
    const nextPath = safeNextPath(searchParams?.get("next"));
    // 確認が済んだことをログイン画面のバナーに伝える。**`verified=1` を
    // 付ける箇所がリポジトリに1つも無く**、バナーは死んだ画面だった
    // （テストは自前で `verified=1` を作っていたので気づけない）
    const loginHref = `/login?verified=1${nextPath ? `&next=${encodeURIComponent(nextPath)}` : ""}`;
    // 登録の画面に来た理由（「行きたい」から＝`via=wish`。登録までの数え方・#432）
    const fromUrl = signupFromVia(searchParams?.get("via"));
    const { isAuthenticated, loading, login } = useAuth();
    const { showToast } = useToast();

    const [step, setStep] = useState<Step>("register");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    // 2026-11-24（#432）: 「パスワード（確認）」と「表示名」の欄は外した（iOS と同じ。表示名はプロフィールの編集で入れる）。
    // 打ち間違いは「表示」で見て確かめる
    const [showPassword, setShowPassword] = useState(false);
    const [code, setCode] = useState("");
    /** 確かめに出したコード。**同じ6桁を自動で二度送らない** */
    const sentCode = useRef("");
    /** コードが通った（行き先へ移るまでの間、箱の下で知らせる） */
    const [confirmed, setConfirmed] = useState(false);
    const [cognitoUsername, setCognitoUsername] = useState(""); // signUp が返す UUID
    const [errors, setErrors] = useState<FieldErrors>({});
    /** 登録済みのメールアドレス。文の下に「ログインする」を添える */
    const [taken, setTaken] = useState(false);
    const [failure, setFailure] = useState<Failure | null>(null);
    /** 送り直しの失敗。「コードを送り直す」のすぐ下に出す */
    const [resendFailure, setResendFailure] = useState<Failure | null>(null);
    /** Apple か Google の失敗。2つのボタンのすぐ下に出す */
    const [fedError, setFedError] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [resending, setResending] = useState(false);
    const [resendCooldown, setResendCooldown] = useState(0);
    // 控えから戻したときの `from`（URL に `via` が無い回のため）
    const [pendingFrom, setPendingFrom] = useState<SignupFrom | null>(null);
    const from: SignupFrom = fromUrl !== "other" ? fromUrl : (pendingFrom ?? fromUrl);
    // 「行きたい」から来た回（2026-11-24・#432。2026-12-16 から板 27d）: 端末に入れたいちばん新しい場所を上に載せる。
    // 名前と絵は URL ではなく端末の控えから読む（外のリンクの文字をそのまま出さない）。控えはブラウザにしか無いので描いたあとで読む
    const [wishSpot, setWishSpot] = useState<WishSpot | null>(null);
    useEffect(() => {
        const g = from === "wish" ? newestGuestSpot() : null;
        setWishSpot(g?.name ? { name: g.name, ...(g.image ? { image: g.image } : {}), ...(g.place ? { place: g.place } : {}) } : null);
    }, [from]);

    // 登録の画面を見た（漏斗の入口）。判定が付いて未ログインと分かった回に1度だけ
    const viewedRef = useRef(false);
    useEffect(() => {
        if (loading || isAuthenticated || viewedRef.current) return;
        viewedRef.current = true;
        track("view_signup", { from: fromUrl });
    }, [loading, isAuthenticated, fromUrl]);
    // 入力を始めた（初めて欄が変わったとき1度だけ）
    const startedRef = useRef(false);
    const noteStart = () => {
        if (startedRef.current) return;
        startedRef.current = true;
        track("signup_start", { from });
    };

    const clearErrors = () => { setErrors({}); setTaken(false); setFailure(null); setResendFailure(null); setFedError(""); };
    // 作り直さない（変わるたびに Google の部品が描き直される）
    const onFedBusy = useCallback((busy: boolean) => { if (busy) { setErrors({}); setTaken(false); setFailure(null); } }, []);
    const formRef = useRef<HTMLFormElement | null>(null);
    const focusNext = useRef<FieldName | "submit" | "resend" | null>(null);
    /** 直す所を欄の下に出して、最初の欄へ移る。直す所が無ければ false */
    const blocked = (found: FieldErrors): boolean => {
        const first = (Object.keys(found) as FieldName[]).find((k) => found[k]);
        if (!first) return false;
        setErrors(found);
        focusNext.current = first;
        return true;
    };
    /** 欄のせいではない失敗。文を出して、押したボタンへ戻る */
    const fail = (f: Failure) => { setFailure(f); focusNext.current = "submit"; };
    // **送り終えてから移る。** 送っている間の欄とボタンは `disabled` で、そこへ `focus()` しても何も起きない
    useEffect(() => {
        const to = focusNext.current;
        if (submitting || !to || (to === "resend" && resending)) return;
        focusNext.current = null;
        // 押したボタンは `disabled` になった時点で選択が外れ、キーボードの人が頁の先頭へ戻される。ほかの所へ移った人は動かさない
        if ((to === "submit" || to === "resend") && document.activeElement !== document.body) return;
        formRef.current?.querySelector<HTMLElement>(`[data-field="${to}"]`)?.focus();
    }, [submitting, resending, errors]);

    // ログイン済みならトップへ
    useEffect(() => {
        // **戻り先があればそこへ。** `/login` 側は `nextPath ?? …` を見るのに
        // ここだけトップへ流していた——招待リンクから来た人が既にログイン
        // 済みだった場合、その場で行き先を失う
        if (!loading && isAuthenticated) router.replace(nextPath ?? "/");   // 済んだ画面は履歴に残さない
    }, [isAuthenticated, loading, router, nextPath]);

    // URLパラメータ or localStorage から verify ステップを復元
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const emailParam = params.get("email");
        if (!emailParam) return;
        const savedUsername = loadPending(emailParam);
        if (savedUsername) {
            setEmail(emailParam);
            setCognitoUsername(savedUsername);
            setPendingFrom(loadPendingFrom(emailParam));
            setStep("verify");
        } else {
            setEmail(emailParam);
        }
    }, []);

    // 再送クールダウンタイマー
    useEffect(() => {
        if (resendCooldown <= 0) return;
        const t = setTimeout(() => setResendCooldown((v) => v - 1), 1000);
        return () => clearTimeout(t);
    }, [resendCooldown]);

    const showTaken = () => { setTaken(true); blocked({ email: REGISTERED.message }); };
    /** 確認コードを送り直せなかったとき（`button` はもう一度押すボタンの字） */
    const resendFailed = (code: string | undefined, button: string): Failure => {
        const reason = signupErrorReason("confirm", code);
        return reason === "rate_limit"
            ? { message: "送り直しの回数の上限に達しました。", note: `時間をおいてから、もう一度「${button}」を押してください。` }
            : failureOf("確認コードを送り直せませんでした。", button, reason === "network");
    };

    const handleRegister = async (e: React.FormEvent) => {
        e.preventDefault();
        clearErrors();

        // **送る前に決まりを全部見る。** 以前は長さだけで、文字の種類の足りないパスワードは往復してから断られていた
        const found = { email: emailProblem(email), password: passwordProblem(password) ?? undefined };
        if (blocked(found)) {
            track("signup_error", { step: "form", reason: !found.password ? "invalid_input" : password.length < 8 ? "password_short" : "password_rule" });
            return;
        }
        const button = wishSpot ? "登録して保存" : "登録する";

        setSubmitting(true);
        try {
            const result = await signUp(email, password);
            if (result.success && result.username) {
                savePending(email, result.username, from);
                setCognitoUsername(result.username);
                setStep("verify");
                setResendCooldown(60);
            } else if (result.aliasExists) {
                // 登録済みだが未確認の場合、localStorage から UUID を復元して verify へ
                const savedUsername = loadPending(email);
                if (savedUsername) {
                    const resendResult = await resendConfirmationCode(savedUsername);
                    // **捨てるのは「この控えはもう使えない」ときだけ。**
                    //
                    // 「失敗したら捨てる」にしたら、`LimitExceededException`
                    // （再送の回数制限）や通信断でも唯一の手がかりを捨てて
                    // いた——**確認画面に二度と戻れない**（登録し直しても
                    // 「すでに登録されています」で終わり、未確認なので
                    // パスワード再設定も効かない）。24時間で TTL が切れて
                    // 自然に回復する元の形より悪い。
                    //
                    // 恒久的に効かないのは「その UUID がもう確認済み／存在
                    // しない」場合だけ。一時的な失敗では残して押し直させる。
                    const permanent = PERMANENT_RESEND_FAILURES.has(resendResult.code ?? "");
                    if (permanent) clearPending(email);
                    if (resendResult.success) {
                        setCognitoUsername(savedUsername);
                        setStep("verify");
                        showToast("確認コードを再送しました", "success");
                        setResendCooldown(60);
                    } else {
                        // 送り直しがたまたま届かなかった人は、まだ確認の途中。「登録済み」と言って帰さず、押し直してもらう
                        if (permanent) showTaken();
                        else fail(resendFailed(resendResult.code, button));
                        track("signup_error", { step: "form", reason: "already_registered" });
                    }
                } else {
                    showTaken();
                    track("signup_error", { step: "form", reason: "already_registered" });
                }
            } else {
                const reason = signupErrorReason("form", result.code);
                if (reason === "password_rule") blocked({ password: "このパスワードは使えません。決まりを見て、入れ直してください。" });
                else if (reason === "invalid_input") fail({ message: "メールアドレスかパスワードが、使えない形です。", note: "メールアドレスの打ち間違いと、パスワードの決まりを見直してください。", pair: true });
                else if (reason === "rate_limit") fail(LIMIT);
                else fail(failureOf("登録できませんでした。", button, reason === "network"));
                track("signup_error", { step: "form", reason });
            }
        } finally {
            setSubmitting(false);
        }
    };

    /** 6桁そろったら自動で（同じ6桁は1回だけ）、またはボタンで確かめる */
    const handleVerify = async (digits: string) => {
        clearErrors();
        sentCode.current = digits;
        if (blocked({ code: isFullCode(digits) ? undefined : "6桁の数字を入れてください。" })) return;
        setSubmitting(true);
        try {
            // サーバーの数（PostConfirmation のログ）と GA4 の数に、同じ出どころを渡す（#432）
            const result = await confirmSignUp(cognitoUsername, digits, { platform: "web", from });
            if (result.success) {
                // もう確認済みだった回（`alreadyConfirmed`）は数えない（同じ人を二度数える）
                if (!result.alreadyConfirmed) track("sign_up", { method: "email", from });
                clearPending(email);
                setConfirmed(true);
                // **そのままログインして元の頁へ**（2026-11-24・#432）。以前は「登録完了 → ログインする →
                // メールとパスワードをもう一度」だった。パスワードはこの画面で打ったものだけを使う
                // （控えから確認コードの入力に戻った回は手元に無いので、今までどおり完了の画面）
                if (password) {
                    const signed = await login(email.trim(), password);
                    if (signed.success) {
                        track("login", { method: "email" });
                        if (!wishSpot) showToast("登録しました", "success");
                        // 行き先へは上の「ログイン済みなら戻り先へ」が運ぶ（履歴に残さない）
                        return;
                    }
                }
                setConfirmed(false);
                setStep("done");
            } else {
                const reason = signupErrorReason("confirm", result.code);
                if (reason === "code_mismatch") blocked({ code: result.error });
                // 送り直しは待ち時間の間は押せないので、押せるときだけ名前で言う
                else if (reason === "code_expired") blocked({ code: `${result.error}\n${resendCooldown > 0 ? "いちばん新しいメールの数字を入れてください。" : "「コードを送り直す」を押してください。"}` });
                else if (reason === "alias_exists") fail({ ...REGISTERED, login: true });
                else if (reason === "rate_limit") fail(LIMIT);
                else fail(failureOf("登録を完了できませんでした。", wishSpot ? "確認して保存" : "登録を完了する", reason === "network"));
                track("signup_error", { step: "confirm", reason });
            }
        } finally {
            setSubmitting(false);
        }
    };

    const onCode = (v: string) => {
        setCode(v);
        if (errors.code) setErrors((prev) => ({ ...prev, code: undefined }));
        if (isFullCode(v) && v !== sentCode.current && !submitting) void handleVerify(v);
    };

    const handleResend = async () => {
        if (resendCooldown > 0 || resending) return;
        clearErrors();
        setResending(true);
        try {
            const result = await resendConfirmationCode(cognitoUsername);
            if (result.success) {
                showToast("確認コードを再送しました", "success");
                setResendCooldown(60);
                // 前のコードはもう使えない。空の箱から打つ
                setCode("");
                sentCode.current = "";
            } else {
                // もう確認が済んでいるか、控えが消えている。何度押しても同じなので、押し直しは勧めない
                focusNext.current = "resend";
                setResendFailure(PERMANENT_RESEND_FAILURES.has(result.code ?? "")
                    ? { message: "確認コードを送り直せませんでした。", note: "確認がもう済んでいることがあります。ログインしてみてください。\n入れないときは「メールアドレスを変える」を押して、登録し直してください。", login: true }
                    : resendFailed(result.code, "コードを送り直す"));
                track("signup_error", { step: "confirm", reason: signupErrorReason("confirm", result.code) });
            }
        } finally {
            setResending(false);
        }
    };

    if (loading) {
        return (
            <main className="min-h-screen bg-bg">
                <h1 className="sr-only">アカウント作成</h1>
                {/* 判定中は灰の骨格（iOS `JPLoadingState`・回る輪にしない） */}
                <div className={`mx-auto w-full max-w-sm px-6 ${AUTH_TOP_PAD_CLASS}`}><LoadingState kind="rows" /></div>
            </main>
        );
    }

    // 2026-11-04: ログインと同じ形に（iOS はログインと登録が同じ画面の切り替え・`SignInView` の `.signUp`）。
    // 写真の帯の下に直に置き、札で囲まない。主ボタンは白、2番手は線の「ログインに戻る」。欄は iOS と同じ メールアドレス → パスワード
    /** 「行きたい」から来た回の詰めた形（登録とコードの入力の間。完了の画面は今までどおり） */
    const compact = Boolean(wishSpot) && step !== "done";
    /** 欄に共通の形と、誤りの結び付け。入れ直したら、赤い枠と文を消す */
    const bind = (name: Exclude<FieldName, "code">, id: string, set: (v: string) => void, describedBy?: string) => {
        const wrong = errors[name];
        const pair = failure?.pair;
        return {
            id, "data-field": name, required: true, disabled: submitting,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                set(e.target.value);
                if (wrong) setErrors((prev) => ({ ...prev, [name]: undefined }));
                if (name === "email") setTaken(false);
                if (pair) setFailure(null);
            },
            "aria-invalid": wrong || pair ? true as const : undefined,
            "aria-describedby": [wrong && `${id}-error`, pair && "signup-form-error", describedBy].filter(Boolean).join(" ") || undefined,
        };
    };
    const errorOf = (name: FieldName, id: string, note?: string) => errors[name] && <SendError id={`${id}-error`} message={errors[name]} note={note} className="mt-2" />;
    const failureNote = failure && <SendError id="signup-form-error" message={failure.message} note={failure.note} />;
    const loginBack = nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : "/login";
    /** 文のすぐ下から、ログインへ進む */
    const toLogin = (
        <Link href={loginBack} prefetch={false} style={{ touchAction: "manipulation" }}
            className="ml-6 inline-flex items-center gap-1 min-h-[44px] rounded text-sm font-semibold text-accent no-underline hover:text-accent-strong transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent">
            ログインする<ChevronRightIcon aria-hidden="true" className="shrink-0" style={{ width: 16, height: 16 }} />
        </Link>
    );
    const fedNote = fedError ? (
        fedError === FEDERATED_FAIL_MESSAGE
            ? <SendError id="signup-fed-error" message="登録できませんでした。" note="もう一度押すか、メールアドレスで登録してください。" />
            : <SendError id="signup-fed-error" message={sentence(fedError)} />
    ) : undefined;
    const primaryClass = wishSpot ? AUTH_ACCENT_PRIMARY_CLASS : AUTH_PRIMARY_CLASS;
    const spinner = <span aria-hidden="true" className="w-4 h-4 border-2 border-ink/30 border-t-ink rounded-full animate-spin" />;
    const field = (id: string, label: string, input: React.ReactNode, after?: React.ReactNode) => (
        <div>
            <label htmlFor={id} className={SETTINGS_LABEL_CLASS}>{label}</label>
            {input}
            {after}
        </div>
    );

    return (
        // 「行きたい」から来た回は写真の帯とワードマークを置かず、押したスポットの札を頭にする（2026-11-24・#432）。
        // 帯の下に並べると、375×667 でも 390×844 でも主ボタンが下のタブの裏に入り、送らないと見えなかった。
        // 押すためのボタンは最初の画面に出す（「直感的で簡単に」）。決まりの試験は `signupFold.test.tsx`
        <main data-testid="signup-main" className={`relative isolate min-h-screen overflow-hidden bg-black px-6 ${step === "verify" ? "pt-4 lg:pt-12" : compact ? "pt-3" : AUTH_TOP_PAD_CLASS} pb-28`}>
            {!compact && step !== "verify" && <AuthPhotoBand />}

            <div className={`relative z-10 mx-auto w-full max-w-sm ${AUTH_STACK_CLASS}`} data-testid="signup-content">
                {/* 画面の題は読み上げだけ（iOS は大きいワードマークが見出し）。コードの段は帯もロゴも無く、題を見せる（iOS `codeScreen`） */}
                {step === "verify"
                    ? <h1 className="m-0 font-serif font-bold text-[26px] leading-9 text-white">確認コードを入力</h1>
                    : <h1 className="sr-only">{step === "register" ? "アカウント作成" : "登録完了"}</h1>}
                {/* 「行きたい」から来た回も、ロゴと副題は出す（小さい形・2026-11-25 owner「サブタイトルも消えるの嫌だ」） */}
                {step !== "verify" && <AuthBrand compact={compact} />}

                {/* 「行きたい」から来た回: 押したスポットと、登録で得られるもの（2026-11-24・#432） */}
                {wishSpot && step !== "done" && (
                    <div className="flex flex-col gap-[10px]" data-testid="signup-wish">
                        <div className="flex items-center gap-3 rounded-xl bg-surface ring-1 ring-line p-2">
                            {wishSpot.image && (
                                // eslint-disable-next-line @next/next/no-img-element -- 押した頁と同じ絵（静的書き出しで next/image は使わない）
                                <img src={publicImageUrl(wishSpot.image)} alt="" className="h-12 w-16 flex-none rounded-lg object-cover" />
                            )}
                            <div className="min-w-0">
                                <p className="m-0 font-serif font-semibold text-white wrap-anywhere" style={{ fontSize: "17px", lineHeight: "22px" }}>{wishSpot.name}</p>
                                <p className="m-0 text-white/60" style={{ fontSize: "12px", lineHeight: "18px" }}>
                                    {step === "verify" ? "確かめたら、行きたい場所がアカウントに移ります" : (wishSpot.place ?? "")}
                                </p>
                            </div>
                        </div>
                        {step === "register" && (
                            <>
                                <p className="m-0 font-serif font-semibold text-white" style={{ fontSize: "20px", lineHeight: "28px" }}>登録して、行きたい場所に残す</p>
                                <ul className="m-0 p-0 list-none flex flex-col gap-1 text-white/80" style={{ fontSize: "14px", lineHeight: "20px" }}>
                                    {WISH_GETS.map((g) => (
                                        <li key={g} className="flex items-center gap-2"><span aria-hidden="true" className="h-1.5 w-1.5 flex-none rounded-full bg-accent" />{g}</li>
                                    ))}
                                </ul>
                            </>
                        )}
                    </div>
                )}

                {/* 登録すると何ができるか（1行・2026-11-09）。ログインの画面の「理由」と対にする */}
                {step === "register" && !wishSpot && (
                    <p data-testid="signup-benefit" className={`m-0 text-[14px] leading-[20px] text-white/80 ${AUTH_PHRASE_CLASS}`}>{phraseBreaks(SIGNUP_BENEFIT_JA)}</p>
                )}

                {/* Apple・Google（札 journey.photo-ios#730）。欄の上に置く。「行きたい」から来た回は、主ボタン（登録して保存）を
                    最初の画面に出すため欄の下に置く（#432）。サーバーが Web の宛先を返したものだけ */}
                {step === "register" && !wishSpot && <FederatedSignIn mode="signup" from={from} onError={setFedError} onBusyChange={onFedBusy} below={fedNote} />}

                {/* ステップ1: 登録 */}
                {step === "register" && (
                    <form ref={formRef} onSubmit={handleRegister} onChange={noteStart} noValidate className={AUTH_STACK_CLASS}>
                        {field("signup-email", "メールアドレス", (
                            <input {...bind("email", "signup-email", setEmail)} type="email" value={email}
                                autoComplete="email" placeholder="you@example.com" className={AUTH_INPUT_CLASS} />
                        ), errors.email && <>{errorOf("email", "signup-email", taken ? REGISTERED.note : undefined)}{taken && toLogin}</>)}
                        {field("signup-password", "パスワード", (
                            <div className="relative">
                            <input
                                // **条件の文は、欄に結ばないと読み上げに届かない。**
                                // ラベルは「パスワード」としか言わないので、満たすべき
                                // 条件を一度も言われないまま弾かれる（新規登録の唯一の進み方）
                                {...bind("password", "signup-password", setPassword, "signup-password-rule")}
                                type={showPassword ? "text" : "password"}
                                value={password}
                                autoComplete="new-password"
                                className={`${AUTH_INPUT_CLASS} pr-16`}
                            />
                            <button type="button" onClick={() => setShowPassword((v) => !v)}
                                aria-pressed={showPassword} aria-controls="signup-password" data-testid="signup-password-toggle"
                                className="absolute right-1 top-1/2 -translate-y-1/2 min-h-11 min-w-11 px-3 text-[13px] text-white/72 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-lg"
                                style={{ touchAction: "manipulation" }}>
                                {showPassword ? "隠す" : "表示"}
                            </button>
                            </div>
                        ), (
                            <>
                                {errorOf("password", "signup-password")}
                                <PasswordRules id="signup-password-rule" password={password} className="mt-1.5" />
                            </>
                        ))}
                        {failureNote}
                        <button type="submit" data-field="submit" disabled={submitting || !email || !password}
                            className={primaryClass} style={{ touchAction: "manipulation" }}>
                            {submitting && spinner}
                            {submitting ? "送っています…" : wishSpot ? "登録して保存" : "登録する"}
                        </button>
                        <Link href={loginBack} prefetch={false}
                            className={AUTH_OUTLINE_CLASS} style={{ touchAction: "manipulation" }}>
                            {wishSpot ? "アカウントがある人はログイン" : "ログインに戻る"}
                        </Link>
                    </form>
                )}
                {step === "register" && wishSpot && <FederatedSignIn mode="signup" from={from} placement="bottom" onError={setFedError} onBusyChange={onFedBusy} below={fedNote} />}

                {/* ステップ2: 確認コード（iOS `codeScreen`）。6桁そろったら自動で確かめる。写真の無い画面なので主ボタンは真鍮 */}
                {step === "verify" && (
                    <form ref={formRef} onSubmit={(e) => { e.preventDefault(); void handleVerify(normalizeCode(code)); }} noValidate>
                        <p className="m-0 text-[15px] leading-[22px] text-text-2"><b className="font-semibold text-white break-all">{email}</b> に<br />6桁のコードを送りました</p>
                        <button type="button" disabled={submitting} className={BRASS_TEXT_BUTTON} style={{ touchAction: "manipulation" }}
                            onClick={() => { setStep("register"); clearErrors(); setCode(""); setResendCooldown(0); focusNext.current = "email"; }}>
                            メールアドレスを変える
                        </button>
                        <label htmlFor="signup-code" className="sr-only">確認コード</label>
                        <CodeBoxes id="signup-code" data-field="code" required readOnly={submitting} value={code} onValue={onCode}
                            aria-invalid={errors.code ? true : undefined} aria-describedby={errors.code ? "signup-code-error" : undefined} />
                        {errorOf("code", "signup-code")}
                        {/* 箱の下の1行: 確かめ中、確認できた、送り直しまでの時間、送り直す（**届かないときの出口**） */}
                        <div className="flex min-h-[44px] items-center text-sm text-text-2">
                            <span role="status" className="inline-flex items-center gap-2">
                                {confirmed ? <><CheckIcon aria-hidden="true" className="text-accent" strokeWidth={2.5} style={{ width: 16, height: 16 }} /><span className="text-white">確認できました</span></>
                                    : submitting && "確かめています"}
                            </span>
                            {!submitting && !confirmed && (resendCooldown > 0
                                ? <span className="tabular-nums">{resendCooldown}秒後に送り直せます</span>
                                : (
                                    <button type="button" data-field="resend" onClick={handleResend} disabled={resending} className={BRASS_TEXT_BUTTON} style={{ touchAction: "manipulation" }}>
                                        {resending ? "送っています…" : "コードを送り直す"}
                                    </button>
                                ))}
                        </div>
                        {resendFailure && (
                            <div className="mb-3">
                                <SendError id="signup-resend-error" message={resendFailure.message} note={resendFailure.note} />
                                {resendFailure.login && toLogin}
                            </div>
                        )}
                        <div className={`mt-1 ${AUTH_STACK_CLASS}`}>
                            {failureNote}
                            {/* もう一度送っても同じなので、ログインを主にし、完了は線にする */}
                            {failure?.login && <Link href={loginBack} prefetch={false} className={AUTH_ACCENT_PRIMARY_CLASS} style={{ touchAction: "manipulation" }}>ログインする</Link>}
                            <button type="submit" data-field="submit" disabled={submitting || !isFullCode(code)}
                                className={failure?.login ? AUTH_OUTLINE_CLASS : AUTH_ACCENT_PRIMARY_CLASS} style={{ touchAction: "manipulation" }}>
                                {submitting && spinner}
                                {wishSpot ? "確認して保存" : "登録を完了する"}
                            </button>
                        </div>
                    </form>
                )}

                {/* ステップ3: 完了 */}
                {step === "done" && (
                    <div className={AUTH_STACK_CLASS}>
                        <p className="m-0 text-[15px] leading-[22px] text-white/70">
                            登録が完了しました。ログインして写真のアップロードをお楽しみください。
                        </p>
                        <Link href={loginHref} prefetch={false} className={AUTH_PRIMARY_CLASS} style={{ touchAction: "manipulation" }}>
                            ログインする
                        </Link>
                    </div>
                )}
            </div>
        </main>
    );
}

export default function SignupPage() {
    // `useSearchParams` は Suspense の中で使う（静的書き出しの前提。
    // `/login`・`/users`・`/j` も同じ形）
    return (
        <Suspense fallback={
            // **事前描画で焼かれるのはこの fallback。** 空のままだと
            // JS が走る前の HTML に本文が1つも無い（`main` も見出しも0で、
            // 出るのはヘッダーとフッターだけ）。見た目は変えずに、
            // ランドマークと見出しだけ置く——`sr-only` は
            // `position: absolute` なので描画に影響しない
            <main className="min-h-screen bg-bg">
                <h1 className="sr-only">アカウント作成</h1>
            </main>
        }>
            <SignupForm />
        </Suspense>
    );
}
