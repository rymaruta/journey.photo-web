import { describe, it, expect } from "vitest";
import { photoSideRowIds } from "../photoRows";
import { commentsId } from "../comments";
import { likersId } from "../likers";
import { companionsId } from "../companions";
import { viewsId } from "../photoViewsPublic";
import { storyRepliesId } from "../storyReplies";
import { storyVotesId } from "../storyVotes";

describe("写真と一緒に消す行（photoSideRowIds）", () => {
    // 消すと戻せない。増やす・減らすのは意図して（この一覧を直して）だけ
    it("消す鍵はこの6つで、書く側の綴りと同じ", () => {
        expect(photoSideRowIds("p1")).toEqual(["comments#p1", "likers#p1", "companions#p1", "views#p1", "storyreplies#p1", "storyvotes#p1"]);
        expect(photoSideRowIds("p1")).toEqual([commentsId("p1"), likersId("p1"), companionsId("p1"), viewsId("p1"), storyRepliesId("p1"), storyVotesId("p1")]);
    });
});
