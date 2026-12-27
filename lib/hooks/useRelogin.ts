"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../../app/auth/context";
import { loginWithNext } from "../routes";

/**
 * 「ログインし直す」。**先にログアウトする**——端末にログインの印が残ったままログインの頁へ行くと、
 * 入れている人と見なされて元の頁へ押し返される。ログインの後は、今の頁へ戻る
 */
export function useRelogin(): () => Promise<void> {
    const { logout } = useAuth();
    const router = useRouter();
    return useCallback(async () => {
        const to = loginWithNext(window.location.pathname + window.location.search);
        await logout();
        router.replace(to);
    }, [logout, router]);
}
