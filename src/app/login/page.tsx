import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/auth-forms";
import { LoadingSpinner } from "@/components/ui/loading-spinner";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect("/dashboard");
  }

  return (
    <AuthShell
      title="Sign in to TravelMate AI"
      description="Access your saved itineraries, budgets, and interactive trip maps."
      footer={
        <span>
          New to TravelMate AI?{" "}
          <Link href="/register" className="font-semibold text-primary hover:underline">
            Create an account
          </Link>
        </span>
      }
    >
      <Suspense fallback={<LoadingSpinner label="Loading sign-in form..." />}>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
