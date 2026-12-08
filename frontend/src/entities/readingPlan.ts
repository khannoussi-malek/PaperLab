import type { components } from './schema'

export type PlanItem = components['schemas']['PlanItemOut']
export type PlanRef = components['schemas']['PlanRef']
export type Plan = components['schemas']['PlanOut']
export type PlanPatch = components['schemas']['PlanPatch']
export type PlanMark = NonNullable<PlanItem['mark']>
export type QuestionIn = components['schemas']['QuestionIn']
