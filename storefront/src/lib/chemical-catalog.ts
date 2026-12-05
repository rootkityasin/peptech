/**
 * PEPTECH® Biochemical Reference Profiles
 * Batch-Verified Quality & Structural Specifications
 * 
 * Used as intelligent defaults for compounds in the catalog.
 * Note: Any value entered in the Medusa Admin panel (product.description, product.subtitle,
 * and product.metadata.*) ALWAYS takes immediate 100% precedence.
 */

export interface ChemicalProfile {
  title: string
  subtitle: string
  compoundName: string
  contents: string
  peptideClass: string
  sequence: string
  molecularWeight: string
  casNumber: string
  form: string
  storage: string
  ratio?: string
  totalContent?: string
  accentColor: string
  description: string
  howItWorks: string[]
  keyFeatures: string[]
}

export const CHEMICAL_PROFILES: Record<string, ChemicalProfile> = {
  "ghk-cu": {
    title: "GHK-Cu Complete Pen Set",
    subtitle: "Copper Tripeptide (50 mg / 1.5 mL)",
    compoundName: "GHK-Cu (Copper Glycyl-L-Histidyl-L-Lysine)",
    contents: "50 mg / 1.5 mL",
    peptideClass: "Copper(II) Tripeptide Matrikine Complex",
    sequence: "Gly-His-Lys · Cu(II)",
    molecularWeight: "≈ 403.93 g/mol",
    casNumber: "89030-95-5 / 49557-75-7",
    form: "1.5 mL Borosilicate Type I Cartridge",
    storage: "2°C – 8°C Refrigerated, protect from direct light",
    accentColor: "#16a6a3",
    description:
      "GHK-Cu is a high-purity copper(II) chelate of the tripeptide glycyl-L-histidyl-L-lysine. Prepared under controlled cleanroom conditions and sealed in Type I borosilicate glass chambers with full batch HPLC and Mass Spectrometry documentation.",
    howItWorks: [
      "Copper(II) Chelation: Stable copper tripeptide complex coordinated at high molecular precision.",
      "Standardized Formulation: Formulated to consistent concentration and pH balance in sealed cartridges.",
      "Analytical Verification: Molecular identity and purity confirmed per batch via HPLC and Mass Spectrometry.",
    ],
    keyFeatures: [
      "HPLC & Mass Spectrometry Batch Documentation via Batch Reports",
      "Type I Borosilicate Glass Cartridge for Zero Chemical Leaching",
      "Calibrated for PEPTECH® Reusable Precision Pen System",
      "Batch Reference Traceable via Online COA Repository",
    ],
  },
  "klow-stack": {
    title: "KLOW Stack Complete Pen Set",
    subtitle: "GHK-Cu + BPC-157 + TB-500 + KPV (80 mg)",
    compoundName: "GHK-Cu + BPC-157 + TB-500 + KPV",
    ratio: "5 : 1 : 1 : 1",
    totalContent: "80 mg total peptide",
    contents: "80 mg total active compound / 1.5 mL",
    peptideClass: "Quad-Peptide Precision Matrix",
    sequence: "KPV: Lys-Pro-Val · GHK-Cu: Gly-His-Lys·Cu",
    molecularWeight: "Multi-compound calibrated matrix",
    casNumber: "Multiple batch standards (Batch COA)",
    form: "1.5 mL Borosilicate Type I Cartridge",
    storage: "2°C – 8°C Refrigerated, protect from direct light",
    accentColor: "#8b5cf6",
    description:
      "The KLOW multi-peptide formulation combines GHK-Cu, BPC-157, TB-500, and KPV at a calibrated 5:1:1:1 ratio (80 mg total content) inside hermetically sealed Type I borosilicate glass cartridges with full batch traceability.",
    howItWorks: [
      "Calibrated Quad-Component Ratio: Balanced 5:1:1:1 peptide formulation measured to tight tolerances.",
      "Controlled Stabilization: Prepared under dry nitrogen purge in inert Type I borosilicate glass.",
      "Independent Purity Testing: Every production lot undergoes third-party HPLC and Mass Spectrometry verification.",
    ],
    keyFeatures: [
      "Calibrated 5:1:1:1 Ratio (50mg GHK-Cu, 10mg BPC-157, 10mg TB-500, 10mg KPV)",
      "High Concentration 80 mg Matrix in 1.5 mL Precision Volume",
      "Multi-pierce Bromobutyl Septum with Reseal Memory",
      "Batch Verified · ≥99% Purity Standard",
    ],
  },
  "wolverine-stack": {
    title: "Wolverine Stack Complete Pen Set",
    subtitle: "BPC-157 + TB-500 (1:1 Ratio, 20 mg)",
    compoundName: "BPC-157 + TB-500 (1:1 Analytical Blend)",
    ratio: "1 : 1",
    totalContent: "20 mg total peptide content",
    contents: "20 mg (10 mg BPC-157 + 10 mg TB-500)",
    peptideClass: "Dual-Peptide 1:1 Precision Matrix",
    sequence: "BPC-157: Gly-Glu-Pro-Pro-Pro-Gly-Lys-Pro-Ala-Asp-Asp-Ala-Gly-Leu-Val | TB-500: Ac-LKKTETQ",
    molecularWeight: "BPC-157: 1419.5 g/mol · TB-500: 4963.5 g/mol",
    casNumber: "137525-51-0 (BPC) / 77591-33-4 (TB)",
    form: "1.5 mL Borosilicate Type I Cartridge",
    storage: "2°C – 8°C Refrigerated, protect from direct light",
    accentColor: "#f59e0b",
    description:
      "A dual-peptide blend pairing synthetic pentadecapeptide BPC-157 and Thymosin Beta-4 fragment TB-500 in an exact equimolar 1:1 ratio (20 mg total content), sealed in calibrated Type I borosilicate glass cartridges.",
    howItWorks: [
      "Equimolar Precision Blending: Exact 10 mg BPC-157 paired with 10 mg TB-500 per cartridge.",
      "Solid-Phase Synthesis: Produced via solid-phase peptide synthesis (SPPS) for high structural purity.",
      "Lot Traceability: Full Certificate of Analysis lookup tied to each batch seal.",
    ],
    keyFeatures: [
      "Balanced 1:1 Equimolar Ratio (10 mg BPC-157 + 10 mg TB-500)",
      "Synthesized via Solid-Phase Peptide Synthesis (SPPS)",
      "Batch Traceable via Packaging QR Code & Device Passport",
      "Complete Starter Kit with Reusable Precision Pen Included",
    ],
  },
  "glow": {
    title: "GLOW Stack Complete Pen Set",
    subtitle: "GHK-Cu + BPC-157 + TB-500 (70 mg)",
    compoundName: "GHK-Cu + BPC-157 + TB-500 (Triple Peptide Stack)",
    ratio: "5 : 1 : 1",
    totalContent: "70 mg total peptide",
    contents: "70 mg total active compound / 1.5 mL",
    peptideClass: "Triple Peptide Precision Stack",
    sequence: "GHK-Cu (50 mg) + BPC-157 (10 mg) + TB-500 (10 mg)",
    molecularWeight: "Multi-compound calibrated matrix",
    casNumber: "Multiple batch standards (Batch COA)",
    form: "1.5 mL Borosilicate Type I Cartridge",
    storage: "2°C – 8°C Refrigerated, protect from direct light",
    accentColor: "#14b8a6",
    description:
      "The GLOW triple-peptide formulation combines GHK-Cu, BPC-157, and TB-500 in a calibrated 5:1:1 ratio (70 mg total peptide) inside sterile Type I borosilicate cartridges.",
    howItWorks: [
      "Calibrated Triple Blend: Combines 50 mg GHK-Cu, 10 mg BPC-157, and 10 mg TB-500 per 1.5 mL unit.",
      "Inert Nitrogen Purging: Protected in vacuum-sealed borosilicate glass for stability.",
      "Batch Verification: Chromatographic purity verified independently before lot release.",
    ],
    keyFeatures: [
      "Triple Multi-Target Formula (50mg GHK-Cu, 10mg BPC-157, 10mg TB-500)",
      "Aseptic Fill Under Controlled Laminar Airflow",
      "Borosilicate Type I Chamber Designed for 60-Increment Precision Metering",
      "Independent HPLC and Mass Spectrometry Verification",
    ],
  },
  "tesamorelin": {
    title: "Tesamorelin Complete Pen Set",
    subtitle: "GHRH Analogue (10 mg / 1.5 mL)",
    compoundName: "Tesamorelin (trans-3-Hexenoyl-hGHRH 1-44)",
    contents: "10 mg / 1.5 mL",
    peptideClass: "Synthetic Growth Hormone-Releasing Factor (GHRH)",
    sequence: "trans-3-Hexenoyl-[Tyr1, Ala2]-hGHRH(1-44) amide",
    molecularWeight: "≈ 5136.0 g/mol",
    casNumber: "218949-48-5",
    form: "1.5 mL Borosilicate Type I Cartridge",
    storage: "2°C – 8°C Refrigerated, protect from direct light",
    accentColor: "#06b6d4",
    description:
      "Tesamorelin is a synthetic 44-amino-acid peptide stabilized with a trans-3-hexenoyl N-terminal group, produced to high purity and verified via independent third-party HPLC and Mass Spectrometry.",
    howItWorks: [
      "N-Terminal Stabilization: Trans-3-hexenoyl cap enhances molecular structural stability.",
      "Full 44-Amino-Acid Chain: Synthesized with strict sequence fidelity verified by mass spectrometry.",
      "Sealed Cold-Chain Format: Filled into inert Type I borosilicate glass chambers under sterile airflow.",
    ],
    keyFeatures: [
      "N-Terminal Trans-3-Hexenoyl Chemical Stabilization",
      "Full 44-Amino-Acid Peptide Sequence",
      "HPLC & Mass Spectrometry Batch Documentation via Batch Reports",
      "Cold-Chain Stored and Dispatched in Temperature-Controlled Packaging",
    ],
  },
  "tirzepatide": {
    title: "Tirzepatide Complete Pen Set",
    subtitle: "Dual GIP & GLP-1 Receptor Agonist (30 mg)",
    compoundName: "Tirzepatide (LY3298176)",
    contents: "30 mg / 1.5 mL",
    peptideClass: "Dual GIP / GLP-1 Incretin Receptor Agonist",
    sequence: "39-amino-acid synthetic peptide with C20 fatty diacid moiety",
    molecularWeight: "≈ 4813.45 g/mol",
    casNumber: "2023788-19-2",
    form: "1.5 mL Borosilicate Type I Cartridge",
    storage: "2°C – 8°C Refrigerated, protect from direct light",
    accentColor: "#ec4899",
    description:
      "Tirzepatide (LY3298176) is a synthetic 39-amino-acid peptide engineered with a C20 fatty diacid side chain and packaged in calibrated borosilicate cartridges with independent batch purity documentation.",
    howItWorks: [
      "C20 Diacid Architecture: 39-residue peptide sequence stabilized with a fatty diacid moiety.",
      "Sterile Borosilicate Seal: Inert glass chamber prevents surface adsorption and oxidation.",
      "Batch Quality Control: Tested by independent HPLC and Mass Spectrometry prior to dispatch.",
    ],
    keyFeatures: [
      "39-Amino-Acid Peptide with C20 Diacid Moiety",
      "High-Purity Batch Verification & Certificate of Analysis",
      "Sealed Type I Borosilicate Glass Chamber",
      "Compatible with PEPTECH Reusable Micro-Click System",
    ],
  },
  "retatrutide": {
    title: "Retatrutide Complete Pen Set",
    subtitle: "Triple GIP / GLP-1 / Glucagon Agonist (30 mg)",
    compoundName: "Retatrutide (LY3437943)",
    contents: "30 mg / 1.5 mL",
    peptideClass: "Unimolecular Triple Incretin Receptor Agonist",
    sequence: "39-amino-acid peptide containing alpha-methyl-L-leucine and C20 diacid",
    molecularWeight: "≈ 4731.33 g/mol",
    casNumber: "2381089-83-2",
    form: "1.5 mL Borosilicate Type I Cartridge",
    storage: "2°C – 8°C Refrigerated, protect from direct light",
    accentColor: "#3b82f6",
    description:
      "Retatrutide (LY3437943) is a synthetic 39-amino-acid peptide containing alpha-methyl-L-leucine and a C20 diacid chain, prepared in high-purity borosilicate cartridges with full batch traceability.",
    howItWorks: [
      "Triple-Pathway Sequence: Precision-synthesized 39-residue sequence with fatty diacid acylation.",
      "Cold-Chain Stability: Shipped with insulated protection and clear storage guidelines.",
      "Cryptographic Batch Verification: Packaging QR verifies authenticity and batch COA status.",
    ],
    keyFeatures: [
      "High-Purity 39-Residue Precision Peptide",
      "Precision-Engineered Backbone with Fatty Diacid Acylation",
      "HPLC & Mass Spectrometry Batch Documentation via Batch Reports",
      "Hermetically Sealed Borosilicate Glass Chamber",
    ],
  },
  "melanotan-2": {
    title: "Melanotan II Complete Pen Set",
    subtitle: "Synthetic Melanocortin Agonist (10 mg)",
    compoundName: "Melanotan II (MT-2 / MT-II)",
    contents: "10 mg / 1.5 mL",
    peptideClass: "Cyclic Heptapeptide Melanocortin Receptor Agonist",
    sequence: "Ac-Nle-cyclo[Asp-His-D-Phe-Arg-Trp-Lys]-NH2",
    molecularWeight: "≈ 1024.18 g/mol",
    casNumber: "121062-08-6",
    form: "1.5 mL Borosilicate Type I Cartridge",
    storage: "2°C – 8°C Refrigerated, protect from direct light",
    accentColor: "#f97316",
    description:
      "Melanotan II (MT-2) is a synthetic cyclic lactam heptapeptide prepared to verified high purity and sealed in sterile Type I borosilicate glass containers with batch COA tracking.",
    howItWorks: [
      "Cyclic Lactam Architecture: Structurally rigid heptapeptide ring engineered for high stability.",
      "Inert Nitrogen Fill: Prepared and sealed under dry nitrogen atmosphere.",
      "Independent Purity Testing: Verified via HPLC & Mass Spectrometry.",
    ],
    keyFeatures: [
      "Cyclic Lactam Bridge Providing High Structural Stability",
      "Calibrated 10 mg Strength in 1.5 mL Precision Cartridge",
      "Filled under Controlled Laminar Airflow Conditions",
      "Batch-Specific Chromatographic Purity Certificate",
    ],
  },
  "pt-141": {
    title: "PT-141 Complete Pen Set",
    subtitle: "Selective MC3R/MC4R Agonist (10 mg)",
    compoundName: "PT-141 (Bremelanotide)",
    contents: "10 mg / 1.5 mL",
    peptideClass: "Cyclic Melanocortin Receptor Agonist",
    sequence: "Ac-Nle-cyclo[Asp-His-D-Phe-Arg-Trp-Lys]-OH",
    molecularWeight: "≈ 1025.18 g/mol",
    casNumber: "189745-66-9",
    form: "1.5 mL Borosilicate Type I Cartridge",
    storage: "2°C – 8°C Refrigerated, protect from direct light",
    accentColor: "#d946ef",
    description:
      "PT-141 (Bremelanotide) is a synthetic cyclic heptapeptide featuring a free C-terminal carboxylate group, supplied in hermetically sealed Type I borosilicate glass containers.",
    howItWorks: [
      "Cyclic Heptapeptide Structure: Distinct free C-terminal carboxylate peptide sequence.",
      "Precision Cartridge Format: Pre-filled 1.5 mL sealed Type I borosilicate container.",
      "COA Traceability: Independently verified batch purity documentation.",
    ],
    keyFeatures: [
      "Free C-Terminal Carboxyl Group Structure",
      "Calibrated 10 mg Strength for Precision Repeatability",
      "Packaged in Type I Borosilicate Glass Cartridges",
      "Complete Authentication Passport with Packaging QR Verification",
    ],
  },
  "mots-c": {
    title: "MOTS-c Complete Pen Set",
    subtitle: "Mitochondrial-Derived Peptide (32 mg)",
    compoundName: "MOTS-c (Mitochondrial ORF of the 12S rRNA Type-c)",
    contents: "32 mg / 1.5 mL",
    peptideClass: "Mitochondrial-Derived Peptide (MDP)",
    sequence: "Met-Arg-Trp-Gln-Glu-Met-Gly-Tyr-Ile-Phe-Tyr-Pro-Arg-Lys-Leu-Arg",
    molecularWeight: "≈ 2174.62 g/mol",
    casNumber: "1627580-64-6",
    totalContent: "32 mg active peptide",
    form: "1.5 mL Borosilicate Type I Cartridge",
    storage: "2°C – 8°C Refrigerated, protect from direct light",
    accentColor: "#10b981",
    description:
      "MOTS-c is a 16-amino-acid peptide synthesized to high structural purity and calibrated to 32 mg per 1.5 mL borosilicate cartridge with full batch traceability.",
    howItWorks: [
      "16-Amino-Acid Sequence: Full native-length synthetic peptide verified by mass spectrometry.",
      "High-Concentration Format: 32 mg calibrated fill in 1.5 mL borosilicate chamber.",
      "Controlled Cold-Chain: Shipped with insulated protection and batch passport verification.",
    ],
    keyFeatures: [
      "Native 16-Residue Sequence Fidelity",
      "32 mg Precision Strength in Sealed Type I Glass",
      "HPLC & Mass Spectrometry Batch Traceability",
      "Refrigerated Cold-Chain Storage Standard",
    ],
  },
  "nad-plus": {
    title: "NAD+ Complete Pen Set",
    subtitle: "Nicotinamide Adenine Dinucleotide (500 mg)",
    compoundName: "Nicotinamide Adenine Dinucleotide (NAD+)",
    contents: "500 mg / 1.5 mL",
    peptideClass: "Cellular Dinucleotide Coenzyme",
    sequence: "Adenine-ribose-phosphate-phosphate-ribose-nicotinamide",
    molecularWeight: "≈ 663.43 g/mol",
    casNumber: "53-84-9",
    totalContent: "500 mg active coenzyme",
    form: "1.5 mL Borosilicate Type I Cartridge",
    storage: "2°C – 8°C Refrigerated, protect from direct light",
    accentColor: "#6366f1",
    description:
      "Nicotinamide Adenine Dinucleotide (NAD+) is a pyridine dinucleotide coenzyme supplied in a high-potency 500 mg formulation inside hermetically sealed Type I borosilicate glass cartridges.",
    howItWorks: [
      "High-Potency Formulation: Standardized 500 mg / 1.5 mL buffered preparation.",
      "Oxidation Protection: Sealed under dry nitrogen to maintain chemical integrity.",
      "Cold-Chain Packaging: Stored refrigerated and shipped in insulated protective cartons.",
    ],
    keyFeatures: [
      "High Potency 500 mg Formulation in Stable Solution",
      "Verified Purity via Third-Party Batch Certificates",
      "Inert Borosilicate Glass Type I Chamber",
      "Supplied in Calibrated PEPTECH Cartridge System",
    ],
  },
}

/**
 * Helper to retrieve chemical profile by handle or compound name
 */
export function getChemicalProfile(slugOrHandle: string): ChemicalProfile | null {
  if (!slugOrHandle) return null
  const clean = slugOrHandle
    .toLowerCase()
    .replace(/^pen-system-/, "")
    .replace(/-pen-set$/, "")
    .replace(/-cartridge$/, "")
    .replace(/-vial$/, "")
    .trim()

  if (CHEMICAL_PROFILES[clean]) return CHEMICAL_PROFILES[clean]

  // Fuzzy match
  for (const [key, profile] of Object.entries(CHEMICAL_PROFILES)) {
    if (clean.includes(key) || key.includes(clean)) {
      return profile
    }
  }

  return null
}
