"use client";

import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/components/link";
import { useRef, useState } from "react";
import { Mail, Lock, User, AlertCircle, Building2, ArrowLeft, Eye, EyeOff, Loader2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AiBackground } from "@/components/ai-background";
import { RobotMark } from "@/components/robot-mark";

const INDUSTRIES = [
  { value: "softwareit", label: "Software & IT (ERP, CRM, SaaS, AI)" },
  { value: "realestate", label: "Real Estate (buy/sell/rent property)" },
  { value: "retailwholesale", label: "Retail & Wholesale (products)" },
  { value: "education", label: "Education (school/college/coaching)" },
  { value: "healthcare", label: "Healthcare (clinic/diagnostics)" },
  { value: "travelhospitality", label: "Travel & Hospitality" },
  { value: "financeinsurance", label: "Finance & Insurance" },
  { value: "professionalservices", label: "Professional Services (marketing, consulting, legal)" },
  { value: "manufacturingb2b", label: "Manufacturing & B2B" },
  { value: "custom", label: "Other / Custom" },
];

const signUpSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  companyName: z.string().min(2, "Company name is required"),
  industry: z.string().min(1, "Please select your company type"),
});

type SignUpForm = z.infer<typeof signUpSchema>;

export default function SignUpPage() {
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const submittingRef = useRef(false);

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<SignUpForm>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { industry: "" },
  });

  const onSubmit = async (data: SignUpForm) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setError(null);
    setIsLoading(true);
    try {
      const payload = data;
      // industry is already a schema-normalised key from the Select
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        setError(
          errorData?.error?.message ||
            errorData?.message ||
            "Something went wrong. Please try again."
        );
        submittingRef.current = false;
        setIsLoading(false);
        return;
      }

      const result = await response.json().catch(() => ({}));
      if (result.needsVerification) {
        const params = new URLSearchParams({ email: result.email });
        if (result.devCode) params.set("code", result.devCode);
        window.location.href = `/auth/verify-email?${params.toString()}`;
        return;
      }

      window.location.href = "/auth/signin?message=account-created";
    } catch {
      setError("Something went wrong. Please try again.");
      submittingRef.current = false;
      setIsLoading(false);
    }
  };

  const fieldClass = (hasError?: boolean) =>
    `border-border bg-secondary/50 text-foreground placeholder:text-muted-foreground focus-visible:ring-ring ${
      hasError ? "border-red-500/50" : ""
    }`;

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10">
      <AiBackground />
      <div className="relative z-10 w-full max-w-md motion-safe:animate-fade-up">
        <Link
          href="/"
          className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to home
        </Link>

        <div className="access-panel">
          <div className="mb-6 text-center">
            <RobotMark className="mx-auto h-14 w-auto" />
            <h2 className="mt-6 text-2xl font-semibold tracking-tight text-foreground">Create account</h2>
            <p className="mt-2 text-sm text-muted-foreground">Set up your company workspace</p>
            <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full motion-safe:animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              AI agent live
            </div>
          </div>

          <form className="space-y-5" onSubmit={handleSubmit(onSubmit)}>
            {error && (
              <div className="flex items-start gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="name" className="text-foreground">Full name</Label>
              <Input
                id="name"
                type="text"
                placeholder="John Doe"
                {...register("name")}
                className={fieldClass(!!errors.name)}
              />
              {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="email" className="text-foreground">Email address</Label>
              <Input
                id="email"
                type="email"
                placeholder="name@company.com"
                {...register("email")}
                className={fieldClass(!!errors.email)}
              />
              {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="companyName" className="text-foreground">Company name</Label>
              <Input
                id="companyName"
                type="text"
                placeholder="Acme Corp"
                {...register("companyName")}
                className={fieldClass(!!errors.companyName)}
              />
              {errors.companyName && (
                <p className="text-xs text-destructive">{errors.companyName.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="industry" className="text-foreground">Company type / industry</Label>
              <Controller
                name="industry"
                control={control}
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger
                      id="industry"
                      className={`border-border bg-secondary/50 text-foreground focus-visible:ring-ring ${
                        errors.industry ? "border-red-500/50" : ""
                      }`}
                    >
                      <SelectValue placeholder="Select your company type" />
                    </SelectTrigger>
                    <SelectContent className="border-border bg-popover text-foreground">
                      {INDUSTRIES.map((ind) => (
                        <SelectItem
                          key={ind.value}
                          value={ind.value}
                          className="text-foreground focus:bg-accent focus:text-accent-foreground"
                        >
                          {ind.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.industry && (
                <p className="text-xs text-destructive">{errors.industry.message}</p>
              )}
              <p className="text-xs text-muted-foreground">
                The AI uses this to know what kind of potential customers to search for.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="password" className="text-foreground">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="At least 8 characters"
                  {...register("password")}
                  className={fieldClass(!!errors.password) + " pr-10"}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password && (
                <p className="text-xs text-destructive">{errors.password.message}</p>
              )}
            </div>

            <Button
              className="w-full font-semibold"
              type="submit"
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Creating account…
                </>
              ) : (
                "Create account"
              )}
            </Button>

            <p className="text-center text-sm text-muted-foreground">
              Already have an account?{" "}
              <Link href="/auth/signin" className="font-medium text-primary hover:underline">
                Sign in
              </Link>
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}
