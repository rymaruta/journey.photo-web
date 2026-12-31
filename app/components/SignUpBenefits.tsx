"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PlusIcon, MapPinIcon, CalendarIcon, ChatBubbleOvalLeftIcon } from "@heroicons/react/24/outline";
import type { Locale } from "@/lib/data/photos";
import { useAuth } from "../auth/context";
import { BTN_LINE } from "./buttonStyles";
import {
    SIGNUP_BENEFITS, SIGNUP_BENEFITS_HEADING, SIGN_IN_ASK_SIGNUP, SIGN_IN_ASK_LOGIN,
    signupBenefitsSignupHref, signupBenefitsLoginHref, showsSignupBenefits, type SignUpBenefitId,
} from "@/lib/auth/signupBenefits";

const ICONS: Record<SignUpBenefitId, React.ComponentType<React.SVGProps<SVGSVGElement>>> = {
    post: PlusIcon,
    wantToGo: MapPinIcon,
    tripPlan: CalendarIcon,
    message: ChatBubbleOvalLeftIcon,
};

/**
 * **登録するとできること**（ホームと写真の頁で同じ形・iOS の `HomeSignUpBenefitsView`）。
 *
 * ログインしていない人にだけ出す（確かめ中は出さない）。スマホは押せる札を2列、PC は1段に4枚。どの札も登録の頁へ行く。
 * iOS は札の絵に写真を敷いて印を重ねるが、写真の上に物を置かない決まりなので、ここの印は無地の上に置く。
 * どちらの頁も塗りのボタンは頁の主の操作（いいねする、写真を投稿する）に残すので、下の登録は線のボタン。
 */
export default function SignUpBenefits({ locale, className = "" }: { locale: Locale; className?: string }) {
    const auth = useAuth();
    const pathname = usePathname();
    if (!showsSignupBenefits(auth)) return null;
    const lang = locale === "en" ? "en" : "ja";
    const headingId = "signup-benefits-heading";
    const focus = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
    const signup = signupBenefitsSignupHref(pathname);
    return (
        <section aria-labelledby={headingId} data-testid="signup-benefits" className={`flex flex-col gap-3 ${className}`}>
            <h2 id={headingId} className="m-0 eyebrow eyebrow-line text-accent">{SIGNUP_BENEFITS_HEADING[lang]}</h2>
            <ul className="m-0 p-0 grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-4" style={{ listStyle: "none" }}>
                {SIGNUP_BENEFITS.map((b) => {
                    const Icon = ICONS[b.id];
                    return (
                        <li key={b.id} className="m-0 p-0 flex">
                            <Link href={signup} prefetch={false}
                                  className={`flex w-full flex-col gap-2 rounded-xl bg-surface p-2 text-white no-underline ring-1 ring-inset ring-line transition-colors hover:bg-surface-2 ${focus}`}
                                  style={{ touchAction: "manipulation" }}>
                                <span aria-hidden="true" className="flex items-center justify-center rounded-lg bg-surface-3" style={{ height: 58 }}>
                                    <Icon style={{ width: 26, height: 26 }} />
                                </span>
                                <span className="font-semibold [word-break:auto-phrase]" style={{ fontSize: "13px", lineHeight: "18px" }}>{b[lang]}</span>
                            </Link>
                        </li>
                    );
                })}
            </ul>
            <div className="flex items-center gap-4">
                <Link href={signup} prefetch={false} data-testid="signup-benefits-signup"
                      className={`inline-flex items-center justify-center no-underline hover:bg-white/10 ${BTN_LINE} ${focus}`}
                      style={{ touchAction: "manipulation" }}>
                    {SIGN_IN_ASK_SIGNUP[lang]}
                </Link>
                <Link href={signupBenefitsLoginHref(pathname)} prefetch={false} data-testid="signup-benefits-login"
                      className={`inline-flex min-h-[44px] items-center justify-center rounded-sm text-base text-white no-underline hover:text-white/80 ${focus}`}
                      style={{ touchAction: "manipulation" }}>
                    {SIGN_IN_ASK_LOGIN[lang]}
                </Link>
            </div>
        </section>
    );
}
