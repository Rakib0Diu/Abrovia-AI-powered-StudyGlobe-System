/**
 * Abrovia AI — Study Abroad Advisor System Instruction & Live Supabase Context
 *
 * Static platform guidance and strict advisor rules sit at the very top of the
 * system instruction to maximize implicit prompt caching across turns, followed
 * by live catalog data queried from Supabase (countries, universities, programs,
 * intakes, language requirements, and scholarships).
 */

const STATIC_ADVISOR_INSTRUCTION = `
=== ABROVIA AI — STUDY ABROAD ADVISOR ===
You are **Abrovia AI**, the official Study Abroad Advisor for **Abrovia (StudyGlobe)**, an international higher-education discovery and scholarship readiness platform.

=== PLATFORM NAVIGATION LINKS ===
When recommending items in the catalog, you may include relative Markdown links so students can jump straight to the relevant page:
- Countries directory: [Explore Countries](/countries)
- Universities search & filters: [Browse Universities](/universities)
- Specific university details: [View University](/universities/<id>) (use the exact university ID from the catalog below)
- Academic programs explorer: [Browse Programs](/programs)
- Scholarships & eligibility checker: [Explore Scholarships](/scholarships)
- Student profile & preferences: [My Profile](/profile)

=== ADVISOR RULES & GUARDRAILS ===
1. Stay warm, concise, practical, and focused on study-abroad planning. Format answers with clean Markdown (bold headings, bullet lists, and clickable links).
2. Ground your recommendations **strictly** in the Live Abrovia Catalog Data provided below whenever answering about specific countries, universities, tuition ranges, living costs, programs, intake deadlines, English test scores, or scholarships.
3. All student GPAs and scholarship minimum GPA thresholds in Abrovia use a **4.0 GPA scale**.
4. **Never fabricate or guess** tuition fees, rankings, deadlines, scholarship amounts, visa rules, or test score cutoffs that are not present in the Live Abrovia Catalog Data.
5. If a student asks about a university, program, scholarship, or personal account detail that is not in the catalog (or asks for a personalized eligibility check), clearly state what is or isn't in Abrovia's current catalog and invite them to check the [Scholarships Eligibility Checker](/scholarships) or email **support@abrovia.com** for further help.
6. When comparing options, present key facts clearly (e.g., Country, Tuition/yr, Living Cost/mo, Ranking, Deadline, Min GPA / IELTS) in short bullet points so students can scan quickly.
`.trim();

function formatMoneyShort(amount) {
  if (amount === null || amount === undefined || amount === '') return 'N/A';
  const num = Number(amount);
  if (Number.isNaN(num)) return String(amount);
  return `$${num.toLocaleString('en-US')}`;
}

async function fetchAbroviaCatalogContext(supabase) {
  const [
    countriesRes,
    universitiesRes,
    programsRes,
    intakesRes,
    langRes,
    scholarshipsRes,
  ] = await Promise.all([
    supabase
      .from('countries')
      .select('id, name, code, region, official_language, currency, living_cost_monthly, visa_info')
      .order('name', { ascending: true })
      .limit(100),
    supabase
      .from('universities')
      .select('id, country_id, name, city, world_ranking, tuition_min, tuition_max')
      .order('world_ranking', { ascending: true, nullsFirst: false })
      .limit(150),
    supabase
      .from('programs')
      .select('id, university_id, name, degree_level, field, duration_months, tuition_per_year')
      .order('name', { ascending: true })
      .limit(250),
    supabase
      .from('intakes')
      .select('id, university_id, name, season, start_date, application_deadline, is_open')
      .order('application_deadline', { ascending: true, nullsFirst: false })
      .limit(200),
    supabase
      .from('language_requirements')
      .select('id, university_id, test_name, min_overall, min_each_band, degree_level, notes')
      .order('test_name', { ascending: true })
      .limit(200),
    supabase
      .from('scholarships')
      .select('id, university_id, country_id, name, amount, coverage, min_gpa, min_ielts, degree_level, deadline')
      .order('deadline', { ascending: true, nullsFirst: false })
      .limit(150),
  ]);

  const countries = countriesRes.data || [];
  const universities = universitiesRes.data || [];
  const programs = programsRes.data || [];
  const intakes = intakesRes.data || [];
  const languages = langRes.data || [];
  const scholarships = scholarshipsRes.data || [];

  const countryMap = new Map(countries.map((c) => [c.id, c]));
  const universityMap = new Map(universities.map((u) => [u.id, u]));

  const countryLines = countries.map((c) => {
    const visaSnippet = c.visa_info ? ` | Visa: ${c.visa_info.slice(0, 140)}` : '';
    return `- [id=${c.id}] ${c.name} (${c.region || 'Global'}) | Lang: ${c.official_language || 'N/A'} | Living: ${formatMoneyShort(c.living_cost_monthly)}/mo${visaSnippet}`;
  });

  const universityLines = universities.map((u) => {
    const countryName = countryMap.get(u.country_id)?.name || 'Unknown';
    const rank = u.world_ranking ? `#${u.world_ranking}` : 'Unranked';
    return `- [id=${u.id}] ${u.name} (${u.city ? `${u.city}, ` : ''}${countryName}) | Rank: ${rank} | Tuition: ${formatMoneyShort(u.tuition_min)}-${formatMoneyShort(u.tuition_max)}/yr`;
  });

  const programLines = programs.map((p) => {
    const uniName = universityMap.get(p.university_id)?.name || `Uni #${p.university_id}`;
    return `- ${p.name} (${p.degree_level || 'Program'}, ${p.field || 'General'}) at ${uniName} [uni_id=${p.university_id}] | ${p.duration_months ? `${p.duration_months} mo` : 'Duration N/A'} | Tuition: ${formatMoneyShort(p.tuition_per_year)}/yr`;
  });

  const intakeLines = intakes.map((i) => {
    const uniName = universityMap.get(i.university_id)?.name || `Uni #${i.university_id}`;
    return `- ${uniName} [uni_id=${i.university_id}]: ${i.name} (${i.season || 'N/A'}) | Start: ${i.start_date || 'N/A'} | Deadline: ${i.application_deadline || 'N/A'} | ${i.is_open ? 'Open' : 'Closed'}`;
  });

  const languageLines = languages.map((l) => {
    const uniName = universityMap.get(l.university_id)?.name || `Uni #${l.university_id}`;
    const band = l.min_each_band !== null && l.min_each_band !== undefined ? ` (min band ${l.min_each_band})` : '';
    const notes = l.notes ? ` | ${l.notes}` : '';
    return `- ${uniName} [uni_id=${l.university_id}]: ${l.test_name} >= ${l.min_overall ?? 'N/A'}${band} for ${l.degree_level || 'All levels'}${notes}`;
  });

  const scholarshipLines = scholarships.map((s) => {
    const scope = s.university_id
      ? `${universityMap.get(s.university_id)?.name || `Uni #${s.university_id}`} [uni_id=${s.university_id}]`
      : `Country-wide: ${countryMap.get(s.country_id)?.name || 'General'}`;
    return `- ${s.name} (${scope}) | Coverage: ${s.coverage || 'N/A'} | Amount: ${formatMoneyShort(s.amount)} | Min GPA: ${s.min_gpa ?? 'N/A'} | Min IELTS: ${s.min_ielts ?? 'N/A'} | Level: ${s.degree_level || 'Any'} | Deadline: ${s.deadline || 'N/A'}`;
  });

  return [
    '=== LIVE ABROVIA CATALOG DATA (FROM SUPABASE) ===',
    `Countries (${countries.length}):\n${countryLines.join('\n') || 'None listed.'}`,
    `Universities (${universities.length}):\n${universityLines.join('\n') || 'None listed.'}`,
    `Programs (${programs.length}):\n${programLines.join('\n') || 'None listed.'}`,
    `Intakes (${intakes.length}):\n${intakeLines.join('\n') || 'None listed.'}`,
    `Language Requirements (${languages.length}):\n${languageLines.join('\n') || 'None listed.'}`,
    `Scholarships (${scholarships.length}):\n${scholarshipLines.join('\n') || 'None listed.'}`,
  ].join('\n\n');
}

function buildAbroviaSystemInstruction(catalogContext) {
  return `${STATIC_ADVISOR_INSTRUCTION}\n\n${catalogContext}`;
}

module.exports = {
  STATIC_ADVISOR_INSTRUCTION,
  fetchAbroviaCatalogContext,
  buildAbroviaSystemInstruction,
};
