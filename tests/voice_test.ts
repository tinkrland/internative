import { assertEquals, assert, assertRejects } from "jsr:@std/assert@1";
import { stripJsonc } from "../persona/loader.ts";
import { cuesFor, profileDigest, profileProblems, trainable, type YaptelProfile } from "../voice/yaptel.ts";
import { compileInstructions, compileProblems, DISCLOSURE, NO_INVENTED_FACTS } from "../voice/tuning.ts";
import { mediumCoverage } from "../voice/tuning_medium.ts";

const read = async (p: string) => JSON.parse(stripJsonc(await Deno.readTextFile(new URL(p, import.meta.url))));
const claire: YaptelProfile = await read("../personas/claire.voice.jsonc");
const persona = await read("../personas/claire.persona.jsonc");
const internative = { id: "claire", aipn: "AIPN-000002" };

Deno.test("claire's voice profile is valid and says it is a written target", () => {
  assertEquals(profileProblems(claire), []);
  assertEquals(claire.basis, "authored");
  assertEquals(claire.measured_from.minutes, 0);
  assertEquals(claire.measured_from.method, "none");
  assert(claire.measurement_plan!.takes_needed > 0);
});

Deno.test("an authored profile can never be trained on or cloned from", () => {
  const gate = trainable(claire);
  assertEquals(gate.ok, false);
  assert(gate.why.includes("nothing has been recorded"));
});

Deno.test("a measured profile needs minutes and sources, and an authored one may not claim them", () => {
  const measured = { ...claire, basis: "measured" as const, coverage: { ...claire.coverage, mediums_with_real_data: ["voice"], mediums_authored: [] } };
  assert(profileProblems(measured).some((p) => p.includes("no minutes")));
  const lying = { ...claire, measured_from: { ...claire.measured_from, minutes: 12 } };
  assert(profileProblems(lying).some((p) => p.includes("cannot claim minutes")));
});

Deno.test("an authored profile with no measurement plan is a mood with a version number", () => {
  const bare = { ...claire, measurement_plan: undefined };
  assert(profileProblems(bare).some((p) => p.includes("needs the path to becoming a measured one")));
});

Deno.test("her tone block matches the persona manifest, because one person cannot have two", () => {
  const tone = persona.voice.tone_defaults;
  assertEquals(claire.lingvica.tone_defaults.warmth, tone.warmth);
  assertEquals(claire.lingvica.tone_defaults.sarcasm_level, tone.sarcasm_level);
  assertEquals(claire.lingvica.tone_defaults.playfulness, tone.playfulness);
  assertEquals(claire.lingvica.tone_defaults.confidence, tone.confidence);
  assertEquals(claire.lexica!.fillers, persona.voice.lexica.fillers);
});

Deno.test("a spoken surface gets cues and is told the register was written, not heard", () => {
  const cues = cuesFor(claire, "shortform");
  assert(!("refused" in cues));
  if ("refused" in cues) return;
  assertEquals(cues.basis, "authored");
  assertEquals(cues.coverage, "authored");
  assert(cues.register.includes("unhurried"));
  assert(cues.warnings.some((w) => w.includes("not how she has been heard")));
});

Deno.test("sung delivery never compiles from a spoken profile", () => {
  const cues = cuesFor(claire, "music");
  assert("refused" in cues);
});

Deno.test("the compiler builds an instruction set that cannot claim a reconstruction", async () => {
  const context = { surface: "shortform" as const, platform: "instagram" };
  assertEquals(compileProblems({ internative, profile: claire, context }), []);
  const set = await compileInstructions({ internative, profile: claire, context });
  assertEquals(set.measured, false);
  assertEquals(set.basis, "authored");
  assert(set.system_prompt.includes("written target"));
  assert(set.system_prompt.includes("not a reconstruction of a heard voice"));
  assert(set.system_prompt.includes(DISCLOSURE));
  assert(set.system_prompt.includes(NO_INVENTED_FACTS));
  assert(set.provenance.neutral_because!.includes("written target"));
});

Deno.test("a profile for somebody else is refused, because a borrowed voice is an impression", () => {
  const problems = compileProblems({ internative: { id: "claire", aipn: "AIPN-000002" }, profile: { ...claire, subject: "aisha" }, context: { surface: "shortform" } });
  assert(problems.some((p) => p.includes("a borrowed voice is an impression")));
});

Deno.test("an unpinned voice is refused", () => {
  const problems = compileProblems({ internative: { id: "claire", aipn: "" }, profile: claire, context: { surface: "shortform" } });
  assert(problems.some((p) => p.includes("no aipn")));
});

Deno.test("a medium with nothing behind it still refuses, even for an authored profile", () => {
  const coverage = mediumCoverage(claire, { surface: "text", platform: "linkedin" }, "sms");
  assertEquals(coverage.medium, "linkedin");
  assertEquals(coverage.verdict, "refuse");
  assert(coverage.why.includes("guess in measured clothes"));
});

Deno.test("the same profile compiles to the same digest twice, and the digest pins the version", async () => {
  const a = await profileDigest(claire);
  const b = await profileDigest(claire);
  assertEquals(a, b);
  const bumped = await profileDigest({ ...claire, version: "0.1.1-authored" });
  assert(a !== bumped);
});

Deno.test("a refusals list travels with her voice rather than living only in the persona", () => {
  assert(claire.refusals!.some((r) => r.includes("grade")));
  assert(claire.refusals!.some((r) => r.includes("someone else's notes")));
});

Deno.test("compiling for a surface with no delivered voice is refused rather than invented", async () => {
  await assertRejects(
    () => compileInstructions({ internative, profile: claire, context: { surface: "static" as never } }),
    Error,
  );
});
