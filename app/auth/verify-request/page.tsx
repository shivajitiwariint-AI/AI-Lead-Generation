import { Link } from "@/components/link";
import { AiBackground } from "@/components/ai-background";

export default function VerifyRequestPage() {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background px-4">
      <AiBackground />
      <div className="access-panel relative w-full max-w-md text-center">
        <div className="brand-fill mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl">
          <svg className="h-8 w-8 text-primary-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
        </div>
        <h2 className="text-2xl font-semibold">Check your email</h2>
        <p className="mt-2 text-muted-foreground">
          We've sent a verification link to your inbox. Click it to verify your
          email address.
        </p>
        <div className="mt-8">
          <Link href="/auth/signin" className="text-primary font-medium hover:underline">
            Back to sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
