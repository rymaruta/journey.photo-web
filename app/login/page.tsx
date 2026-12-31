"use client";

import React, { useCallback, useState, useEffect, useRef, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowPathIcon, BookmarkIcon, ChatBubbleOvalLeftIcon, CheckIcon, HeartIcon, MapIcon, PlusIcon, UsersIcon } from "@heroicons/react/24/outline";
import { useAuth } from "../auth/context";
import { useToast } from "../../lib/hooks/useToast";
import { forgotPassword, confirmForgotPassword } from "../../lib/auth/cognito";
import { LIMIT, emailProblem, failureOf, sentence, type AuthFailure } from "../../lib/auth/authFailure";
import { passwordProblem } from "../../lib/auth/passwordRule";
import { userFetch } from "../../lib/utils/api";
import { LOADING_REVEAL_MS } from "../components/StateViews";
import AuthPhotoGrid from "../components/AuthPhotoGrid";
import CodeBoxes, { isFullCode } from "../components/CodeBoxes";
import PasswordRules from "../components/PasswordRules";
import NoticeBand from "../components/NoticeBand";
import SendError from "../components/SendError";
import WantFlagIcon from "../components/WantFlagIcon";
import { AuthBrand, AuthPhotoBand, AUTH_PHRASE_CLASS, phraseBreaks } from "../components/AuthPhotoBand";
import { FederatedSignIn } from "../components/FederatedSignIn";
import { PAGE_BOX } from "../components/spotListShape";
import { ROUTES, safeNextPath } from "../../lib/routes";
import { pendingNameKey } from "../../lib/utils/pendingName";
import { track, signupFromVia } from "../../lib/utils/analytics";
import { parseLoginVia, loginReason, LOGIN_REASON_GENERIC_JA, type LoginVia } from "../../lib/auth/loginVia";
import { AUTH_TOP_PAD_CLASS, FIELD_LABEL_CLASS, LOGIN_INPUT_CLASS, LOGIN_LINE_CLASS, LOGIN_PRIMARY_CLASS } from "../components/accountFormStyles";

type Step = "login" | "forgot-send" | "forgot-confirm";

/** 直す欄。文はその欄のすぐ下に出す */
type FieldName = "email" | "password" | "code" | "newPassword";
type FieldErrors = Partial<Record<FieldName, string>>;
/** 欄のせいではない失敗。ボタンのすぐ上に出す。`pair` はメールアドレスかパスワードの違い（どちらかは言わない） */
type Failure = AuthFailure & { pair?: boolean; next?: "verify" | "reset" };

const VIA_ICONS: Record<LoginVia, React.ComponentType<{ className?: string; style?: React.CSSProperties }>> = {
    wish: WantFlagIcon, like: HeartIcon, save: BookmarkIcon, follow: UsersIcon, comment: ChatBubbleOvalLeftIcon, upload: PlusIcon, swipe: MapIcon,
};

const TITLES: Record<Step, string> = { login: "ログイン", "forgot-send": "パスワードを忘れた", "forgot-confirm": "新しいパスワードを決める" };

/**
 * 写真、題、案内までの共通の枠。スマホは登録の頁と同じ（写真の帯の下に、ロゴと一文）、PC は写真を左、欄を右の 400 の列に置く。
 * コードを入れる段はスマホで帯とロゴを出さない（iOS `codeScreen`。キーボードが下半分を占め、箱が押し出される）
 */
function Frame({ step, pictures, lead, children }: {
    step: Step; pictures?: boolean; lead: React.ReactNode; children?: React.ReactNode;
}) {
    const band = step !== "forgot-confirm";
    return (
        <main className="relative isolate min-h-screen overflow-hidden bg-bg text-white pb-10">
            {band && (
                <div className="lg:hidden" data-testid="login-head">
                    <AuthPhotoBand pictures={pictures} lazy />
                    <div className={`relative z-10 mx-auto w-full max-w-[432px] px-4 ${AUTH_TOP_PAD_CLASS}`}><AuthBrand /></div>
                </div>
            )}
            <div className={`${PAGE_BOX} max-lg:px-0 sm:max-lg:px-0 lg:pt-12 lg:grid lg:grid-cols-[minmax(0,640px)_400px] lg:items-start lg:justify-between lg:gap-10`}>
                <div className="hidden lg:block">
                    <AuthPhotoGrid pictures={pictures} />
                    <p className="m-0 mt-4 font-serif font-bold text-2xl text-text-2">写真から、次の旅が始まる。</p>
                </div>
                <div className={`relative mx-auto w-full max-w-[432px] px-4 ${band ? "pt-2" : "pt-6"} lg:max-w-none lg:px-0 lg:pt-0`} data-testid="login-content">
                    <p className="eyebrow m-0 text-accent hidden lg:block">アカウントがある人</p>
                    {/* スマホのログインは大きいロゴが見出し（登録の頁と同じ）。題は読み上げだけ */}
                    <h1 className={`${step === "login" ? "max-lg:sr-only" : ""} m-0 lg:mt-3 font-serif font-bold text-3xl lg:text-4xl [word-break:auto-phrase]`}>{TITLES[step]}</h1>
                    {lead}
                    {children}
                </div>
            </div>
        </main>
    );
}

const Lead = ({ children, testId }: { children: string; testId?: string }) => (
    <p data-testid={testId} className={`m-0 mt-1 lg:mt-2 text-sm lg:text-base text-text-2 ${AUTH_PHRASE_CLASS}`}>{phraseBreaks(children)}</p>
);

/** 欄とボタンの形の骨組み。0.3 秒より早く分かれば出さない */
function LoginBones({ wait = LOADING_REVEAL_MS }: { wait?: number }) {
    const bone = "w-full bg-surface-4";
    return (
        <div role="status" className="reveal-late mt-4 lg:mt-6" style={{ "--reveal-wait": `${wait}ms` } as React.CSSProperties} data-testid="login-bones">
            <span className="sr-only">読み込み中</span>
            <div aria-hidden="true">
                <div className={`${bone} h-11 rounded-full`} />
                <div className={`${bone} mt-2 h-11 rounded-full`} />
                <p className="m-0 mt-4 mb-3 flex items-center gap-4 text-sm text-text-2 before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line [@media(max-height:720px)]:hidden">またはメールアドレスで</p>
                <p className={`${FIELD_LABEL_CLASS} m-0 mb-1.5 [@media(max-height:720px)]:mt-4`}>メールアドレス</p>
                <div className={`${bone} h-12 rounded-field [@media(max-height:720px)]:h-11`} />
                <p className={`${FIELD_LABEL_CLASS} m-0 flex min-h-[44px] items-end pb-1.5`} style={{ marginBottom: 0 }}>パスワード</p>
                <div className={`${bone} h-12 rounded-field [@media(max-height:720px)]:h-11`} />
                <div className={`${bone} mt-4 h-[50px] rounded-full`} />
                <div className={`${bone} mt-3 h-11 rounded-full`} />
            </div>
        </div>
    );
}

function LoginForm() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const verified = searchParams?.get("verified") === "1";
    // ログイン後の戻り先。**これが無かったので、写真を見ていて「フォローする
    // にはログインしてください」→ ログイン → 必ず自分のプロフィールに着地し、
    // さっき見ていた写真も相手も見失っていた。**
    // 受け取るのはサイト内の絶対パスだけ（safeNextPath がオープン
    // リダイレクトを塞ぐ）。無ければ従来どおり自分のプロフィールへ。
    const nextPath = safeNextPath(searchParams?.get("next"));
    // 「何を押して来たか」の印（`via`）。**許可リストの値だけ通す**（`parseLoginVia`）——
    // 新規登録へ運ぶ（`wish` は登録までの数え方・#432）のと、下の「理由と得られるもの」の1〜2行を決めるのに使う。
    // 2026-11-09: 以前は `wish` だけ。URL の文字列は画面にそのまま出さない（文は `loginReason` が固定で持つ）
    const via = parseLoginVia(searchParams?.get("via"));
    const signupQuery = [
        nextPath ? `next=${encodeURIComponent(nextPath)}` : "",
        via ? `via=${via}` : "",
    ].filter(Boolean).join("&");
    const signupHref = signupQuery ? `/signup?${signupQuery}` : "/signup";
    const { login, isAuthenticated, loading, userId } = useAuth();
    const { showToast } = useToast();

    const [step, setStep] = useState<Step>("login");
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [resetCode, setResetCode] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [errors, setErrors] = useState<FieldErrors>({});
    const [failure, setFailure] = useState<Failure | null>(null);
    /** Apple か Google の失敗。2つのボタンのすぐ下に出す */
    const [fedError, setFedError] = useState("");
    const [codeExpired, setCodeExpired] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [fedBusy, setFedBusy] = useState(false);
    /** 済んだ知らせ（変えました）。題の下に出す */
    const [notice, setNotice] = useState("");
    const formRef = useRef<HTMLFormElement | null>(null);
    // 骨組みは、頁を開いてから 0.3 秒で出す（JavaScript が動く前の HTML の待ちと合わせて数える）
    const [boneWait] = useState(() => Math.max(0, LOADING_REVEAL_MS - Math.round(performance.now())));

    // 作り直さない（変わるたびに Google の部品が描き直される）
    const onFedBusy = useCallback((busy: boolean) => { setFedBusy(busy); if (busy) setFailure(null); }, []);
    const clearErrors = () => { setErrors({}); setFailure(null); setFedError(""); setCodeExpired(false); };
    /** 足りない欄を言って、最初の欄へ移る。足りていれば false */
    const blocked = (found: FieldErrors): boolean => {
        const names = Object.keys(found).filter((k) => found[k as FieldName]);
        if (!names.length) return false;
        setErrors(found);
        formRef.current?.querySelector<HTMLInputElement>(`[data-field="${names[0]}"]`)?.focus();
        return true;
    };
    const goTo = (next: Step) => { setStep(next); clearErrors(); setNotice(""); setPassword(""); setResetCode(""); setNewPassword(""); };

    // **replace で出る。** push にすると、ログイン済みで /login に着地する
    // たびに履歴が伸び、戻るが「/login → next → /login」の往復から
    // 抜けられなくなる（useMemberGate 側と合わせて1つの罠になっていた）。
    useEffect(() => {
        if (!loading && isAuthenticated) {
            router.replace(nextPath ?? (userId ? ROUTES.USER_PROFILE(userId) : "/"));
        }
    }, [isAuthenticated, loading, router, userId, nextPath]);

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting || fedBusy) return;
        clearErrors();
        setNotice("");
        if (blocked({ email: emailProblem(username), password: password ? undefined : "パスワードを入れてください。" })) return;
        setSubmitting(true);
        try {
            const result = await login(username.trim(), password);
            if (result.success) {
                // 新規登録時に保存した表示名があれば、プロフィールを作成
                // 登録したときと同じメールアドレスの分だけを使う。
                // グローバルな1キーだった頃は、別人が登録途中で残した名前を
                // 拾ってしまい、こちらのプロフィールに勝手に付いていた。
                const pendingKey = pendingNameKey(username);
                let pendingDisplayName: string | null = null;
                try { pendingDisplayName = localStorage.getItem(pendingKey); } catch { /* ignore */ }
                if (pendingDisplayName) {
                    // **待たない。** ここは API を2本、直列で叩く。
                    // `userFetch` はセッション最大10秒＋要求20秒なので、
                    // **1本あたり最大30秒・2本で最大60秒**「ログイン中...」の
                    // ままになる。しかもこの枝に入るのは
                    // **登録を終えたばかりの初回ログインちょうど**——
                    // 電波の悪い場所でそこを踏んだ人は、トークンはもう手元に
                    // あるのに固まった画面を見て閉じる。
                    //
                    // 落ちても控え（`pendingKey`）は残るので、**次にログイン
                    // したときにここがもう一度走る**。
                    //
                    // **`ProfileSetupBanner` は拾い直さない**（一度そう書いた
                    // が誤り）。あちらは `GET /user/profile` で名前の有無を
                    // 見て「名前を決めましょう」と促すだけで、`pendingKey` も
                    // `localStorage` も読まない。つまり次のログインまでの間、
                    // 登録時に入れた表示名は画面に出てこない。**先に着地させる。**
                    void (async () => {
                        try {
                            // PUT /user/profile は全置換なので、既にプロフィールがある場合は上書きしない
                            const check = await userFetch("/user/profile");
                            const existing = check.ok ? await check.json() as { displayName?: string } : null;
                            if (existing?.displayName) {
                                try { localStorage.removeItem(pendingKey); } catch { /* ignore */ }
                            } else {
                                const res = await userFetch("/user/profile", {
                                    method: "PUT",
                                    body: JSON.stringify({ displayName: pendingDisplayName }),
                                });
                                if (res.ok) {
                                    try { localStorage.removeItem(pendingKey); } catch { /* ignore */ }
                                }
                            }
                        } catch {
                            /* プロフィール作成失敗してもログインは成功させる — /user/profile から再設定できる */
                        }
                    })();
                }
                track("login", { method: "email" });
                showToast("ログインしました", "success");
                // インスタ風: ログイン後は自分のプロフィールページへ
                // ログインが済んだ画面に戻れても意味が無い（上のエフェクトが
                // すぐ送り返す）ので replace
                router.replace(nextPath ?? (result.userId ? ROUTES.USER_PROFILE(result.userId) : "/"));
                return; // 移るまで、送っている形のまま
            }
            setSubmitting(false);
            if (result.needsVerification) {
                setFailure({ message: "メールアドレスの確認が済んでいません。", note: "届いた確認コードを入れるとログインできます。\n届いていないときは、次の画面で送り直せます。", next: "verify" });
            } else if (result.code === "PasswordResetRequiredException") {
                setFailure({ message: "パスワードの再設定が必要です。", note: "確認コードをメールで受け取って、新しいパスワードを決めます。", next: "reset" });
            } else if (result.code === "NotAuthorizedException" || result.code === "UserNotFoundException") {
                // 登録の有無を教えない（どちらが違うかは言わない）
                setFailure({ message: "メールアドレスまたはパスワードが正しくありません。", pair: true });
            } else {
                setFailure(failureOf("ログインできませんでした。", "ログインする", result.code === "NetworkError"));
            }
        } catch {
            setSubmitting(false);
            setFailure(failureOf("ログインできませんでした。", "ログインする", true));
        }
    };

    const handleForgotSend = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting) return;
        clearErrors();
        if (blocked({ email: emailProblem(username) })) return;
        setSubmitting(true);
        const failed = (network: boolean) => failureOf("確認コードを送れませんでした。", "コードを送る", network);
        try {
            const result = await forgotPassword(username.trim());
            if (result.success) {
                goTo("forgot-confirm");
            } else {
                setFailure(result.code === "LimitExceededException" ? LIMIT : failed(result.code === "NetworkError"));
            }
        } catch {
            setFailure(failed(true));
        } finally {
            setSubmitting(false);
        }
    };

    const handleForgotConfirm = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitting) return;
        clearErrors();
        // **送る前に決まりを全部見る。** 以前は長さだけで、記号の無い `Password1` は往復してから断られていた。
        // コードの空白と全角は、欄（`CodeBoxes`）が先に直す
        if (blocked({ code: isFullCode(resetCode) ? undefined : "6桁の数字を入れてください。", newPassword: passwordProblem(newPassword) ?? undefined })) return;
        setSubmitting(true);
        const failed = (network: boolean) => failureOf("パスワードを変えられませんでした。", "パスワードを変える", network);
        try {
            const result = await confirmForgotPassword(username.trim(), resetCode, newPassword);
            if (result.success) {
                // ログインの欄へ戻して案内する（完了だけの画面を挟まない）。メールアドレスは入ったまま
                goTo("login");
                setNotice("パスワードを変えました。\n新しいパスワードでログインしてください。");
            } else if (result.code === "CodeMismatchException" || result.code === "ExpiredCodeException") {
                setCodeExpired(result.code === "ExpiredCodeException");
                blocked({ code: result.error });
            } else if (result.code === "InvalidPasswordException") {
                blocked({ newPassword: "このパスワードは使えません。決まりを見て、入れ直してください。" });
            } else {
                setFailure(result.code === "LimitExceededException" ? LIMIT : failed(result.code === "NetworkError"));
            }
        } catch {
            setFailure(failed(true));
        } finally {
            setSubmitting(false);
        }
    };

    const reason = loginReason(via);
    const doneNotice = notice || (verified && step === "login" ? "メールアドレスの確認が済みました。\nログインしてください。" : "");
    const lead = (
        <>
            {doneNotice ? (
                <p role="status" className="m-0 mt-1 lg:mt-2 flex items-start gap-2 text-sm leading-5">
                    <CheckIcon aria-hidden="true" className="mt-0.5 flex-shrink-0 text-success" style={{ width: 16, height: 16 }} />
                    <span className="whitespace-pre-line">{doneNotice}</span>
                </p>
            ) : step === "login" && !reason.need ? <Lead testId="login-reason">{reason.get}</Lead>
                : step === "forgot-send" ? <Lead>登録したメールアドレスに、確認コードを送ります。</Lead>
                : step === "forgot-confirm" ? (
                    <p role="status" className="m-0 mt-2 text-[15px] leading-[22px] text-text-2"><b className="font-semibold text-white break-all">{username.trim()}</b> に<br />6桁のコードを送りました</p>
                ) : null}
            {/* なぜログインが要るか、ログインすると何ができるか（押して来た物ごとの帯） */}
            {step === "login" && via && reason.need && (
                <NoticeBand icon={VIA_ICONS[via]} title={reason.need} testId="login-reason" className="mt-3">
                    {/* 入りきらない幅では「、」のあとで折る */}
                    <p className="m-0">{reason.get.slice(0, reason.get.indexOf("、") + 1)}<span className="inline-block">{reason.get.slice(reason.get.indexOf("、") + 1)}</span></p>
                </NoticeBand>
            )}
        </>
    );

    // 確かめている間と、ログイン済みで行き先へ移る間。**送っている間は形を替えない**（`login` も `loading` を立てる）
    if ((loading || isAuthenticated) && !submitting && !fedBusy) {
        return <Frame step={step} pictures={false} lead={lead}><LoginBones wait={boneWait} /></Frame>;
    }

    /** 欄に共通の形と、誤りの結び付け。入れ直したら、赤い枠と文を消す */
    const bind = (name: FieldName, id: string, set: (v: string) => void, describedBy?: string) => {
        const wrong = errors[name];
        const pair = failure?.pair && (name === "email" || name === "password");
        return {
            id, "data-field": name, required: true, className: `${LOGIN_INPUT_CLASS} read-only:opacity-60`,
            // 送っている間は `disabled` でなく `readOnly`。`disabled` だとフォーカスが外れ、断られてすぐ直す欄へ移すこともできない
            readOnly: submitting,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                set(e.target.value);
                if (wrong) setErrors((prev) => ({ ...prev, [name]: undefined }));
                if (pair) setFailure(null);
            },
            "aria-invalid": wrong || pair ? true as const : undefined,
            "aria-describedby": [wrong && `${id}-error`, pair && "login-form-error", describedBy].filter(Boolean).join(" ") || undefined,
        };
    };
    const label = (id: string, text: string) => <label htmlFor={id} className={FIELD_LABEL_CLASS}>{text}</label>;
    const errorOf = (name: FieldName, id: string) => errors[name] && <SendError id={`${id}-error`} message={errors[name]} className="mt-2" />;
    const emailField = (id: string) => (
        <>
            {label(id, "メールアドレス")}
            <input type="email" autoComplete="email" placeholder="you@example.com" value={username} {...bind("email", id, setUsername)} />
            {errorOf("email", id)}
        </>
    );
    const spinner = submitting && <ArrowPathIcon aria-hidden="true" className="motion-safe:animate-spin" style={{ width: 20, height: 20 }} />;
    const off = submitting || undefined;
    const touch = { touchAction: "manipulation" } as const;
    const failureNote = failure && <SendError id="login-form-error" message={failure.message} note={failure.note} className="mt-3" />;
    const primary = (label: string, line = false) => (
        <button type="submit" aria-disabled={off} className={`${line ? LOGIN_LINE_CLASS : `${LOGIN_PRIMARY_CLASS} [@media(max-height:720px)]:min-h-12`} ${line ? "mt-3" : "mt-4"}`} style={touch}>
            {spinner}{label}
        </button>
    );
    const backToLogin = (
        <button type="button" onClick={submitting ? undefined : () => goTo("login")} aria-disabled={off} className={`${LOGIN_LINE_CLASS} mt-3`} style={touch}>
            ログインに戻る
        </button>
    );

    const loginForm = () => (
        <form ref={formRef} onSubmit={handleLogin} noValidate inert={fedBusy} className={`transition-opacity ${fedBusy ? "opacity-50" : ""}`}>
            {emailField("login-email")}
            <div className="relative">
                <div className="flex min-h-[44px] items-end">{label("login-password", "パスワード")}</div>
                <input type="password" autoComplete="current-password" value={password} {...bind("password", "login-password", setPassword)} />
                {/* 見た目は題の横、読み上げとキーの順は欄のあと */}
                <button type="button" onClick={() => goTo("forgot-send")} disabled={submitting}
                    className="absolute right-0 top-0 flex h-[44px] items-end pb-1.5 text-sm text-text-2 hover:text-white transition-colors disabled:opacity-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent rounded-sm"
                    style={touch}>
                    パスワードを忘れた
                </button>
                {errorOf("password", "login-password")}
            </div>
            {failureNote}
            {failure?.next === "verify" && (
                <Link href={`/signup?email=${encodeURIComponent(username.trim())}`} prefetch={false} className={`${LOGIN_PRIMARY_CLASS} mt-4`} style={touch}>
                    確認コードを入れる、送り直す
                </Link>
            )}
            {failure?.next === "reset" && (
                <button type="button" onClick={() => goTo("forgot-send")} className={`${LOGIN_PRIMARY_CLASS} mt-4`} style={touch}>パスワードを決め直す</button>
            )}
            {primary("ログインする", !!failure?.next)}
            {/* 登録先へ next と via を維持する */}
            {!failure?.next && (
                <Link href={signupHref} prefetch={false} aria-disabled={off} className={`${LOGIN_LINE_CLASS} mt-3`} style={touch}>
                    新規登録する
                </Link>
            )}
        </form>
    );

    const confirmForm = () => {
        const onCode = (v: string) => {
            setResetCode(v);
            if (errors.code) setErrors((prev) => ({ ...prev, code: undefined }));
            setCodeExpired(false);
            // 6桁そろったら、続けて新しいパスワードを打てるように欄を移す（iOS と同じ）
            if (isFullCode(v) && !isFullCode(resetCode)) formRef.current?.querySelector<HTMLInputElement>('[data-field="newPassword"]')?.focus();
        };
        return (
            <form ref={formRef} onSubmit={handleForgotConfirm} noValidate>
                {/* 打ち間違えたメールアドレスへ送った人の戻り道 */}
                <button type="button" onClick={submitting ? undefined : () => goTo("forgot-send")} aria-disabled={off}
                    className="inline-flex min-h-[44px] items-center rounded text-sm font-semibold text-accent hover:text-accent-strong transition-colors aria-disabled:opacity-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent" style={touch}>
                    メールアドレスを変える
                </button>
                {/* 端末の鍵束が新しいパスワードを結び付ける手がかり */}
                <input type="email" autoComplete="username" value={username} readOnly hidden />
                <div className="mt-1">
                    {label("reset-code", "確認コード")}
                    <CodeBoxes id="reset-code" data-field="code" required readOnly={submitting} value={resetCode} onValue={onCode}
                        aria-invalid={errors.code ? true : undefined} aria-describedby={errors.code ? "reset-code-error" : undefined} />
                    {errorOf("code", "reset-code")}
                </div>
                {codeExpired && (
                    <button type="button" onClick={() => goTo("forgot-send")} className={`${LOGIN_LINE_CLASS} mt-3`} style={touch}>コードを送り直す</button>
                )}
                <div className="mt-4">
                    {label("reset-new-password", "新しいパスワード")}
                    <input type="password" autoComplete="new-password" value={newPassword} {...bind("newPassword", "reset-new-password", setNewPassword, "reset-password-rule")} />
                    {errorOf("newPassword", "reset-new-password")}
                </div>
                <PasswordRules id="reset-password-rule" password={newPassword} className="mt-2" />
                {failureNote}
                {primary("パスワードを変える")}
                {backToLogin}
            </form>
        );
    };

    return (
        <Frame step={step} lead={lead}>
            {step === "login" && (
                <div className="mt-4 lg:mt-6">
                    {/* Apple と Google（札 journey.photo-ios#730）。サーバーが Web の宛先を返したものだけ。使えないと分かったら詰める */}
                    <FederatedSignIn mode="continue" seats from={signupFromVia(via)} onError={setFedError} onBusyChange={onFedBusy}
                        below={fedError ? <SendError id="login-fed-error" message={sentence(fedError)} className="mt-1" /> : undefined} />
                    <div className="mt-3 [&:first-child]:mt-0 [@media(max-height:720px)]:mt-4">{loginForm()}</div>
                </div>
            )}
            {step === "forgot-send" && (
                <form ref={formRef} onSubmit={handleForgotSend} noValidate className="mt-4 lg:mt-6">
                    {emailField("reset-email")}
                    {failureNote}
                    {primary("コードを送る")}
                    {backToLogin}
                </form>
            )}
            {step === "forgot-confirm" && confirmForm()}
        </Frame>
    );
}

export default function LoginPage() {
    return (
        // **最初の HTML に焼かれるのはこの fallback。** 題と写真の枠を先に出し、真っ黒の画面を見せない
        <Suspense fallback={<Frame step="login" pictures={false} lead={<Lead>{LOGIN_REASON_GENERIC_JA}</Lead>}><LoginBones /></Frame>}>
            <LoginForm />
        </Suspense>
    );
}
