"use client";


import Link from "next/link";
import { useNativeAuth } from "@/components/auth/use-native-auth";
import { GoogleLogo } from "@/components/auth/google-logo";

type SignUpClientProps = {
  identityUrl: string;
  appUrl: string;
  callbackUrl: string;
  initialOauthQuery: string;
  directGoogle: boolean;
};

export function SignUpClient({
  identityUrl,
  appUrl,
  callbackUrl,
  initialOauthQuery,
  directGoogle,
}: SignUpClientProps) {
  const { returnTo, preparing, prepareError, submitEmail, continueWithGoogle } = useNativeAuth({
    callbackUrl, initialOauthQuery, directGoogle, identityUrl, appUrl,
  });
  const oauthQuery = initialOauthQuery;

  return (
    <>
      <h1 className="mb-1 text-center text-2xl font-semibold text-slate-900">Create your account</h1>
      <p className="mb-8 text-center text-sm text-slate-500">
        Start your first skill streak and lab workspace.
      </p>
      {prepareError ? (
        <p className="mb-4 text-center text-sm text-red-600">{prepareError}</p>
      ) : null}
      <button
        type="button"
        onClick={() => void continueWithGoogle()}
        disabled={!!preparing}
        className="mb-4 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
      >
        <GoogleLogo /> {preparing === "google" ? "Opening Google…" : "Continue with Google"}
      </button>
      <div className="mb-4 flex items-center gap-3">
        <span className="h-px flex-1 bg-slate-200" />
        <span className="text-xs font-medium text-slate-400">or</span>
        <span className="h-px flex-1 bg-slate-200" />
      </div>
      <form onSubmit={submitEmail} method="post" action={`${identityUrl}/native/sign-up/email`} className="space-y-4">
        <input type="hidden" name="app" value="commonlabs" />
        <input type="hidden" name="oauth_query" defaultValue={oauthQuery} />
        <input type="hidden" name="return_to" value={returnTo} />
        <Input label="Name" name="name" autoComplete="name" />
        <Input label="Email" name="email" type="email" autoComplete="email" />
        <Input label="Password" name="password" type="password" minLength={8} autoComplete="new-password" />
        <button
          disabled={!!preparing}
          className="w-full rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-wait disabled:bg-slate-300"
        >
          {preparing === "email" ? "Preparing..." : "Create account"}
        </button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account?{" "}
        <Link
          className="font-semibold text-slate-900"
          href={`/auth/signin${oauthQuery ? `?oauth_query=${encodeURIComponent(oauthQuery)}&` : "?"}callbackUrl=${encodeURIComponent(callbackUrl)}`}
        >
          Sign in
        </Link>
      </p>
    </>
  );
}

function Input(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const { label, ...input } = props;
  return (
    <label className="block text-xs font-medium text-slate-700">
      {label}
      <input {...input} required className="mt-1.5 w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-slate-300" />
    </label>
  );
}
