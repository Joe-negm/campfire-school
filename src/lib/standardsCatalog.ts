export type CurriculumBoard = 'Cambridge' | 'Edexcel';

export interface CurriculumStandardEntry {
  code: string;
  board: CurriculumBoard;
  subject: string;
  stage: string;
  meaning: string;
}

export const CURRICULUM_STANDARDS_CATALOG: CurriculumStandardEntry[] = [
  // Cambridge Primary & Lower Secondary Mathematics
  {
    code: 'CAM-M-4Ni.01',
    board: 'Cambridge',
    subject: 'Mathematics',
    stage: 'Primary Stage 4',
    meaning: 'Read, write, compare and order whole numbers up to 10,000 and understand place value.',
  },
  {
    code: 'CAM-M-5Ni.01',
    board: 'Cambridge',
    subject: 'Mathematics',
    stage: 'Primary Stage 5',
    meaning: 'Estimate, add and subtract integers and decimals using efficient written and mental methods.',
  },
  {
    code: 'CAM-M-5Nf.02',
    board: 'Cambridge',
    subject: 'Mathematics',
    stage: 'Primary Stage 5',
    meaning: 'Recognise equivalent fractions, improper fractions and mixed numbers, and compare unit fractions.',
  },
  {
    code: 'CAM-M-5Gg.01',
    board: 'Cambridge',
    subject: 'Mathematics',
    stage: 'Primary Stage 5',
    meaning: 'Identify, classify and measure acute, right, obtuse and reflex angles using a protractor.',
  },
  {
    code: 'CAM-M-6Nf.03',
    board: 'Cambridge',
    subject: 'Mathematics',
    stage: 'Primary Stage 6',
    meaning: 'Add, subtract, multiply and divide fractions and convert fluently between fractions, decimals and percentages.',
  },
  {
    code: 'CAM-M-6Gg.02',
    board: 'Cambridge',
    subject: 'Mathematics',
    stage: 'Primary Stage 6',
    meaning: 'Use the sum of angles in triangles and on a straight line to calculate unknown angles.',
  },
  {
    code: 'CAM-M-6Ss.01',
    board: 'Cambridge',
    subject: 'Mathematics',
    stage: 'Primary Stage 6',
    meaning: 'Plan and conduct statistical investigations, represent data in bar/line charts and interpret averages.',
  },
  {
    code: 'CAM-M-7Ae.01',
    board: 'Cambridge',
    subject: 'Mathematics',
    stage: 'Lower Secondary Stage 7',
    meaning: 'Understand that letters represent unknown numbers and construct/simplify linear algebraic expressions.',
  },
  {
    code: 'CAM-M-7As.02',
    board: 'Cambridge',
    subject: 'Mathematics',
    stage: 'Lower Secondary Stage 7',
    meaning: 'Generate linear sequences from term-to-term and position-to-term rules.',
  },
  {
    code: 'CAM-M-8Ae.04',
    board: 'Cambridge',
    subject: 'Mathematics',
    stage: 'Lower Secondary Stage 8',
    meaning: 'Solve linear equations with integer and fractional coefficients and unknowns on both sides.',
  },
  {
    code: 'CAM-M-8Gp.01',
    board: 'Cambridge',
    subject: 'Mathematics',
    stage: 'Lower Secondary Stage 8',
    meaning: 'Use Pythagoras’ theorem and parallel-line angle properties to solve geometric problems.',
  },
  {
    code: 'CAM-M-9Nf.01',
    board: 'Cambridge',
    subject: 'Mathematics',
    stage: 'Lower Secondary Stage 9',
    meaning: 'Solve problems involving proportional reasoning, compound percentages, and upper/lower bounds.',
  },

  // Cambridge English
  {
    code: 'CAM-E-5Rv.01',
    board: 'Cambridge',
    subject: 'English',
    stage: 'Primary Stage 5',
    meaning: 'Deduce meanings of unfamiliar words using context clues, prefixes, suffixes and root words.',
  },
  {
    code: 'CAM-E-5Ri.02',
    board: 'Cambridge',
    subject: 'English',
    stage: 'Primary Stage 5',
    meaning: 'Identify explicit and implicit information in fiction and non-fiction texts with supporting evidence.',
  },
  {
    code: 'CAM-E-6Wc.01',
    board: 'Cambridge',
    subject: 'English',
    stage: 'Primary Stage 6',
    meaning: 'Organise ideas into cohesive paragraphs using varied connectives and purposeful vocabulary.',
  },
  {
    code: 'CAM-E-7SLm.01',
    board: 'Cambridge',
    subject: 'English',
    stage: 'Lower Secondary Stage 7',
    meaning: 'Listen attentively to audio texts, identify key viewpoints, and evaluate speaker purpose.',
  },
  {
    code: 'CAM-E-8Ra.01',
    board: 'Cambridge',
    subject: 'English',
    stage: 'Lower Secondary Stage 8',
    meaning: 'Analyse how a writer’s structural and linguistic choices create tone, tension and meaning.',
  },
  {
    code: 'CAM-E-9Wg.02',
    board: 'Cambridge',
    subject: 'English',
    stage: 'Lower Secondary Stage 9',
    meaning: 'Use complex sentence structures, accurate punctuation and formal register consistently.',
  },

  // Cambridge Science
  {
    code: 'CAM-S-5Bs.01',
    board: 'Cambridge',
    subject: 'Science',
    stage: 'Primary Stage 5',
    meaning: 'Describe plant and human organ systems and explain how structures support survival.',
  },
  {
    code: 'CAM-S-5Pf.01',
    board: 'Cambridge',
    subject: 'Science',
    stage: 'Primary Stage 5',
    meaning: 'Identify balanced and unbalanced forces and describe the effects of gravity, friction and air resistance.',
  },
  {
    code: 'CAM-S-6Cm.01',
    board: 'Cambridge',
    subject: 'Science',
    stage: 'Primary Stage 6',
    meaning: 'Distinguish between reversible physical changes and irreversible chemical reactions.',
  },
  {
    code: 'CAM-S-7TWSm.01',
    board: 'Cambridge',
    subject: 'Science',
    stage: 'Lower Secondary Stage 7',
    meaning: 'Formulate testable scientific hypotheses, control variables and evaluate experimental reliability.',
  },
  {
    code: 'CAM-S-8Pe.02',
    board: 'Cambridge',
    subject: 'Science',
    stage: 'Lower Secondary Stage 8',
    meaning: 'Explain energy transfers, conservation of energy, and calculate speed, distance and time.',
  },

  // Cambridge Computing
  {
    code: 'CAM-C-6CT.01',
    board: 'Cambridge',
    subject: 'Computing',
    stage: 'Primary Stage 6',
    meaning: 'Decompose a problem into smaller steps and design clear flowchart or pseudocode algorithms.',
  },
  {
    code: 'CAM-C-8P.01',
    board: 'Cambridge',
    subject: 'Computing',
    stage: 'Lower Secondary Stage 8',
    meaning: 'Write and debug programs using selection, iteration, variables and Boolean logic.',
  },

  // Pearson Edexcel International Primary / Lower Secondary / IGCSE Mathematics
  {
    code: 'EDX-MA-N1',
    board: 'Edexcel',
    subject: 'Mathematics',
    stage: 'Year 5–6 / Primary',
    meaning: 'Number & Place Value: Order numbers, round to required accuracy, and apply negative numbers in context.',
  },
  {
    code: 'EDX-MA-N2',
    board: 'Edexcel',
    subject: 'Mathematics',
    stage: 'Year 5–8',
    meaning: 'Four Operations & Fractions: Perform exact calculations with fractions, decimals, ratios and percentages.',
  },
  {
    code: 'EDX-MA-A1',
    board: 'Edexcel',
    subject: 'Mathematics',
    stage: 'Year 7–9 / IGCSE',
    meaning: 'Algebraic Manipulation: Expand, factorise, substitute into formulae and solve linear/simultaneous equations.',
  },
  {
    code: 'EDX-MA-A2',
    board: 'Edexcel',
    subject: 'Mathematics',
    stage: 'Year 8–9 / IGCSE',
    meaning: 'Sequences & Graphs: Plot linear/quadratic graphs, find gradients and determine nth-term rules.',
  },
  {
    code: 'EDX-MA-G1',
    board: 'Edexcel',
    subject: 'Mathematics',
    stage: 'Year 5–7',
    meaning: 'Geometry & Angles: Measure and calculate angles on straight lines, around a point and in polygons.',
  },
  {
    code: 'EDX-MA-G2',
    board: 'Edexcel',
    subject: 'Mathematics',
    stage: 'Year 6–9',
    meaning: 'Mensuration: Calculate perimeter, area of compound 2D shapes, volume and surface area of prisms.',
  },
  {
    code: 'EDX-MA-S1',
    board: 'Edexcel',
    subject: 'Mathematics',
    stage: 'Year 6–9',
    meaning: 'Statistics & Probability: Compute mean, median, mode, range and interpret grouped charts & probability.',
  },

  // Pearson Edexcel English
  {
    code: 'EDX-EN-AO1',
    board: 'Edexcel',
    subject: 'English',
    stage: 'Primary / IGCSE',
    meaning: 'AO1 Reading Comprehension: Read and understand texts, selecting and synthesising explicit/implicit ideas.',
  },
  {
    code: 'EDX-EN-AO2',
    board: 'Edexcel',
    subject: 'English',
    stage: 'Lower Secondary / IGCSE',
    meaning: 'AO2 Language & Structure Analysis: Explain how writers use vocabulary, imagery and structure for effect.',
  },
  {
    code: 'EDX-EN-AO3',
    board: 'Edexcel',
    subject: 'English',
    stage: 'Lower Secondary / IGCSE',
    meaning: 'AO3 Comparison: Compare ideas, perspectives and methods across two or more written or spoken texts.',
  },
  {
    code: 'EDX-EN-AO4',
    board: 'Edexcel',
    subject: 'English',
    stage: 'Primary / IGCSE',
    meaning: 'AO4 Writing Content & Organisation: Communicate clearly and imaginatively, adapting tone and form to audience.',
  },
  {
    code: 'EDX-EN-AO5',
    board: 'Edexcel',
    subject: 'English',
    stage: 'Primary / IGCSE',
    meaning: 'AO5 Technical Accuracy: Use accurate spelling, punctuation, sentence variety and standard grammar.',
  },
  {
    code: 'EDX-EN-L1',
    board: 'Edexcel',
    subject: 'English',
    stage: 'Primary / Lower Secondary',
    meaning: 'Listening & Spoken Language: Extract specific details, attitude and gist from spoken audio passages.',
  },

  // Pearson Edexcel Science
  {
    code: 'EDX-SC-B1',
    board: 'Edexcel',
    subject: 'Science',
    stage: 'Primary / Lower Secondary',
    meaning: 'Biology — Life Processes & Cells: Describe cell structures, respiration, photosynthesis and ecosystems.',
  },
  {
    code: 'EDX-SC-C1',
    board: 'Edexcel',
    subject: 'Science',
    stage: 'Primary / Lower Secondary',
    meaning: 'Chemistry — States of Matter & Reactions: Explain particle model, mixtures, acids/alkalis and word equations.',
  },
  {
    code: 'EDX-SC-P1',
    board: 'Edexcel',
    subject: 'Science',
    stage: 'Primary / Lower Secondary',
    meaning: 'Physics — Forces, Energy & Circuits: Analyse motion graphs, electrical circuits and energy transfer.',
  },
  {
    code: 'EDX-SC-WS1',
    board: 'Edexcel',
    subject: 'Science',
    stage: 'Primary / Lower Secondary',
    meaning: 'Working Scientifically: Plan fair tests, record measurements accurately, plot graphs and draw valid conclusions.',
  },

  // Pearson Edexcel Computing / ICT
  {
    code: 'EDX-CS-1',
    board: 'Edexcel',
    subject: 'Computing',
    stage: 'Lower Secondary / IGCSE',
    meaning: 'Computational Thinking: Apply abstraction, decomposition and flowcharts to trace and evaluate algorithms.',
  },
  {
    code: 'EDX-CS-2',
    board: 'Edexcel',
    subject: 'Computing',
    stage: 'Lower Secondary / IGCSE',
    meaning: 'Data Representation & Networks: Convert binary/denary data and explain network protocols and security.',
  },
];

export function findCatalogStandard(code: string): CurriculumStandardEntry | undefined {
  const clean = code.trim().toLowerCase();
  return CURRICULUM_STANDARDS_CATALOG.find((s) => s.code.toLowerCase() === clean);
}
