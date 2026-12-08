import type { components } from './schema'

export type FiveCsDraft = components['schemas']['DraftOut']
export type DraftLine = components['schemas']['DraftLineOut']
export type DraftC = DraftLine['c']
