import { z } from "zod";

/** Onboarding's survey answers, as the client sends them with "prompt seen" (short ids, never shown back). */
export const onboardingAnswersInput = z.object({
  source: z.string().max(40).nullable(),
  previous: z.string().max(40).nullable(),
  goals: z.array(z.string().max(40)).max(12),
}).strict();
export type OnboardingAnswers = z.infer<typeof onboardingAnswersInput>;
