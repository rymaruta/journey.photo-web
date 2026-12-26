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
 * **登録するとできること**の札（ホームと写真の頁で同じ形・板 Photo_detail の10・2026-12-26）。
 *
 * ログインしていない人にだけ出す（確かめ中は出さない）。スマホは縦に4行、PC は1本の横長の札。
 * 以前の写真の頁は、写真を地にした札4枚の上に白い印を重ねていた（写真の上に物を置かない決まりと合わない）。
 * どちらの頁も塗りのボタンは頁の主の操作（いいねする、写真を投稿する）に残すので、ここの登録は線のボタン。
 */
export default function SignUpBenefits({ locale, className = "" }: { locale: Locale; className?: string }) {
    const auth = useAuth();
    const pathname = usePathname();
    if (!showsSignupBenefits(auth)) return null;
    const lang = locale === "en" ? "en" : "ja";
    const headingId = "signup-benefits-heading";
    const focus = "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";
    return (
        <section aria-labelledby={headingId} data-testid="signup-benefits"
                 className={`rounded-2xl bg-surface ring-1 ring-inset ring-line p-4 lg:flex lg:items-center lg:gap-8 lg:px-8 lg:py-6 ${className}`}>
            <h2 id={headingId} className="m-0 flex-shrink-0 font-serif text-lg font-bold text-white">{SIGNUP_BENEFITS_HEADING[lang]}</h2>
            <ul className="m-0 mt-4 p-0 grid gap-3 lg:mt-0 lg:flex-1 lg:grid-cols-[repeat(2,max-content)] lg:justify-center lg:gap-x-8" style={{ listStyle: "none" }}>
                {SIGNUP_BENEFITS.map((b) => {
                    const Icon = ICONS[b.id];
                    return (
                        <li key={b.id} className="flex items-center gap-3 text-sm text-text-2">
                            <span aria-hidden="true" className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-surface-4">
                                <Icon className="h-4 w-4 text-white" />
                            </span>
                            {b[lang]}
                        </li>
                    );
                })}
            </ul>
            <div className="mt-5 flex flex-shrink-0 items-center gap-4 lg:mt-0">
                <Link href={signupBenefitsSignupHref(pathname)} prefetch={false} data-testid="signup-benefits-signup"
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
