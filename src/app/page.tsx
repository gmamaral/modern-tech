import { connection } from "next/server";
import { CleanupApp } from "@/components/cleanup-app";
import { availableProviders } from "@/lib/ai/providers";

const SECURITY_URL = "https://github.com/gmamaral/modern-tech/blob/main/SECURITY.md";

export default async function Home() {
  // Rendered per request: the CSP nonce is new each time (T14), and the key check reads the server env.
  await connection();
  // Provider names only; the keys never leave the server (T11).
  const providers = availableProviders();

  return (
    <div className="flex min-h-full flex-col bg-zinc-50 dark:bg-black">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="mx-auto max-w-6xl px-4 py-5">
          <h1 className="text-xl font-semibold tracking-tight">CSV Cleanup Assistant</h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Code fixes what it can prove. The AI handles what&apos;s fuzzy. You approve every change.
          </p>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        <CleanupApp providers={providers} />
      </main>
      <footer className="border-t border-zinc-200 py-4 text-center text-xs text-zinc-500 dark:border-zinc-800">
        One-day prototype · Your file stays in your browser ·{" "}
        <a className="underline hover:text-zinc-800 dark:hover:text-zinc-200" href={SECURITY_URL} rel="noopener noreferrer">
          Security
        </a>
      </footer>
    </div>
  );
}
