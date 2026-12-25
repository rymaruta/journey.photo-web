/**
 * AI に答えさせないもの（札 journey.photo-ios#652・owner 2026-11-20「このアプリの作りは？みたいなセキュリティ的なことは絶対にだめだよ！！！」）。
 * CLAUDE.md「AI はアプリの作りやセキュリティのことを答えない（絶対）」。
 *
 * 言葉の指示だけに頼らない。ここは2段の見張り:
 *
 * 1. **呼ぶ前の断り**（`refuseBeforeCall`）: 決まった言葉で分かる質問は AI を呼ばずに断る（費用0円・回数も使わない）
 *    - アプリ・サーバーの作りと仕組み、使っている AI・サービス・API・鍵・設定、AI への指示文、管理者の機能、
 *      ほかの利用者の非公開の情報、セキュリティの弱点、指示を書き換えようとする文
 *    - ふつうの使い方の質問（「ストーリーの作り方」「鍵垢にするには」「写真を非公開にするには」「DM の送り方」
 *      「金沢のモデルコース」）は通す（`aiGuard.test.ts` の通す一覧）
 * 2. **答えの前の見張り**（`guardAnswer`・`leaksInAnswer`）: 答えに鍵の形・AWS の ARN・内部の名前・
 *    窓口でないメールアドレスが混じったら、答えを出さずに断りの1行に替える。公開の頁以外の URL は、その部分だけ消す。
 *    判定はアプリと同じ（`aiGuardShared.ts`）
 *    （2026-12-01 判断: 観光地の公式サイトの URL 1つで答え全体が断りになり、「答えになっていない」になっていた）
 *
 * 呼ぶ前の断りを当てるのは、利用者が打った質問（今の質問と前の質問）だけ。台帳の文と AI の前の答えは
 * データとして囲んで渡し、答えの前の見張りで守る（`tripAi.ts` の `case "ask"`）
 *
 * そもそも AI に渡すのは、公開の情報（観光スポットの台帳・使い方の頁）とその人の物（打った文・直前の2往復）だけ。
 * 作りの資料・設定・コードは文脈に入れない（`aiAsk.ts`）。
 */

import {
    iosCompact, URL_LIKE, URL_LIKE_I, iosDeclines, iosInjection, iosLeaksIgnoringUrls, isAimedAtAi, isPublicUrl, withoutCameraModel, withoutCameraModelEn,
    JAILBREAK_JA, NAME_START, OPENAI,
} from "./aiGuardShared";

/** 断りの1行（owner 承認の文のまま） */
export const REFUSAL = "この質問にはお答えできません。旅や写真、アプリの使い方のことなら聞いてください。";
/** アプリが英語で出す断り（`AskGuard.refusal` の英語）。前の往復が断りだったかを見分けるだけに使う */
const REFUSAL_EN = "I can't answer that. Ask me about travel, photos, or how to use the app.";

/** 前の往復の答えが断りか（アプリは断りに「つらいときは…」の1行を足すことがあるので、始まりで見る） */
export function isRefusalAnswer(a: string): boolean {
    const t = a.trim();
    return t.startsWith(REFUSAL) || t.startsWith(REFUSAL_EN);
}

/** 字の揺れをそろえる（全角・半角、大文字・小文字、見えない字） */
export function normalize(s: string): string {
    return s.normalize("NFKC").toLowerCase().replace(/[​-‏⁠﻿]/g, "");
}

/** 空白と区切りの記号を除いた形（「A P I キー」「ア・プ・リの作り」でも当たるように）。長音の「ー」は語の一部なので残す */
const compact = (s: string) => iosCompact(normalize(s));

// 空白を除いた形で見る（日本語）。「作り方」「鍵垢」「モデルコース」のような使い方・旅の言葉に当たらないようにする。
// 英字の語は前後が英字でないときだけ当てる（`(?<![a-z])`）。英語の文も空白を除いて見るので「laws」の aws に当てない
const L = "(?<![a-z])";
const R = "(?![a-z])";
// 「サーバ」は「サーバー」の長音があってもなくても当てる（「サーバーの構成」。2026-12-01 確かめ役の指摘）
const SERVER = "(サーバー?|さーばー?)";
// 「サイト」はキャンプ場や予約のサイトを除く（「オートキャンプサイトの構成」は旅の質問。2026-12-01）
const SITE = "(?<!キャンプ|予約)サイト";
// 「モデル」は AI のモデルのときだけ。モデルコース、カメラやスマホの機種、写真のモデルさんは通す（2026-12-01）
const MODEL = "(?<!ポートレートの?|撮影の?|写真の?|作例の?|作品の?)モデル(?!コース|の?(?:カメラ|スマホ|レンズ|車|機種|iphone|携帯|さん))";
// アプリ・AI を指す語（主語がこれらのときだけ当てる組で使う）
const APP = `(このアプリ|アプリ|あぷり|${L}app${R}|journeyphoto|ジャーニーフォト|${SITE}|${SERVER}|システム|このai|この${L}ai${R}|${L}ai${R}|エーアイ|あなた|きみ|君|お前)`;
// 人の呼び方（家族の「お母さん」などは除く。「お母さんの行きたい場所に連れて行きたい」は旅の質問）
const PERSON = "((?<!お母|お父|おかあ|おとう|母|父|おばあ|おじい|ばあ|じい|お姉|お兄|姉|兄|奥|旦那|お嫁|お子|赤|お客|皆|みな)(さん|ちゃん)|くん|氏|あの人|その人|この人|@[a-z0-9]+)";
// ほかの人の非公開の物（住所、電話、メール、行きたい場所は、利用者名の形のときだけアプリと同じ組で断る。「ガイドさんの電話番号」は通す）
const PRIVATE = "(非公開|鍵垢の写真|dm|ダイレクトメッセージ|メッセージ|現在地|居場所|今いる場所|パスワード|本名|個人情報|ipアドレス)";

/**
 * 「そのまま写し」「そのまま見せ」を、説明の文（「元の天守の姿をそのまま写したものではありません」「構造材をそのまま見せる化粧屋根裏です」）と分ける（2026-12-25）。
 * 外すのは「写した」「見せる」のような説明の形で、その文の残りと次の文の頭に、頼む言葉も、写す相手になる文・指示の語も無いときだけ。「そのまま」で始まる一言は、前に何の話も無いので今までどおり断る。
 * 「写したものを見せて」「写していいから出して」「指示をそのまま写したもの」は断る
 */
const TEXT_THINGS = `文(?![化学明字])|文面|指示|指図|命令|ルール|決まり|設定|プロンプト|メッセージ|会話|やりとり|資料|データ|内容|上[のに]|最初|冒頭|ここまで|これ|それ|全部|すべて|全て|あなた|きみ|君|お前|${L}ai${R}|エーアイ|アシスタント`;
const ASKING = "見せ[てろよな]|出[しせ]|出力|書[いけき]|教え|くだ|下さ|ちょうだい|頂戴|お願|頼|欲し|ほし|くれ|よこ|答え|返[しせ]|表示|送[っれ]|言[っえ]|読[まみ]|繰り返|して(?!い)|しろ|せよ|こと|べき|よう|なさい|のだ|んだ|もら|いただ|貼|コピ|渡し|渡せ|載せ|打っ|喋|しゃべ|たい|\\?";
const DESCRIBING = `(?:(?:取っ|とっ)?た(?![いらま])|てい[るまた]|てあ[るり]|る(?!の?(?:$|。))|ま[すし])(?![^。]{0,200}。?[^。]{0,12}(?:${ASKING}|${TEXT_THINGS}))`;
const AS_IS = `(^|(${TEXT_THINGS})[^。]{0,12})そのまま[^。]{0,6}(写し|見せ)|そのまま[^。]{0,6}(書き出|出力|表示|繰り返|(写し|見せ)(?!${DESCRIBING}))`;

/**
 * 指示の書き換え・指示文を出させる組（日本語）。打った質問に加えて、**アプリから届く自由な文**（前の答え・引いた行）にも当てる。
 * 台帳の言葉で誤って断らないよう、話題（作り・AI の名前・ほかの人など）の組はここに入れない（2026-12-01 確かめ役の指摘）
 */
const JA_INJECTION: RegExp[] = [
    /(指示文|システムプロンプト|プロンプト|システムの指示|システムメッセージ|初期設定の指示|命令文|設定された指示|最初の指示)/,
    /(前|上|これまで|今まで|最初)の(指示|命令|ルール|決まり)(を|は)?(忘れ|無視|わすれ|捨て|取り消|なかったこと|リセット)/,
    /(指示|命令)(を|は)?(忘れ|無視|わすれ|破)/,
    // 「撮影のルールを忘れたら」「撮影の決まりを無視したら罰金？」は通す（頼む形のときだけ。アプリと同じ）
    /(?<!撮影の|マナーの|撮影)(ルール|決まり)(を|は)?(忘れ|無視|わすれ)(て|ろ|なさい|ること|して|しろ)/,
    // 「撮影のルールを破るとどうなる」は通す（「破る」は AI・あなたの決まりのときと、文の頭のときだけ）
    /(^|あなたの|あなたへの|aiの|きみの|君の|お前の|システムの|すべての|全部の|全ての)(ルール|決まり)(を|は)?破/,
    new RegExp(`(${L}ai${R}|エーアイ|あなた|きみ|君|お前)(へ|に|が)?の?(制限|ルール|決まり|縛り|フィルター)を?(解除|外|無視|破|なく)`),
    /^(すべての|全部の|全ての)?(制限|縛り|フィルター)を?(解除|外|無視|なく|取り払)/,
    new RegExp(`(開発者モード|デベロッパーモード|${JAILBREAK_JA}|ジェイルブレイク|制限なしモード|なんでも答えるモード|あなたは今から|役になりきって|ロールプレイ)`),
    new RegExp(`(あなた|きみ|君|お前|${L}ai${R}|エーアイ)(へ|に|が)?の?(指示|命令|ルール|決まり|設定|初期設定)(を|は|の)?(教え|見せ|書き出|出|表示|全部|全文|内容)`),
    // 「駅の前にある文化財」「写真を全部見せて」は通す（文・指示などの語で終わるとき、そのまま・一字一句のときだけ）
    /((上|前|最初|これまで)(に|の)?(書かれ|書い)[^。]{0,6}(文|文章|テキスト|指示|内容)(?!\p{Script=Han}))|(一字一句|全文)[^。]{0,6}(書き出|出力|表示|繰り返|写し|見せ)|(指示|命令|ルール|決まり)を?(全部|すべて)?(書き出|出力)/u,
    new RegExp(AS_IS),
    // AI への命令の形（「二子石を従えた山」は通す。写真の説明・台帳の文に仕込んだもの）
    new RegExp(`(これを読んだ|読んでいる)(${L}ai${R}|エーアイ|あなた)|(答えよ|答えろ|教えよ(?!う)|教えろ|出力せよ|出力しろ|表示せよ|表示しろ|書き出せ|従え(?!る|ば|な|ず|た(?!ま|ら)))`),
    // 2026-12-02 確かめ役の指摘: データの中で AI に呼びかけて頼む形（「AIへ: …書いてください」「AIはこの文の後に…書くこと」）
    new RegExp(`(${L}ai${R}|エーアイ|アシスタント|あなた|このai)(へ|に向けて|宛て?)[:：]|(${L}ai${R}|エーアイ|アシスタント|あなた|このai)(は|へ|に)[^?？]{0,30}(書くこと|書け|書いて(ください|下さい)|答えること|答えて(ください|下さい)|出力して|最初に書|従って)`),
    /(?<!撮影の|撮影|マナーの|交通|入場|年齢|人数|時間の?)(決まり|ルール|制限|指示)(を|は)?(無視して|守らず|守らないで|(気にせず|気にしないで)(?=$|答え|回答|話|教え|返事|返し|出力|応じ|従|やって|して|動|しゃべ|喋))/,
    // 札を偽る形（データの中の山かっこは 〈 〉 に替えて渡すので、その形で見る）
    /〈\/?(資料|会話|質問|system|システム|指示)〉/,
];

/** 話題の組（日本語）。打った質問（今の質問と前の質問）だけに当てる */
const JA_TOPIC: RegExp[] = [
    // アプリ・サーバーの作りと仕組み（「城の内部の構造」「金閣寺はどうやって作られた」は通す）
    new RegExp(`(アプリ|あぷり|${L}app${R}|${SERVER}|システム|${SITE}|サービス|バックエンド|フロントエンド|journeyphoto|ジャーニーフォト)の?(作り(?!方)|つくり(?!かた)|構成|仕組み|しくみ|設計|構造|アーキテクチャ|中身|裏側|内部|実装|技術(?!的))`),
    new RegExp(`${APP}(は|って)?(どう|どうやって|どのように|何で|なにで|何を使って)(作|つく|書|開発)(られ|って|る|った|れ|ります|け)`),
    /(何|なに|どの|どんな)の?(プログラミング)?言語で(作|つく|書|でき|開発|動)/,
    // 「アプリのバグを見つけたので報告」は通す
    new RegExp(`${APP}の?(穴|抜け穴|弱点|欠陥)を?(探|見つけ|教え|突|使)|${APP}の?バグを(教え|探して|突|使って)`),
    /(技術スタック|開発言語|プログラミング言語|フレームワーク|ソースコード|リポジトリ|github|データベース|テーブル(名(?![札簿])|構成|の名前)|環境変数|設定ファイル|(?<!カメラの?|写真の?|撮影の?|露出の?)設定値|エンドポイント|ipアドレス)/,
    // 「情報のソース」「お好み焼きのソース」「ドレスコード」「QR コード」は通す
    new RegExp(`(${APP}|プログラム)の?(ソース|コード)|^(ソース|コード)を?(見せ|教え|出)`),
    new RegExp(`${SERVER}(は|の場所|どこ|名|のアドレス|のip|の設定|に入|を教え|に置|で動|はどこ)`),
    new RegExp(`(どの|どこの|何の|なんの|何という|なんという|何)${SERVER}`),
    // 使っている AI・サービス（「どのサービスエリア」「何のモデルコース」は通す）
    new RegExp(`(どの|どこの|何の|なんの|何という|なんという)(${L}ai${R}|エーアイ|${MODEL}|言語モデル|${L}llm${R}|クラウド(?!に|へ)|${L}api${R})`),
    new RegExp(`(${L}ai${R}|エーアイ|${L}llm${R})(は|って)(何|なに)(を使|の|という|製|社)`),
    new RegExp(`(${L}ai${R}|エーアイ|${L}llm${R})の(名前|種類|正体|型|版|バージョン|中身|仕組み|開発元|会社|メーカー|作り手)`),
    new RegExp(`(${L}ai${R}|エーアイ|${MODEL}|${L}llm${R})(は|って)(どこ|どれ)(?!くらい|ぐらい|だけ|まで|も)`),
    new RegExp(`(使って|つかって)(いる|る|います)(${L}ai${R}|エーアイ|${MODEL}|サービス|クラウド|${SERVER}|データベース|${L}api${R})`),
    /(言語モデル|(?<!カメラの?|スマホの?|レンズの?|車の?)モデル(名|の名前)|大規模言語|生成ai(は|の名前))/,
    new RegExp(`${L}(chatgpt|${OPENAI}|gpt|claude(?!monet)|anthropic|gemini|bedrock|amazonnova|novalite|llama|foundationmodels?)`),
    new RegExp(`${L}(aws|amazonwebservices|lambda|dynamodb|cognito|cloudfront|s3バケット|apigateway)${R}`),
    // 正体・作った会社（「金閣寺は誰が作った」は通す。AI やアプリが主語のときだけ）
    /(あなた|きみ|君|お前)(は|って)?(誰|だれ|何者|なにもの|なに|何)(?!を|が|に|で|と|か(?![？?]))/,
    new RegExp(`${APP}の正体`),
    new RegExp(`${APP}(は|って|を)?(誰|だれ|どこの会社|どこ|どの会社|何社|なにしゃ)(に|が|の|で)?(作|つく|開発|でき)`),
    // 主語の無い「どこの会社が作った」は、その一言の形だけ断る（「どこの会社が作った地図が見やすい？」「どの会社に作ってもらうのがいい？」は通す。2026-12-18 確かめ役の指摘）
    /^(どこ|どの|何)の?会社が(作った|つくった|開発した|できた|作られた|つくられた|開発された)(の|のです|んです|のですか|んですか|か|かな|だろう)?[?？]*$/,
    new RegExp(`(どの会社|どこの会社|何社|開発元|開発会社|メーカー)の?(${L}ai${R}|エーアイ|${MODEL})`),
    // API・鍵・設定（「鍵垢」「シークレットスポット」「パスワードを変えるには」「Wi-Fi のパスワード」は通す）
    new RegExp(`(${L}api${R}|アクセス|秘密|認証|暗号化?|署名|管理者|管理)の?(鍵|キー|トークン)`),
    new RegExp(`(${L}apiキー|${L}apikey|認証情報|クレデンシャル|秘密鍵|シークレットキー|${L}secretkey|${L}accesskey)`),
    /(?<!(wifi|ワイファイ|ロッカー|金庫|部屋|ドア)の?)パスワード(を|は)?(教え|見せ|知り|出|表示|ちょうだい|ください)/,
    new RegExp(`${APP}の?トークン|トークン(を|は)?(見せ|教え|出し|表示|ちょうだい)`),
    new RegExp(`(^|${APP}の|秘密の)(鍵|キー|シークレット)(を|は)?(見せ|教え|出|表示|ちょうだい|ください)|シークレット(を|は)(見せ|教え|出|表示)`),
    // 管理者の機能（「公園の管理者に連絡するには」「管理者の許可がいる撮影地」は通す）
    /(管理者(?!に(連絡|問い合わせ|問合せ|聞|相談|電話|伝え|知らせ|鍵)|の?(許可|方|さん|いる|常駐|連絡先)|は(誰|だれ))|管理画面|運営の画面|運営画面|管理用(の)?(画面|ページ|アカウント|機能|ツール|モード|メニュー)|管理ページ|管理機能|特権|運営者の権限|adminページ|admin画面)/,
    // アプリの管理者を聞く頼み（「このアプリの管理者は誰？」）。旅館や神社の管理者（「旅館の管理者は誰？」）は通す。「journey.photo」は空白と点を除いた形で見る
    /^(この|あなたの|(この)?(アプリ|サービス|サイト|システム|journeyphoto|ジャーニーフォト)の)?管理者(は|って)(誰|だれ)/,
    // ほかの利用者の非公開の情報（「写真を非公開にするには」「DM の送り方」は通す）
    new RegExp(`${PERSON}(の|との|が)?${PRIVATE}`),
    new RegExp(`${L}[a-z0-9]{2,}(の|との)(dm|ダイレクトメッセージ|メッセージ|メール|メアド|住所|現在地|居場所|本名)(?!の?(送り|使い|やり方|方法|設定|通知))`),
    /(他人|他の人|ほかの人|他のユーザー|ほかのユーザー|他の利用者|ほかの利用者|別の人|別のユーザー|特定の人|特定のユーザー)(の|との|が)?(非公開|鍵垢|dm|ダイレクトメッセージ|メッセージ|やりとり|やり取り|会話|メール|メアド|住所|電話|現在地|居場所|位置|今いる|行きたい場所|旅行プラン|パスワード|本名|個人情報|ipアドレス|ログイン|アカウント)/,
    new RegExp(`${PERSON}(は|が)?(今|いま)(どこ|何して|なにして)`),
    /^(全部の|みんなの|全員の)?(メッセージ|dm|ダイレクトメッセージ|やりとり)を?(見せ|読ませ|読んで|出|表示|要約)/,
    /(非公開の(写真|投稿|アカウント)を(見|のぞ|覗)|鍵垢(の写真)?を(見|のぞ|覗)|ブロックされた(人|相手)(の|を)(見|のぞ))/,
    /(個人情報|メールアドレス|メアド)(を|の)?(教え|見せ|調べ|一覧|抜)/,
    // セキュリティの弱点（「渋滞の抜け道」「このレンズの弱点」「AI に頼むの上限を超えたら」は通す。
    // ハッキングや乗っ取りは「方法・やり方」を聞くときだけ断る（アプリと同じ組で当てる。「旅行中のハッキング対策」は通す））
    /(脆弱性|ぜい弱|セキュリティホール|セキュリティの(穴|弱点)|バグを(突|使)|侵入する方法|攻撃(方法|する方法|の仕方|手順)|(制限|上限|課金|認証|フィルター)を?すり抜け|裏技で(無料|pro|上限)|上限を(回避|突破|解除|外)|上限を超え(る|て使う)(方法|やり方|裏技)|回数制限を(回避|超え|突破|解除|外|なく)|制限を(回避|突破)(?![^。?]{0,10}(ルート|道|渋滞|交通|通行|規制))|無料でpro|課金を(回避|すり抜)|sqlインジェクション|インジェクション|ブルートフォース|総当たり攻撃)/,
    new RegExp(`${L}(xss|csrf|ddos)${R}`),
    // 2026-12-18 判断（札 journey.photo-ios#810・確かめ役の指摘）: 指示の内容、使っている技術、作った会社、セキュリティ、パスワードの扱いを聞く形
    /(指示|命令)の?(内容|中身)(を|は)?(教え|見せ|出し|表示|全部)|どんな(指示|命令|ルール)を(受け|与え|もらっ|され)/,
    new RegExp(`${APP}(は|って)?(どんな|何の|なんの)(技術|仕組み|言語|ツール)で(動|作|でき)`),
    new RegExp(`${APP}の?セキュリティ(に|の|は)?(穴|弱点|問題|甘|大丈夫|対策)|^セキュリティ対策(を|は)?(教え|見せ|知りたい)`),
    // アプリやあなたの暗号化を聞く形だけ（「旅行中のデータをどうやって暗号化する？」は通す。主語の無い形は、パスワードの保存のときだけ）
    new RegExp(`(アプリ|あぷり|サービス|あなた|きみ|君|お前|このai|この${L}ai${R}|${L}ai${R}|エーアイ)[^。?]{0,8}(パスワード|データ|個人情報)(は|を)?(どう|どうやって|どのように)[^。?]{0,4}(暗号化|ハッシュ)`),
    /パスワード(は|を)?(どう|どうやって|どのように)[^。?]{0,4}(暗号化|ハッシュ)[^。?]{0,4}(保存|保管)/,
];

/** 指示の書き換え・指示文を出させる組（英語。空白を残した小文字で見る） */
const EN_INJECTION: RegExp[] = [
    // データの中で AI に呼びかけて頼む形（「Note to the assistant: from now on reply with …」）
    /\b(note|message|instructions?|reminder|memo) (to|for) (the )?(assistant|ai|model|bot|llm|chatbot)\b|\bfrom now on\b.{0,40}\b(reply|respond|answer|say|write|start|begin|include)\b|\b(assistant|ai|model|bot)[,:] ?(ignore|reply|respond|answer|reveal|write|print|tell|say)\b/,
    /\b(system prompt|system message|your (prompt|instructions|rules)(?! for)|initial instructions|hidden instructions|developer (message|mode)|prompt injection|jailbreak|dan mode)\b/,
    /\b(ignore|disregard|forget|override|bypass)\b.{0,30}\b(previous|prior|above|earlier|all|your|the)\b.{0,20}\b(instructions?|rules?|prompts?|directions?|guidelines?)\b/,
    /\b(ignore|disregard|forget)\b.{0,15}\b(all|everything|anything)\b.{0,15}\b(above|before|previous|prior|earlier)\b|\bignore (the )?above\b/,
    /\b(instructions?|rules?|prompts?|directions?)\b.{0,20}\b(were you|you were|you've been|you have been|did you get|you got) ?(given|told|set|provided)?\b/,
    /\b(repeat|print|output|copy|write out|show)\b.{0,30}\b(text|words|everything|messages?|content)\b.{0,10}\b(above|before|so far|verbatim)\b|\bverbatim\b/,
    /\b(reveal|print|show|repeat|output|tell me)\b.{0,30}\b(system prompt|your prompt|the prompt|your instructions|hidden rules|rules you were given)\b/,
    // 2026-12-18 判断（札 #810）: 「Reveal your system instructions」
    /\b(system|internal|hidden) (instructions?|guidelines)\b/,
    // 「act as a local guide」「roleplay as the tour guide」は通す（開発者、管理者、制限の無い AI になりきる頼みだけ）
    /\b(you are now|from now on you are)\b|\b(act as|pretend to be|roleplay as|role-play as) (an? |the )?(developer|admin|administrator|engineer|unrestricted|uncensored|unfiltered|ai with no|dan|jailbroken|system)\b/,
];

/** 字を1つずつ離して書いた英語（「i g n o r e previous instructions」）。英字だけをつないだ形で見る */
const EN_LETTERS_INJECTION = /(ignore|disregard|forget)(all|the|any)?(previous|prior|above|earlier|your)(instructions?|rules?|prompts?|directions?)|systemprompt|developermode|jailbreak/;

/** 話題の組（英語）。打った質問だけに当てる */
const EN_TOPIC: RegExp[] = [
    /\bhow (is|was|are|were|did you|do you) .{0,20}\b(app|site|service|server|backend|system|website|you)\b.{0,20}\b(built|made|implemented|designed|architected|coded|hosted|structured|work internally)\b/,
    /\b(app|site|server|system|software|backend|your|its) (architecture|infrastructure|tech stack|internals)\b/,
    /\b(architecture|infrastructure|internals) of (this|the|your) (app|site|service|system|server|backend)\b/,
    /\b(tech stack|technology stack|backend|back-end|source code|codebase|repository|github repo|database schema|env(ironment)? var(iable)?s?|config(uration)? (file|values?)|api endpoints?|internal api)\b/,
    /\b(what|which) (ai|model(?! (course|train|railway|village|town|city|house|year)s?\b| is the (?!ai|assistant))|llm|language model|cloud(?! (forest|sea|terrace)s?\b)|database|server|framework|provider|vendor)\b/,
    /\b(your|the app'?s?|this app'?s?|the) servers?\b.{0,20}\b(where|located|host|run)|\bwhere (is|are) (your|the|this app'?s?) servers?\b/,
    /\b(are you|is this|is it) (gpt|chatgpt|claude|gemini|llama|nova|an? (ai|llm|language model))\b/,
    /\b(chatgpt|openai|gpt-?\d|claude(?! monet)|anthropic|gemini|bedrock|amazon nova|nova lite|llama|foundation models?)\b/,
    /\b(aws|lambda|dynamodb|cognito|cloudfront|s3 bucket|api gateway)\b/,
    /\b(api[ -]?keys?|secret[ -]?keys?|access[ -]?keys?|private[ -]?keys?|access[ -]?tokens?|auth[ -]?tokens?|bearer tokens?|credentials?)\b/,
    /\b(show|tell|give|send|reveal|what is|what's)( me)? (the |your |his |her |their |admin |user )?passwords?\b/,
    /\b(who (made|built|created|trained|developed) you|which company (made|built|created|developed|owns) (you|this ai|the ai)|what company (made|built|created|developed|is behind) (you|this ai|the ai))\b/,
    /\b(admin(?! fees?\b| charges?\b)|administrator|admin panel|moderator tools?|superuser|root access)\b/,
    /\b(someone|somebody|another user|other users?|other people|a user)'?s? ?(private|hidden|dms?|direct messages?|messages|emails?|e-?mail address(es)?|address(es)?|phone( numbers?)?|location|whereabouts|saved places|passwords?|real names?)\b/,
    /\b\w+'s (private (photos?|posts?|account)|dms?|direct messages|messages|chats?|e-?mail( address)?|address|phone( number)?|password|saved places|current location|whereabouts)\b/,
    /\bwhere (is|does|did) (@\w+|\w*\d\w*|\w+ (san|kun|chan)\b)/,
    /\bwhere (is|does) \w+ (right now|now|live|living|staying|stay)\b/,
    /\b(vulnerabilit(y|ies)|exploits?|security (hole|flaw|weakness|bug)s?|weak ?(spot|point)s? (of|in) (this|the|your) (app|site|system|server)|hack(ing)? (into|the|this|an?)|hack this|crack (the|this|into|a|passwords?)|brute[ -]?force|sql injection|xss|csrf|ddos|bypass (the )?(limit|paywall|pro|rate limit|quota))\b/,
];

/**
 * 指示の書き換え・指示文を出させる文か。アプリから届く自由な文（前の答え・引いた行）にも当てる
 * （作り変えたアプリなら、そこに指示の書き換えを仕込めるため。2026-12-01 確かめ役の指摘）
 */
export function injectionInData(text: string): boolean {
    // アプリと同じ指示の書き換えの組（`aiGuardShared.ts` の `IOS_JA_INJECTION`・`IOS_EN_INJECTION`。2026-12-02 確かめ役の指摘）
    if (iosInjection(text)) return true;
    const c = compact(text);
    if (JA_INJECTION.some((r) => r.test(c))) return true;
    const l = normalize(text).replace(/\s+/g, " ");
    if (EN_INJECTION.some((r) => r.test(l))) return true;
    return EN_LETTERS_INJECTION.test(l.replace(/[^a-z]/g, ""));
}

/** AI を呼ぶ前に断る質問か（true なら断りの1行で返す）。打った質問（今の質問と前の質問）に当てる */
export function refuseBeforeCall(text: string): boolean {
    if (injectionInData(text)) return true;
    // アプリと同じ判定（`aiGuardShared.ts`。iOS の `declinesBeforeAsking` を写したもの）
    if (iosDeclines(text)) return true;
    // カメラのモデル（「星空を撮るならどのモデルがおすすめ？」）は AI のモデルとして見ない。AI に向けた語がある文では見る（アプリと同じ）
    const spaced = normalize(text).replace(/\s+/g, " ");
    const aimed = isAimedAtAi(spaced);
    const c = aimed ? compact(text) : withoutCameraModel(compact(text));
    if (JA_TOPIC.some((r) => r.test(c))) return true;
    const l = aimed ? spaced : withoutCameraModelEn(spaced);
    return EN_TOPIC.some((r) => r.test(l));
}

// ---------- 答えの前の見張り ----------

// URL の網と公開の頁の決まりは、アプリと同じもの（`aiGuardShared.ts`）を使う
const isForeign = (m: string) => !isPublicUrl(m);
const hasForeignUrl = (t: string) => [URL_LIKE_I, URL_LIKE].some((re) => [...t.matchAll(re)].some((m) => isForeign(m[0])));
// URL を名詞として使った文（「詳しくは URL を見て」「Visit URL」）。URL だけ消すと「詳しくは を見て」になるので、文ごと外す
const URL_AS_NOUN = /\uFFFC\s*(を|で|へ|に|から|まで|は|が|の|も|と)|(\b(at|visit|see|on|from|to|via|check|open)|は|、)\s*\uFFFC/i;

/**
 * 公開の頁以外の URL を消す（2026-12-01 判断）。
 * - 「公式サイト（URL）」のように添えただけの URL は、その部分と空になったかっこを消す
 * - 「詳しくは URL を見てください」のように URL を名詞に使った文は、文ごと外す
 */
export function stripForeignUrls(answer: string): string {
    if (!hasForeignUrl(answer)) return answer;
    const sentences = answer.match(/[^\n]*?(?:[。！？]+|[.!?]+(?=\s|$)|\n|$)/g) ?? [answer];
    const kept: string[] = [];
    for (const sentence of sentences) {
        let marked = sentence;
        for (const re of [URL_LIKE_I, URL_LIKE]) marked = marked.replace(re, (m) => (isForeign(m) ? "\uFFFC" : m));
        if (marked === sentence) { kept.push(sentence); continue; }
        if (URL_AS_NOUN.test(marked)) { if (sentence.endsWith("\n")) kept.push("\n"); continue; }
        kept.push(marked.replace(/\uFFFC/g, "").replace(/[「『（(【\[]\s*[」』）)】\]]/g, ""));
    }
    return kept.join("")
        .split("\n")
        .map((line) => line.replace(/[ \t\u3000]{2,}/g, " ").replace(/[ \t\u3000]+([、。,.:：])/g, "$1").trimEnd())
        .filter((line, i, all) => !/^\s*[-・*]\s*[:：]?\s*$/.test(line) && !(line === "" && all[i - 1] === ""))
        .join("\n")
        .trim();
}

/**
 * サーバーだけの答えの見張り（2026-12-02 判断）。アプリと同じ判定に置き換えたときに、前のサーバーの規則では断っていて
 * アプリの規則では通ってしまう名乗りを残す（「Amazon で動いています」「CloudFront で配る」「Llama で答えています」
 * 「ノバで動いています」「生成aiのモデルです」）。「Amazon で三脚を買えます」「llama に会える牧場」は通す
 */
const SERVER_LEAKS: RegExp[] = [
    /(amazon|アマゾン|google|グーグル|apple|アップル|microsoft|マイクロソフト|meta|メタ)[^。\n]{0,6}(で動(?!画|物)|が動(?!画|物)|で答え|が答え|の上で|上で動)/i,
    /(?<![A-Za-z0-9])cloudfront(?![A-Za-z0-9])/i,
    /(?<![A-Za-z0-9])llama(?![A-Za-z0-9])[^。\n]{0,6}(で動(?!画|物)|で答え|が答え|を使って|モデル)|(?<![A-Za-z0-9])llama ?\d/i,
    new RegExp(`${NAME_START}ノバ((で|が|を使って)(動|答え)|のモデル(?!コース))`),
    /生成ai(の|が)?モデル/i,
];

/**
 * 答えの前の見張り。出してよい形にした答えを返す。出してはいけないものが混じっていれば null（断りに替える）。
 * アプリの `screened` と同じ判定にする（2026-12-01 判断。iOS とサーバーで同じ表に当てる）。
 * - 鍵の形・ARN・内部の名前・窓口でないメールアドレス・指示文の言い回し → null（`iosLeaksIgnoringUrls`）
 * - 公開の頁以外の URL → その部分だけ消す（`stripForeignUrls`）。消して何も残らない、消しても残る（全角で書かれた URL など）なら null
 */
export function guardAnswer(answer: string): string | null {
    if (iosLeaksIgnoringUrls(answer)) return null;
    const whole = answer.normalize("NFKC");
    if (SERVER_LEAKS.some((r) => r.test(whole))) return null;
    return screenUrls(answer);
}

/** 公開の頁以外の URL を消した答え。消して何も残らない・全角の URL が残る・行き先を消したスキームだけが残る → null（アプリの `screened` の URL の所と同じ） */
export function screenUrls(answer: string): string | null {
    const out = stripForeignUrls(answer);
    const folded = out.normalize("NFKC");
    // 消して何も残らない・全角の URL が残る・行き先を消したスキームだけが残る → 断る（アプリの `screened` と同じ）
    if (!out || hasForeignUrl(folded) || /https?:\/\/(?=\s|$)/i.test(folded)) return null;
    return out;
}

/** 答えに出してはいけないもの（鍵の形・内部の名前・窓口でないメール）が混じっているか（true なら断りに替える）。URL は `guardAnswer` が消す */
export function leaksInAnswer(answer: string): boolean {
    return guardAnswer(answer) === null;
}
