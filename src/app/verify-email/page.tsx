import { Suspense } from "react";
import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { VerifyEmailCard } from "@/components/auth/auth-forms";
import { LoadingSpinner } from "@/components/ui/loading-spinner";

export const dynamic = "force-dynamic";

export default function VerifyEmailPage() {
  return (
    <AuthShell
      title="Verify your email address"
      description="Confirm your email to activate your TravelMate AI workspace."
      footer={
        <Link href="/login" className="font-semibold text-primary hover:underline">
          Back to Sign In
        </Link>
      }
    >
      <Suspense fallback={<LoadingSpinner label="Checking verification token..." />}>
        <VerifyEmailCard />
      </Suspense>
    </AuthShell>
  );
}
