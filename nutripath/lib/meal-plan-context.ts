// lib/meal-plan-context.ts
// Everything a meal-plan request needs from the user's profile: the AI-facing
// profile (no PII, no medications), the safety inputs, diet restrictions and
// the daily calorie range. Shared by the plan and swap routes.

import { prisma } from '@/lib/prisma'
import { checkSensitiveConditions } from '@/lib/safety'
import { buildDietRestrictions, type DietRestriction } from '@/lib/diet-rules'
import { resolveCalorieTarget } from '@/lib/meal-calories'
import type { PlanProfile, PlanGoal } from '@/lib/ai'
import type { ProfileInput, SafetyResult } from '@/types/safety'
import type { CalorieTarget } from '@/types/meal-plan'

export interface PlanContext {
  planProfile: PlanProfile
  planGoals: PlanGoal[]
  profileInput: ProfileInput
  sensitiveCheck: SafetyResult
  restrictions: DietRestriction[]
  calorieTarget: CalorieTarget
  hasMedications: boolean
}

/** Null when the user has no profile yet. */
export async function loadPlanContext(email: string, pantry: string[] = []): Promise<PlanContext | null> {
  // 3. Load profile + goals
  const userRecord = await prisma.user.findUnique({
    where: { email: email },
    include: { profile: true, goals: true },
  })

  if (!userRecord?.profile) return null

  const dbProfile = userRecord.profile
  const dbGoals = userRecord.goals

  // 4. Build PlanProfile — no PII, no medications
  const planProfile: PlanProfile = {
    cuisines:       dbProfile.cuisines,
    religiousRules: dbProfile.religiousRules,
    preferences:    dbProfile.preferences,
    allergens:      dbProfile.allergens,
    careTeamFlags:  dbProfile.careTeamFlags,
    budget:         dbProfile.budget,
    schedule:       dbProfile.schedule,
    isPregnant:     dbProfile.isPregnant,
    hasKidneyDisease: dbProfile.hasKidneyDisease,
    takesInsulin:   dbProfile.takesInsulin,
    hasEdHistory:   dbProfile.hasEdHistory,
  }

  const planGoals: PlanGoal[] = dbGoals.map((g) => ({
    nutrient:  g.nutrient,
    targetMin: g.targetMin,
    targetMax: g.targetMax,
    unit:      g.unit,
    label:     g.label,
  }))

  // 5. Build ProfileInput for runSafetyRules (includes medications)
  const profileInput: ProfileInput = {
    allergens:       dbProfile.allergens,
    medications:     dbProfile.medications,
    isPregnant:      dbProfile.isPregnant,
    hasKidneyDisease: dbProfile.hasKidneyDisease,
    takesInsulin:    dbProfile.takesInsulin,
    hasEdHistory:    dbProfile.hasEdHistory,
  }

  // Sensitive condition check → general-only mode (surfaced as a warning on the plan)
  const sensitiveCheck = checkSensitiveConditions(profileInput)

  // Dietary rules + "no X" preferences from onboarding, enforced in code
  const restrictions = buildDietRestrictions(dbProfile.religiousRules, dbProfile.preferences)

  // Daily calorie range from onboarding (general reference in general-only mode)
  const calorieTarget = resolveCalorieTarget({
    caloricGoalKcal: dbProfile.caloricGoalKcal,
    calorieGoal: dbGoals.find((g) => ['calories', 'energy', 'kcal'].includes(g.nutrient.toLowerCase())) ?? null,
    generalOnly: sensitiveCheck.level !== 'ok',
  })
  planProfile.calorieRange = { min: calorieTarget.rangeMin, max: calorieTarget.rangeMax }
  planProfile.pantry = pantry

  return {
    planProfile,
    planGoals,
    profileInput,
    sensitiveCheck,
    restrictions,
    calorieTarget,
    hasMedications: dbProfile.medications.length > 0,
  }
}
