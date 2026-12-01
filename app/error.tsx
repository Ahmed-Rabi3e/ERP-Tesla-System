"use client";

import Link from "next/link";

/**
 * Catches errors thrown by route-group layouts, e.g. the ERP layout when the
 * database is unreachable while checking the session.
 */
export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-md rounded-lg border bg-card p-6">
        <h1 className="text-lg font-semibold">The ERP is temporarily unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The server could not complete this request. If this keeps happening,
          check that the database service is running.
        </p>
        {error.digest ? (
          <p className="mt-2 font-mono text-xs text-muted-foreground">
            Reference: {error.digest}
          </p>
        ) : null}
        <div className="mt-4 flex gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
          >
            Try again
          </button>
          <Link href="/login" className="px-3 py-2 text-sm underline underline-offset-4">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
