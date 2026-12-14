# マイ単語帳クイズ セットアップ

1. https://supabase.com で無料プロジェクトを作成
2. SQL Editor で `supabase/schema.sql` を実行
3. `web/config.js` に Project URL と anon key を貼る
4. Edge Function をデプロイ(要 Supabase CLI):
   `supabase login && supabase link --project-ref <ref> && supabase functions deploy weblio`
5. GitHub に新規リポジトリを作り、このフォルダを push(ブランチ名 main)
6. リポジトリの Settings > Pages > Source を「GitHub Actions」にする
7. Supabase の Authentication > URL Configuration に公開URL(https://<user>.github.io/<repo>/)を登録

## 注意
- Weblioの利用規約を確認し、個人利用の範囲・低頻度(1語ずつ・間隔あり)で使ってください。
- Weblioの画面構造を解析しているため、取得できない場合は `supabase/functions/weblio/index.ts` のセレクタを調整します。
