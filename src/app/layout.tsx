import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { headers } from 'next/headers'
import './globals.css'

export const metadata: Metadata = {
  title: 'タスク分解 ToDo',
  description: '抽象的なタスクを実行可能な具体的行動ステップに分解するToDoアプリ',
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Force dynamic rendering so Next.js automatically applies the per-request CSP nonce.
  await headers()

  return (
    <html lang="ja">
      <body className="min-h-svh antialiased">{children}</body>
    </html>
  )
}
