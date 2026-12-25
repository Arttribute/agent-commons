export type GuardLimits = {
  user: Record<string, number>;
  agent: Record<string, number>;
};
export type LiveAnswer = {
  name: string;
  /** A probability for a yes or no question, or the chosen value. */
  value: number | string | null;
};

/**
 * Matches checks to the words they judged. Speech is locked while a check is
 * late, and stopped when one fails or never arrives.
 */
export class LiveGate {
  private waiting: { id: string; at: number }[] = [];
  private tripped = new Set<string>();
  locked = false;
  constructor(
    private readonly limits: GuardLimits | null,
    /** How long words can wait before their sound would be heard. */
    private readonly grace: number,
    private readonly patience = 2500,
  ) {}

  /** Words the agent is about to say. */
  words(id: string, now: number) {
    if (this.limits && Object.keys(this.limits.agent).length)
      this.waiting.push({ id, at: now });
  }

  /**
   * Returns the questions over their limit. `fresh` ones have not been acted
   * on yet, because the same words are judged again with every new fragment.
   */
  decide(who: "user" | "agent", source: string, answers: LiveAnswer[], refused: string[]) {
    if (who === "agent") {
      const index = this.waiting.findIndex((w) => w.id === source);
      // Checks can cover several fragments. A later one clears earlier words.
      if (index >= 0) this.waiting.splice(0, index + 1);
    }
    const failing: string[] = [];
    const fresh: string[] = [];
    for (const [name, limit] of Object.entries(this.limits?.[who] ?? {})) {
      const answer = answers.find((a) => a.name === name);
      const probability = typeof answer?.value === "number" ? answer.value : undefined;
      if (probability === undefined && !refused.includes(name)) continue;
      const key = who + ":" + name;
      if (probability !== undefined && probability < limit) {
        if (probability < limit / 2) this.tripped.delete(key);
      } else {
        failing.push(name);
        if (this.tripped.has(key)) continue;
        this.tripped.add(key);
        fresh.push(name);
      }
    }
    if (failing.length) this.waiting = [];
    return { failing, fresh };
  }

  /** Call often. `late` means the words must not be heard. */
  tick(now: number) {
    const oldest = this.waiting[0];
    const waited = oldest ? now - oldest.at : 0;
    this.locked = waited > this.grace;
    if (waited <= this.patience) return { locked: this.locked, late: false };
    this.waiting = [];
    this.locked = false;
    return { locked: false, late: true };
  }
  clear() {
    this.waiting = [];
    this.locked = false;
  }
}
