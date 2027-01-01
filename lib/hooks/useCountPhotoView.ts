import { useEffect } from "react";
import { useAuth } from "@/app/auth/context";
import { sendPhotoView, WATCH_MS } from "@/lib/utils/photoView";

/** 写真を `WATCH_MS` 以上開いていたら、見た人に数える。自分の写真と、送って通り過ぎた写真は数えない */
export function useCountPhotoView(photo: { id: string; userId?: string } | null | undefined) {
    const { userId, loading } = useAuth();
    const id = photo?.id;
    const mine = !!userId && photo?.userId === userId;
    useEffect(() => {
        if (!id || loading || mine) return;
        const timer = setTimeout(() => void sendPhotoView(id, userId ?? null), WATCH_MS);
        return () => clearTimeout(timer);
    }, [id, userId, loading, mine]);
}
