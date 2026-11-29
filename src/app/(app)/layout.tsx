import { requirePageUser } from "@/lib/auth/guards";
import { AppNavbar } from "@/components/layout/app-navbar";
import { Footer } from "@/components/layout/footer";

export const dynamic = "force-dynamic";

export default async function AuthenticatedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requirePageUser("/dashboard");

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <AppNavbar user={user} />
      <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 px-6 py-8 lg:px-8">
        {children}
      </main>
      <Footer />
    </div>
  );
}
