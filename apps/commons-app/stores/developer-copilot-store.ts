"use client";

import { create } from "zustand";
import type { developerCopilot } from "@/components/console/copilot";

// The floating panel is a sibling of the console. Publish only the current
// presentation and selection, without fetching or persisting another copy of the account.
export const useDeveloperCopilot = create<{
  page: ReturnType<typeof developerCopilot> | null;
}>(() => ({ page: null }));
