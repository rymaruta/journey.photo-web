"use client";

import { APP_STORE_URL } from "@/app/components/AppInstallCard";
import { BTN_FILL } from "@/app/components/buttonStyles";
import { HIDE_ON_ANDROID_ATTR } from "@/lib/utils/androidHide";
import { track } from "@/lib/utils/analytics";

/** アプリだけの機能の頁の、次の一手（板 Static 6）。Android にはアプリが無いので出さない（足もとの札と同じ） */
export default function HelpAppStore({ have }: { have: string }) {
    return (
        <div className="mt-5 lg:mt-6" data-testid="help-app-store" {...{ [HIDE_ON_ANDROID_ATTR]: "" }}>
            <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer"
               onClick={() => track("app_store_click", { placement: "help" })}
               className={`${BTN_FILL} flex w-full lg:inline-flex lg:w-auto items-center justify-center bg-accent-fill text-ink hover:brightness-110 transition focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-black`}>
                App Store で入手する
            </a>
            <p className="m-0 mt-2 lg:mt-3 text-center lg:text-left text-sm text-text-3">{have}</p>
        </div>
    );
}
