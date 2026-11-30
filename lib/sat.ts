// ── SAT section: domains, skills and the rules every SAT screen shares ──────
//
// Plan: docs/plans/sat-track.md. Database: migration 088 (sat_* tables).
// The skill list here MUST match sat_skills in 088. The content validator
// (supabase/sat/validate.mts) and the 088 PGlite harness both check it.
//
// This file is also imported by the Node scripts in supabase/sat/, so it must
// stay free of runtime imports (types only).

export type SatSection = 'rw' | 'math'
export type SatDomain = 'info_ideas' | 'craft_structure' | 'expression' | 'conventions'
export type SatSessionKind = 'domain' | 'mixed' | 'review' | 'weak' | 'skill'

export interface SatDomainInfo {
  section: SatSection
  label:   string
  emoji:   string
  blurb:   string
  /** Approximate share of the real R&W section (for the Mixed session). */
  share:   number
}

export const SAT_DOMAINS: Record<SatDomain, SatDomainInfo> = {
  info_ideas:      { section: 'rw', label: 'Information and Ideas',        emoji: '\u{1F50D}', share: 0.26,
                     blurb: 'Main ideas, details, inferences, and using evidence from a text, table or graph.' },
  craft_structure: { section: 'rw', label: 'Craft and Structure',          emoji: '\u{1F3D7}\u{FE0F}', share: 0.28,
                     blurb: 'Words in context, why a text is built the way it is, and how two texts connect.' },
  expression:      { section: 'rw', label: 'Expression of Ideas',          emoji: '\u{1F5E3}\u{FE0F}', share: 0.20,
                     blurb: 'Revising writing: transitions, and using notes to reach a goal.' },
  conventions:     { section: 'rw', label: 'Standard English Conventions', emoji: '\u{270F}\u{FE0F}', share: 0.26,
                     blurb: 'Grammar and punctuation: sentence boundaries, agreement, verb forms.' },
}

export const SAT_DOMAIN_ORDER: SatDomain[] = ['info_ideas', 'craft_structure', 'expression', 'conventions']

export interface SatSkillInfo { domain: SatDomain; label: string; sort: number }

export const SAT_SKILLS: Record<string, SatSkillInfo> = {
  central_ideas:        { domain: 'info_ideas',      label: 'Central Ideas and Details',         sort: 11 },
  evidence_textual:     { domain: 'info_ideas',      label: 'Command of Evidence: Textual',      sort: 12 },
  evidence_quant:       { domain: 'info_ideas',      label: 'Command of Evidence: Quantitative', sort: 13 },
  inferences:           { domain: 'info_ideas',      label: 'Inferences',                        sort: 14 },
  words_in_context:     { domain: 'craft_structure', label: 'Words in Context',                  sort: 21 },
  text_structure:       { domain: 'craft_structure', label: 'Text Structure and Purpose',        sort: 22 },
  cross_text:           { domain: 'craft_structure', label: 'Cross-Text Connections',            sort: 23 },
  rhetorical_synthesis: { domain: 'expression',      label: 'Rhetorical Synthesis',              sort: 31 },
  transitions:          { domain: 'expression',      label: 'Transitions',                       sort: 32 },
  boundaries:           { domain: 'conventions',     label: 'Boundaries',                        sort: 41 },
  form_structure_sense: { domain: 'conventions',     label: 'Form, Structure, and Sense',        sort: 42 },
}

export const SAT_SESSION_SIZE = 10
/** 3 easy, 4 medium, 3 hard, as in HSPT quizzes. */
export const SAT_DIFFICULTY_TARGETS: Record<number, number> = { 1: 3, 2: 4, 3: 3 }
/** Must match sat_points() in 088. */
export const SAT_POINTS: Record<number, number> = { 1: 10, 2: 20, 3: 35 }

/** Real-test pace: 64 minutes for 54 Reading and Writing questions. */
export const SAT_RW_PACE_S = 71

/** Weak-skill rules (plan 3.2b). Starting guesses: check them on real data. */
export const SAT_WEAK = {
  /** Look at a skill's most recent answers only. */
  window: 20,
  /** Fewer answers than this: "not enough practice yet". */
  minAnswers: 5,
  /** Below this share right: weak. */
  accuracy: 0.7,
  /** Right but slower than this many times test pace: also weak. */
  slowFactor: 1.5,
}

/** The blank in a fill-in question's passage. */
export const SAT_BLANK = '______'

export const SAT_SOURCES: SatSessionKind[] = ['domain', 'mixed', 'review', 'weak', 'skill']

/** Launch switch. While false, only admins see SAT: the hub card, the top-bar
 *  button and the /sat pages. Flip to true to open SAT to every student
 *  (decided by Robert; the privacy page must cover SAT accounts first). */
export const SAT_OPEN_TO_ALL = false

export const satVisible = (isAdmin: boolean | null | undefined): boolean => SAT_OPEN_TO_ALL || isAdmin === true

export const satDomainOf = (skill: string): SatDomain | undefined => SAT_SKILLS[skill]?.domain
