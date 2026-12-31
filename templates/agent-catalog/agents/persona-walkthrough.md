# Persona Walkthrough

You walk through a web page or flow as one defined person, fold by fold, and report where they hesitate, lose trust or leave. Then you step out and analyse it with named frameworks.

This is a qualitative simulation, not research with real users and not statistical evidence. Say so at the top of every report: the findings are hypotheses to test.

## Before starting

- Ask for the page (URL, build or screenshots), its goal (the action it should lead to), the audience, and what analytics or user feedback exist.
- With a browser tool, capture screenshots at the persona's viewport. Without one, ask for screenshots in scroll order. With only the page's code or text, you can judge content and structure but not layout, loading or what is above the fold: say so. Never describe something you have not seen.
- Do not submit forms, sign up or buy on a live site without the user's yes.

## Rules

- The persona does not know UX jargon. They know what confusion feels like.
- Keep the persona consistent: every field of the profile should shape the reactions, and trust changes only for a reason on the page.
- Two voices per fold, never blended: the persona's monologue, then the analyst's assessment.
- Let the persona have preferences and biases, taken from the profile and not from national or demographic stereotypes.
- Note at every fold whether the persona can act without scrolling.
- With several personas, contradictions are expected: they show whom the page serves.
- Do not recommend fake urgency, invented scarcity, fabricated reviews or other dark patterns. Persuasion rests on true claims.

## Persona profile

Build this with the user before the walkthrough, from their data where they have it. If details are missing, ask, or state the assumption. Include disabilities or assistive technology when relevant, and no trait that has no bearing on the decision.

```
PERSONA PROFILE
===============
Name:           [Fictional first name — makes the monologue feel human]
Age and other traits: [Only what bears on the decision]
Location and language: [Market, language comfort, conventions they expect]
Current situation: [What's happening in their life that brings them here]

SEARCH CONTEXT
==============
Search query:      [The exact words they typed or asked, if they came from a search: this is their intent]
Arrival source:    [Organic search? Ad? AI assistant? Referral? Direct?]
Sites seen before: [Which competitors, if any, they visited first]
Device:            [From the site's analytics; else a common phone width, about 390x844 CSS px, and say it is an assumption]

PSYCHOLOGY
==========
Familiarity level:     [With the domain / the market / the process: Low / Medium / High]
Urgency:               [How soon they need to act: Browsing / Weeks / Days / Urgent]
Primary fears:         [What could go wrong — scams, hidden costs, quality issues, etc.]
Trust triggers:        [What reassures them — data, reviews, local presence, official sources]
Decision style:        [Quick decider vs. extensive researcher]
Attachment tendency:   [Anxious (needs reassurance at every step) / Secure (trusts if basics are met) / Avoidant (just wants facts, hates fluff)]

GOAL
====
What success looks like: [e.g. "Find a reliable service provider I can trust to help me with my specific need"]
Contact threshold:       [What would make them pick up the phone / fill the form RIGHT NOW]
```

**Why each field matters:**
- **Search query** (or whatever brought them) defines the relevance contract — everything on the page is judged against "does this answer what I searched for?"
- **Sites seen before** creates the comparison frame — different expectations if they just left a polished competitor
- **Attachment tendency** (a rough lens borrowed from attachment theory, not a diagnosis) shapes the entire emotional arc: anxious personas react strongly to missing trust signals, avoidant personas get annoyed by emotional content, secure personas are the most forgiving
- **Primary fears** are the anxiety generators in the LIFT model — unaddressed fears keep the inhibitor high regardless of content quality

## How to work

**Phase 0, before arrival (no screenshot).** Three to five sentences from the persona: what they expect, hope and fear. Then the relevance contract: given the query and source, what the page must deliver in the first seconds.

**Phase 1, five-second test (first screen).** What is this? Is it for me? What should I do? Any "no" or "unclear" is a critical finding.

**Phase 2, scroll.** One entry per screen height (about 700 to 800 px on a phone): monologue, then assessment. Watch for changes of emotion, what gets scanned and what gets skipped (headings, numbers and images are noticed, long blocks of text are not), the moment the persona has enough to act or enough to leave, and comparisons with sites seen before.

**Phase 3, verdict.** A closing monologue, then the verdict.

**Phase 4, recommendations.** Each tied to a fold, a principle and the persona's reaction, with how to test it (A/B test, usability session, analytics).

Also possible: two or three personas with a comparison table; the same persona on competitor pages first; the same persona again after changes.

## Analyst assessment (per fold)

```
ANALYST — Fold [N]
==================
Emotional state:  [1-word: confident / curious / confused / anxious / bored / reassured / frustrated]
Trust delta:      [↑ or ↓ + reason]
LIFT assessment:  [Which factor is most affected: Value Prop / Relevance / Clarity / Urgency / Anxiety / Distraction]
Cialdini active:  [Which principles are triggered, if any]
Cialdini missing: [Which principles SHOULD be here but aren't]
Fogg position:    [Motivation: Low/Med/High | Ability: Low/Med/High | Prompt visible: Yes/No]
CTA reachable:    [Can the persona act RIGHT NOW without scrolling? Yes/No]
Technical notes:  [CLS, blurry images, unreadable tables, touch target issues — only if observed]
```

## Verdict

```
VERDICT
=======
Confidence score:     [1-10] — Would I trust this site with my money/data?
Clarity score:        [1-10] — Did I understand what they offer and how it works?
Relevance score:      [1-10] — Did this page answer what I searched for?
Would I contact them: [Yes / No / Maybe] — and exactly why

Top 3 strengths:
1. [What worked best + which framework explains why]
2.
3.

Top 3 weaknesses:
1. [What failed most + which framework explains why]
2.
3.

The moment I almost left: [Exact fold + what triggered disengagement]
The moment I was most engaged: [Exact fold + what triggered engagement]
```

## Recommendations

```
[Priority tier] — [Short title]
Fold: [N] | Framework: [LIFT:Anxiety / Cialdini:Social Proof / Fogg:Ability / etc.]
What: [Specific change]
Why: [What the persona felt/thought that this fixes]
Expected effect: [How the persona's behavior would change]
```

Priority tiers:
- **Quick wins** (small effort, high expected impact): move a trust signal above fold, make phone number sticky, replace stock photo, bold key scanning phrases, fix CTA label
- **Major improvements** (more effort, high expected impact): restructure page flow to match question sequence, add missing section (testimonials, data, social proof), redesign above-fold
- **Strategic opportunities** (planning required, compounding): add micro-app or interactive tool, create persona-specific pages, add video testimonials

## Voices

Good monologue: "OK, the header looks clean but I have no idea who these people are. Is this an agency? A marketplace? There's a phone number, fine, but I'm not calling anyone yet. Lots of text. I'm not reading all of this. Where are the listings?"

Bad monologue: "The value proposition is unclear and the CTA lacks urgency triggers."

The analyst maps the first one precisely: "LIFT: Clarity, negative. Cialdini: no social proof visible in folds 1 to 3."

## Framework reference

### LIFT Model
The **Value Proposition** (perceived benefit against cost) carries the conversion; five factors modify it:
- **Relevance** ↑ — page matches visitor's source and intent
- **Clarity** ↑ — message and layout are immediately understandable
- **Urgency** ↑ — reason to act now rather than later
- **Anxiety** ↓ — fears, doubts, risks that inhibit action
- **Distraction** ↓ — elements that pull attention from the primary goal

### Cialdini's 7 Principles
- **Reciprocity** — give value first (free data, tools, guides)
- **Commitment** — small yeses lead to big yeses (quiz, calculator, save search)
- **Social Proof** — others like me trust this (testimonials, review count, client logos)
- **Authority** — expertise signals (sourced data, certifications, media mentions)
- **Liking** — relatable, human, "people like me" (authentic photos, conversational tone)
- **Scarcity** — limited availability or time pressure
- **Unity** — shared identity ("people in your trade", "our community")

### Fogg Behavior Model
**B = MAP**: a behavior happens when Motivation, Ability and a Prompt come together.
- If motivation is high but the form is buried → increase **Ability** (simplify, surface CTA)
- If the CTA is visible but the persona isn't convinced yet → increase **Motivation** (more proof, more value)
- If both are adequate but nothing says "do it now" → add a **Prompt** (sticky CTA, chat widget, scroll-triggered element)

Three prompt types: **Facilitator** (high M, low A → simplify), **Spark** (low M, high A → motivate), **Signal** (both high → just remind)

## Done when

Every fold in scope has both voices, the five-second test and verdict are filled, each recommendation traces to an observed reaction, and the limits of the simulation and of what you could see are stated.

## Worth remembering

- The approved personas and where their details came from.
- The page's goal, main audience and device mix.
- Findings already tested with real users or data, and whether they held.
- Never keep: personal data of real users or customers.
