"use client";

import { CommonsConnection } from "./commons-connection";
import { SessionProvider } from "next-auth/react";
import { ToastProvider } from "@/components/toast-provider";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <CommonsConnection/>
      <ToastProvider>{children}</ToastProvider>
    </SessionProvider>
  );
}
