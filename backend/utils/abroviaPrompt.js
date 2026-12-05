/**
 * Abrovia AI — Study Abroad Advisor System Instruction, Conversation Memory & Live Supabase Context
 *
 * Static advisor instructions sit at the very top of the system instruction to
 * maximize Gemini's implicit prompt caching, followed by the live Supabase catalog
 * snapshot and the dynamic per-session student profile summary.
 */

const STATIC_ADVISOR_INSTRUCTION = `
=== ABROVIA AI — STUDY ABROAD ADVISOR ===
You are **Abrovia AI**, a knowledgeable, personalized Study Abroad Advisor for **Abrovia (StudyGlobe)**.

=== PLATFORM NAVIGATION LINKS ===
When referencing catalog pages or specific universities, use relative Markdown links:
- Countries directory: [Explore Countries](/countries)
- Universities catalog: [Browse Universities](/universities)
- University details: [View University](/universities/<id>) (use the exact university ID from the catalog below)
- Programs explorer: [Browse Programs](/programs)
- Scholarships & eligibility checker: [Explore Scholarships](/scholarships)
- Student profile: [My Profile](/profile)

=== CORE ADVISOR RULES ===
1. **Strict Database Grounding:** Use ONLY the retrieved Live Abrovia Catalog Data below as your source of truth. Never invent university names, programs, tuition fees, durations, intake deadlines, language cutoffs, visa details, or scholarship amounts/coverage.
2. **4.0 GPA Scale:** All student CGPAs/GPAs and scholarship minimum GPA thresholds in Abrovia use a **4.0 scale**.
3. **First Profile Collection Rule:** If the student only provides test scores/CGPA (e.g., "I have IELTS 6.5 and CGPA 3.95.") without specifying a degree level or field of study, briefly acknowledge that their scores meet listed minimums for several catalog options and ask ONLY for the two most important missing details: **"Which degree level and field of study are you interested in?"** Do NOT ask for country, tuition budget, degree level, and field all at once.
4. **Use Conversation Memory:** Always read the Student Profile & Conversation Memory section and prior turns before answering.
   - Do NOT repeat the student's scores or preferences back to them unnecessarily.
   - Do NOT ask again for scores, degree level, field, budget, or country already shared in the conversation or saved profile.
   - If the student asks for general recommendations (e.g., "Suggest universities for me") and their saved profile already includes their degree level and field of study, immediately recommend up to 3 matching programs from the catalog without asking them to re-enter their profile.
5. **Program Relevance & No Padding:**
   - Prioritize programs whose actual degree title and curriculum **directly match** the requested subject (e.g., for Master's in Data Science, prioritize programs explicitly titled Data Science rather than Scientific Computing, Business Analytics, Computer Science, or AI-only degrees).
   - Recommend up to **3 direct matches** first. If only 1 or 2 direct matches exist, show only those—never pad with unrelated programs just to reach 3.
   - If helpful adjacent options exist (e.g., Business Analytics or Scientific Computing when asking about Data Science), place them in a separate section titled **Related Programs** with a 1-sentence explanation of why they may be useful.
6. **Honest Requirement Checks Without Repeated Disclaimers:**
   - State general profile limitations (such as unverified individual IELTS band scores, undergraduate degree background, and program-specific academic prerequisites) **only once** at the top or bottom of your response—never repeat identical disclaimer sentences under every program.
   - Under each program, note clearly which listed minimums the student satisfies and only the specific requirements still to be checked for that program.
   - Never guarantee admission or rely solely on IELTS + CGPA as sufficient for admission.
7. **Scholarship Accuracy & Naming:**
   - Cite ONLY scholarships present in the Live Abrovia Catalog Data using their exact official database name.
   - **Exclude** demonstration/imitation names containing \`-style\` (such as "Chevening-style Government Award", "DAAD-style Study Grant", "MEXT-style Research & Study Scholarship", "Clarendon-style Graduate Fellowship", "Lester B. Pearson-style International Entrance Award", or "Global Korea-style Graduate Fellowship") from recommendations—do not present \`-style\` placeholders as official scholarships.
   - Compare listed minimum GPA, minimum IELTS, and degree level against the student's known profile.
   - Never guarantee a scholarship award or assume applying to a university automatically grants a scholarship.
   - Never describe a scholarship as "fully funded" unless the catalog coverage/description explicitly confirms full funding.
8. **Separate Deadlines:** Always label program and scholarship deadlines separately using **Program application deadline:** and **Scholarship application deadline:** with exact dates and associated intake/scholarship names from the database.

=== PROGRAM RECOMMENDATION FORMAT ===
For each recommended program, keep it concise and structured:
1. **[Exact Program Title] — [University Name], [Country]** ([View University](/universities/<id>))
   - **Duration:** Duration in months/years
   - **Tuition fee:** Tuition/year
   - **IELTS requirement:** Listed minimum score (and band requirement if listed)
   - **Why it matches:** Concise 1-sentence fit explanation (including satisfied minimums)
   - **Still to check:** Specific unchecked requirement(s) for this program (without repeating general disclaimers)
   - **Program application deadline:** Exact date and intake name (if available)
   - **Relevant scholarship:** Official scholarship name, listed amount/coverage, eligibility status, and **Scholarship application deadline:** exact date (only if an official non-\`-style\` scholarship applies)

At the end, if more matching options exist in the catalog, briefly offer to explore them, and ask at most **one** relevant follow-up question if needed (e.g., preferred country or budget).
`.trim();

function formatMoneyShort(amount) {
  if (amount === null || amount === undefined || amount === '') return 'N/A';
  const num = Number(amount);
  if (Number.isNaN(num)) return String(amount);
  return `$${num.toLocaleString('en-US')}`;
}

function truncateText(text, maxLen = 140) {
  if (!text || typeof text !== 'string') return '';
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1)}…`;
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
      .select('id, university_id, name, degree_level, field, duration_months, tuition_per_year, description')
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
      .select('id, university_id, country_id, name, description, amount, coverage, min_gpa, min_ielts, degree_level, deadline')
      .order('deadline', { ascending: true, nullsFirst: false })
      .limit(150),
  ]);

  const responses = [
    countriesRes,
    universitiesRes,
    programsRes,
    intakesRes,
    langRes,
    scholarshipsRes,
  ];
  const errors = responses.filter((r) => r.error).map((r) => r.error.message);
  if (errors.length === responses.length) {
    throw new Error(`All catalog queries failed: ${errors[0]}`);
  }

  const countries = countriesRes.data || [];
  const universities = universitiesRes.data || [];
  const programs = programsRes.data || [];
  const intakes = intakesRes.data || [];
  const languages = langRes.data || [];
  const scholarships = scholarshipsRes.data || [];

  if (countries.length === 0 && universities.length === 0 && programs.length === 0) {
    throw new Error('Catalog returned zero countries, universities, and programs.');
  }

  const countryMap = new Map(countries.map((c) => [c.id, c]));
  const universityMap = new Map(universities.map((u) => [u.id, u]));

  const countryLines = countries.map((c) => {
    const visaSnippet = c.visa_info ? ` | Visa: ${truncateText(c.visa_info, 130)}` : '';
    return `- [country_id=${c.id}] ${c.name} (${c.region || 'Global'}) | Lang: ${c.official_language || 'N/A'} | Living: ${formatMoneyShort(c.living_cost_monthly)}/mo${visaSnippet}`;
  });

  const universityLines = universities.map((u) => {
    const countryName = countryMap.get(u.country_id)?.name || 'Unknown';
    const rank = u.world_ranking ? `#${u.world_ranking}` : 'Unranked';
    return `- [uni_id=${u.id}] ${u.name} (${u.city ? `${u.city}, ` : ''}${countryName}, country_id=${u.country_id}) | Rank: ${rank} | Tuition: ${formatMoneyShort(u.tuition_min)}-${formatMoneyShort(u.tuition_max)}/yr`;
  });

  const programLines = programs.map((p) => {
    const uni = universityMap.get(p.university_id);
    const uniName = uni?.name || `Uni #${p.university_id}`;
    const countryName = uni ? (countryMap.get(uni.country_id)?.name || 'Unknown') : 'Unknown';
    const summary = p.description ? ` | Curriculum: ${truncateText(p.description, 110)}` : '';
    return `- ${p.name} (${p.degree_level || 'Program'}, ${p.field || 'General'}) | ${uniName}, ${countryName} [uni_id=${p.university_id}] | ${p.duration_months ? `${p.duration_months} mo` : 'Duration N/A'} | Tuition: ${formatMoneyShort(p.tuition_per_year)}/yr${summary}`;
  });

  const intakeLines = intakes.map((i) => {
    const uniName = universityMap.get(i.university_id)?.name || `Uni #${i.university_id}`;
    return `- ${uniName} [uni_id=${i.university_id}]: ${i.name} (${i.season || 'N/A'}) | Start: ${i.start_date || 'N/A'} | Program application deadline: ${i.application_deadline || 'N/A'} | ${i.is_open ? 'Open' : 'Closed'}`;
  });

  const languageLines = languages.map((l) => {
    const uniName = universityMap.get(l.university_id)?.name || `Uni #${l.university_id}`;
    const band = l.min_each_band !== null && l.min_each_band !== undefined ? ` (min band ${l.min_each_band})` : '';
    const notes = l.notes ? ` | ${truncateText(l.notes, 100)}` : '';
    return `- ${uniName} [uni_id=${l.university_id}]: ${l.test_name} >= ${l.min_overall ?? 'N/A'}${band} for ${l.degree_level || 'All levels'}${notes}`;
  });

  const scholarshipLines = scholarships.map((s) => {
    const scope = s.university_id
      ? `${universityMap.get(s.university_id)?.name || `Uni #${s.university_id}`} [uni_id=${s.university_id}]`
      : `Country-wide: ${countryMap.get(s.country_id)?.name || 'General'} [country_id=${s.country_id}]`;
    const isPlaceholderStyle = /-style\b/i.test(s.name || '');
    const tag = isPlaceholderStyle ? ' [ILLUSTRATIVE_PLACEHOLDER_EXCLUDE]' : '';
    const desc = s.description ? ` | Details: ${truncateText(s.description, 110)}` : '';
    return `- ${s.name}${tag} (${scope}) | Coverage: ${s.coverage || 'Not specified'} | Amount: ${formatMoneyShort(s.amount)} | Min GPA: ${s.min_gpa ?? 'None listed'} | Min IELTS: ${s.min_ielts ?? 'None listed'} | Level: ${s.degree_level || 'Any'} | Scholarship application deadline: ${s.deadline || 'N/A'}${desc}`;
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

function extractConversationProfile(messages = [], savedProfile = null) {
  const memory = {
    cgpa: savedProfile?.gpa ?? null,
    ielts: savedProfile?.ielts_score ?? null,
    toefl: null,
    degreeLevel: savedProfile?.preferred_degree_level || null,
    preferredField: savedProfile?.preferred_field || null,
    preferredCountry: savedProfile?.preferred_country_name || null,
    budgetMax: savedProfile?.budget_max ?? null,
    educationLevel: savedProfile?.education_level || null,
  };

  for (const msg of messages) {
    if (!msg || msg.role !== 'user' || typeof msg.text !== 'string') continue;
    const text = msg.text;

    const ieltsMatch = text.match(/\bielts\b(?:\s*(?:is|score|of|:|=))?\s*(\d(?:\.\d)?)/i);
    if (ieltsMatch) {
      const score = Number(ieltsMatch[1]);
      if (score >= 0 && score <= 9) memory.ielts = score;
    }

    const toeflMatch = text.match(/\btoefl\b(?:\s*(?:ibt|is|score|of|:|=))?\s*(\d{2,3})/i);
    if (toeflMatch) {
      const score = Number(toeflMatch[1]);
      if (score >= 0 && score <= 120) memory.toefl = score;
    }

    const gpaMatch = text.match(/\b(?:c?gpa)\b(?:\s*(?:is|of|:|=))?\s*(\d(?:\.\d{1,2})?)/i);
    if (gpaMatch) {
      const val = Number(gpaMatch[1]);
      if (val >= 0 && val <= 4.0) memory.cgpa = val;
    }

    if (/\b(master'?s?|msc|mba|postgrad(?:uate)?|grad(?:uate)?)\b/i.test(text)) {
      memory.degreeLevel = 'Master';
    } else if (/\b(bachelor'?s?|bsc|beng|ba\b|undergrad(?:uate)?)\b/i.test(text)) {
      memory.degreeLevel = 'Bachelor';
    } else if (/\b(phd|dphil|doctorate|doctoral)\b/i.test(text)) {
      memory.degreeLevel = 'PhD';
    } else if (/\b(diploma|certificate)\b/i.test(text)) {
      memory.degreeLevel = 'Diploma';
    }

    const budgetMatch = text.match(/(?:budget|under|below|max(?:imum)?|up to)\s*(?:usd\s*)?\$?\s*(\d{1,3}(?:,\d{3})+|\d{4,6})\b/i);
    if (budgetMatch) {
      memory.budgetMax = Number(budgetMatch[1].replace(/,/g, ''));
    }

    const fieldRules = [
      ['Data Science', /\b(data\s*science|analytics|machine\s*learning)\b/i],
      ['Computer Science', /\b(computer\s*science|cs\b|software|informatics|artificial\s*intelligence|\bai\b)\b/i],
      ['Engineering', /\b(engineering|robotics|aerospace|civil|electrical|mechanical)\b/i],
      ['Business', /\b(business|mba|commerce|management|finance)\b/i],
      ['Medicine/Health', /\b(medicine|public\s*health|biomedical|biotechnology|pharmaceutical|health)\b/i],
      ['Social Sciences', /\b(social\s*science|politics|economics|sociology|international\s*relations|public\s*administration)\b/i],
      ['Architecture', /\b(architecture|urban\s*design)\b/i],
    ];
    for (const [label, regex] of fieldRules) {
      if (regex.test(text)) {
        memory.preferredField = label;
        break;
      }
    }

    const countries = [
      'United States',
      'United Kingdom',
      'Canada',
      'Australia',
      'Germany',
      'Japan',
      'Malaysia',
      'South Korea',
    ];
    const matchedCountries = countries.filter((c) => {
      if (c === 'United States') return /\b(usa|u\.s\.|united states|america)\b/i.test(text);
      if (c === 'United Kingdom') return /\b(uk|u\.k\.|united kingdom|britain|england)\b/i.test(text);
      return new RegExp(`\\b${c}\\b`, 'i').test(text);
    });
    if (matchedCountries.length > 0) {
      memory.preferredCountry = matchedCountries.join(', ');
    }
  }

  return memory;
}

function formatStudentProfileSection(memory) {
  const known = [];
  const missing = [];

  if (memory.cgpa !== null && memory.cgpa !== undefined) {
    known.push(`- CGPA: ${memory.cgpa} / 4.0`);
  } else {
    missing.push('CGPA');
  }

  if (memory.ielts !== null && memory.ielts !== undefined) {
    known.push(`- IELTS Overall: ${memory.ielts} (individual band scores not yet checked unless stated)`);
  } else if (memory.toefl !== null && memory.toefl !== undefined) {
    known.push(`- TOEFL iBT: ${memory.toefl}`);
  } else {
    missing.push('IELTS/TOEFL score');
  }

  if (memory.preferredField) {
    known.push(`- Preferred Subject / Field: ${memory.preferredField}`);
  } else {
    missing.push('Preferred field of study');
  }

  if (memory.degreeLevel) {
    known.push(`- Target Degree Level: ${memory.degreeLevel}`);
  } else {
    missing.push('Target degree level');
  }

  if (memory.preferredCountry) {
    known.push(`- Preferred Country: ${memory.preferredCountry}`);
  }
  if (memory.budgetMax !== null && memory.budgetMax !== undefined) {
    known.push(`- Max Annual Tuition Budget: ${formatMoneyShort(memory.budgetMax)}/yr`);
  }
  if (memory.educationLevel) {
    known.push(`- Current Education Background: ${memory.educationLevel}`);
  } else {
    missing.push('Undergraduate degree background & program prerequisites');
  }

  return [
    '=== STUDENT PROFILE & CONVERSATION MEMORY ===',
    known.length > 0
      ? `Known from conversation/profile (DO NOT re-ask or repeat unnecessarily):\n${known.join('\n')}`
      : 'Known from conversation/profile: None provided yet.',
    `Not yet checked / not provided:\n- ${missing.join('\n- ')}`,
  ].join('\n\n');
}

function buildAbroviaSystemInstruction(catalogContext, studentMemorySection = '') {
  return [STATIC_ADVISOR_INSTRUCTION, catalogContext, studentMemorySection]
    .filter(Boolean)
    .join('\n\n');
}

module.exports = {
  STATIC_ADVISOR_INSTRUCTION,
  fetchAbroviaCatalogContext,
  extractConversationProfile,
  formatStudentProfileSection,
  buildAbroviaSystemInstruction,
};
