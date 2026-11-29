import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordForm } from "@/components/auth/auth-forms";

export default function ForgotPasswordPage() {
  return (
    <AuthShell
      title="Reset your password"
      description="Enter your account email and we will send a single-use reset link."
      footer={
        <Link href="/login" className="font-semibold text-primary hover:underline">
          Return to Sign In
        </Link>
      }
    >
      <ForgotPasswordForm />
    </AuthShell>
  );
}
