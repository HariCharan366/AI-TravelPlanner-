import { Suspense } from "react";
import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { ResetPasswordForm } from "@/components/auth/auth-forms";
import { LoadingSpinner } from "@/components/ui/loading-spinner";

export const dynamic = "force-dynamic";

export default function ResetPasswordPage() {
  return (
    <AuthShell
      title="Choose a new password"
      description="Create a strong new password for your TravelMate AI account."
      footer={
        <Link href="/login" className="font-semibold text-primary hover:underline">
          Back to Sign In
        </Link>
      }
    >
      <Suspense fallback={<LoadingSpinner label="Loading reset form..." />}>
        <ResetPasswordForm />
      </Suspense>
    </AuthShell>
  );
}
