-- Repoint agents onto the free-tier Gemini chat model.
--
-- MindOS routes every model call through packages/gemini, which is Gemini-only
-- (see docs/architecture/13-gemini-migration.md). Any agent row still carrying
-- an OpenAI-era identifier therefore names a model that cannot be called at
-- all — the row is not a user preference, it is dead data left behind by the
-- migration, and it surfaces on the Mission Control identity panel as the
-- model supposedly doing the work.
--
-- Scoped to rows that are NOT already on a Gemini model, so a deliberate
-- choice between Gemini variants (flash vs flash-lite vs pro) is preserved.
--
-- `agent_turns.model` is deliberately NOT rewritten: those rows record which
-- model actually produced a given turn. Rewriting them would falsify history
-- and corrupt any cost or latency analysis grouped by model.

UPDATE "agents"
SET "model" = 'gemini-3.5-flash'
WHERE "model" IS NULL
   OR "model" NOT LIKE 'gemini-%';
