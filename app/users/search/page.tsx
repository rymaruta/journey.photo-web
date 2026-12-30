import { CONTRIBUTORS_MAX, contributorsOf, recentContributors } from "@/lib/server/contributors";
import { loadAllPhotos } from "@/lib/server/photos";
import UserSearchClient from "./UserSearchClient";

/** ユーザーを探す頁。何も打っていないときに並べる投稿者は、ビルドの時に公開の写真から数える */
export default async function UserSearchPage() {
    const contributors = contributorsOf(await loadAllPhotos());
    return <UserSearchClient contributors={contributors.slice(0, CONTRIBUTORS_MAX)} recent={recentContributors(contributors)} />;
}
