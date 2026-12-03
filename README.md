# タスク分解 ToDo

「就活する」「勉強する」のような抽象的なタスクを、状況確認の質問と回答を通じて**今すぐ実行できる具体的な行動ステップ（3〜5個）**へ分解する Next.js 製 ToDo アプリです。  
各ステップの所要時間は作業内容に応じた現実的な分数（分）で見積もられます。

---

## 主な機能

- **AIによる状況確認とタスク分解**: 曖昧なタスクには4択＋「その他」で状況を確認し、要約と具体的な子タスクへ分解（通信中のキャンセル・処理ステップ表示に対応）。
- **子タスクの再分解**: 大きすぎる子タスクを「さらに分解」で2〜5ステップへ細分化。
- **AIを使わない手動追加**: 「そのまま追加」ボタンにより、AI上限到達時やオフライン時でもタスクを追加可能。
- **ゲスト利用＆クラウド同期**: 未ログイン時は `localStorage` に保存し、ログイン時に自動で Supabase へ同期。ヘッダーやエラー画面から全面モーダルでログイン・新規登録可能。
- **タスク管理**: 進捗バー・完了トグル・検索・誤削除防止の確認ダイアログ・制作者へのお問い合わせフォーム（Resend連携）。

---

## システム構成

```mermaid
flowchart LR
  User["ユーザー（ブラウザ）"] --> NextApp["Next.js 16 App Router\n(src/proxy.ts: Nonce CSP / セッション更新)"]
  NextApp -->|認証 / タスク保存| SupaAuth["Supabase Auth & DB\n(RLS: 登録ユーザー本人のみ)"]
  NextApp -->|AI API /api/*| Guard["認証検証 + 入力検証\n+ 共有レート制限"]
  Guard -->|RPC consume_rate_limit| SupaRL["Supabase ai_rate_limits\n(service_role専用)"]
  Guard -->|Groq APIのみ / リトライなし| Groq["Groq API\n(openai/gpt-oss-120b)"]
  NextApp -->|/api/contact| ContactGuard["入力検証 + ハニーポット\n+ 共有レート制限"]
  ContactGuard --> Resend["Resend Email API"]
```

### タスク追加フロー

```mermaid
flowchart TD
  Start["やりたいことを入力"] --> Choice{"追加方法"}
  Choice -->|そのまま追加| Save["タスクを保存\n(ゲスト: localStorage / ログイン: Supabase)"]
  Choice -->|AIで分解| Auth["Supabaseセッション確認\n(未ログイン時は匿名セッション取得)"]
  Auth --> Analyze["/api/analyze-task\n曖昧さを判定"]
  Analyze -->|状況確認が必要| Modal["状況確認モーダル\n(4択+その他 / 最大3問 / キャンセル可)"]
  Modal --> Analyze
  Modal -->|回答完了| Summarize["/api/summarize-task\n親タスクを1文に要約"]
  Summarize --> Decompose["/api/decompose-task\n3〜5ステップに分解・レビュー"]
  Analyze -->|十分に具体的| Decompose
  Decompose --> Save
```

---

## 技術スタック

| 分類 | 技術 |
|---|---|
| フロントエンド / フレームワーク | Next.js 16 (App Router / `src/proxy.ts`), React 19, TypeScript, Tailwind CSS 4 |
| AIプロバイダー | Groq API（OpenAI互換SDK / 既定モデル: `openai/gpt-oss-120b`） |
| 認証・データベース | Supabase Auth (`@supabase/ssr` PKCE / Anonymous Sign-Ins), PostgreSQL + RLS |
| お問い合わせメール | Resend API |
| テスト | Node.js 標準テストランナー (`node:test`) |

---

## セットアップ

### 1. 依存関係のインストールと環境変数

```bash
npm install
```

環境変数ファイルを作成します（Windows PowerShell の例）：

```powershell
Copy-Item .env.example .env.local
```

`.env.local` に以下を設定してください（`.env.example` の値はダミーです）。

| 変数名 | 公開区分 | 用途 |
|---|---|---|
| `GROQ_API_KEY` | サーバー専用 | Groq API キー |
| `GROQ_MODEL` | サーバー専用（任意） | 使用モデル（既定: `openai/gpt-oss-120b`） |
| `NEXT_PUBLIC_SUPABASE_URL` | クライアント公開可 | Supabase プロジェクト URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | クライアント公開可 | Supabase Anon Key |
| `SUPABASE_SECRET_KEY` | サーバー専用 | レート制限 RPC 実行用（**`NEXT_PUBLIC_` を付けないこと**） |
| `NEXT_PUBLIC_SITE_URL` | クライアント公開可 | サイトURL（例: `http://localhost:3000`） |
| `RESEND_API_KEY` | サーバー専用 | 問い合わせメール送信用 Resend API キー |
| `CONTACT_EMAIL` | サーバー専用 | 問い合わせ受信先メールアドレス |
| `CONTACT_FROM_EMAIL` | サーバー専用 | Resend で認証済みの送信元メールアドレス |
| `TRUST_PROXY_IP_HEADERS` | サーバー専用（任意） | Vercel 以外の信頼できるリバースプロキシ配下のみ `true` |

### 2. Supabase データベース・マイグレーション適用

- **新規環境**: `supabase/schema.sql` を適用してください。
- **既存環境**: 以下のマイグレーションを順に適用してください。
  1. `supabase/migrations/20260926000000_ai_rate_limits.sql`
  2. `supabase/migrations/20261202000000_security_rate_limits.sql`

これにより、ユーザー単位・IP単位・全体単位の共有レート制限 RPC（`consume_rate_limit`）と、`todos` テーブルの RLS（登録済みユーザー本人のみ読み書き可能・匿名アカウントの書込禁止）およびインデックスが有効になります。

### 3. ローカル起動・検証コマンド

```bash
npm run dev            # 開発サーバー起動 (http://localhost:3000)
npm run test:security  # セキュリティ・バリデーション単体テスト
npx tsc --noEmit       # TypeScript 型チェック
npm run lint           # ESLint チェック
npm run build          # 本番ビルド
```

---

## セキュリティ・レート制限設計

### API レート制限（Supabase 共有ストア）

複数インスタンス間でも制限を共有します。`/api/decompose-task` は内部で最大3回 LLM を呼ぶため `3単位`、その他 AI API は `1単位` として計上します。

| 対象 | 10分上限 | 24時間上限 |
|---|---:|---:|
| 登録済みログインユーザー（AI） | 20 単位 | 80 単位 |
| 匿名ゲストユーザー（AI） | 14 単位 | 50 単位 |
| 補助 IP 制限（AI） | 30 単位 | — |
| アプリ全体（AI） | — | **500 単位** |
| お問い合わせ（`/api/contact`） | 5 回 / IP | 50 回 / 全体 |

- **認証・レート制限の高速化**: API認証および `src/proxy.ts` では `supabase.auth.getClaims()` による JWT 検証を使用し、レート制限ではユーザー短期・ユーザー日次・補助 IP の3バケットを `Promise.all` で並列検証したうえで、通過時のみ全体日次上限（`500単位`）をチェックすることで、セキュリティを維持しつつ Supabase への通信往復を削減しています。
- ローカル開発環境では `SUPABASE_SECRET_KEY` または RPC が未設定の場合、プロセス内バケットで代替動作します。本番環境では共有ストアが利用できない場合に安全側（`503`）で停止します。
- Vercel 環境では改ざん不可な `x-vercel-forwarded-for` のみを参照します。
- Groq API のみを使用し、有料 API への自動フォールバックや自動リトライ（`maxRetries: 0`）は行いません。各 API にタイムアウト（20秒）・`max_tokens`・入力バイト数および文字数上限を設定しています。
- `src/proxy.ts` と `next.config.ts` により、毎リクエスト一意の `nonce` 付き CSP、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy`、`Permissions-Policy`、本番 HTTPS での `Strict-Transport-Security` を付与しています。

---

## Supabase Auth の設定（本番環境）

### URL Configuration

Supabase Dashboard の **Authentication > URL Configuration** で以下を設定してください（[公式ガイド](https://supabase.com/docs/guides/auth/redirect-urls)）。

- **Site URL**: 本番ドメインのオリジン（例: `https://your-app.vercel.app`）
- **Redirect URLs**: `http://localhost:3000/auth/callback` と本番ドメインの `/auth/callback`

### ゲスト利用時の AI 機能（Anonymous Sign-Ins）

AI API はすべて Supabase 認証済みセッションを必須としています。未ログインのゲストにも制限付きで AI 機能を使わせる場合は、**Authentication > Sign In / Providers > Anonymous Sign-Ins** を有効にしてください（悪用防止のため **Authentication > Rate Limits** の調整や CAPTCHA の併用を推奨）。無効のままの場合は、ゲストは「そのまま追加」またはログイン後の AI 分解を利用できます。

### メール認証と SMTP・テンプレート

一般利用者へ確認メール／マジックリンクを配信するには、**Project Settings > Authentication > SMTP Settings** で独自 SMTP（Resend SMTP 等）を設定してください（`RESEND_API_KEY` の設定だけでは Supabase Auth の配信設定にはなりません）。

**Authentication > Email Templates** では PKCE コールバック連携のため `{{ .ConfirmationURL }}` を使用します。

- **Confirm signup**（Subject: `ToDoアプリへのご登録ありがとうございます`）
  ```html
  <h2>ToDoアプリへのご登録ありがとうございます</h2>
  <p>ご登録ありがとうございます。このメールアドレスを確認するため、以下のリンクから登録を完了してください。</p>
  <p><a href="{{ .ConfirmationURL }}">登録を完了する</a></p>
  ```
- **Magic Link**（Subject: `ToDoアプリへのログインリンク`）
  ```html
  <h2>ToDoアプリへのログインリンク</h2>
  <p>ログインのリクエストを受け付けました。以下のリンクからログインしてください。心当たりがない場合は、このメールを無視してください。</p>
  <p><a href="{{ .ConfirmationURL }}">ログインする</a></p>
  ```
