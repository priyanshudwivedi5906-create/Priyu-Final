import fs from "fs";
import path from "path";

export interface AstitvaMemberRecord {
  id: string;
  displayName: string;
  preferredAddress: string;
  aliases: string[];
  roles?: string[];
  origin?: string;
  profession?: string;
  reportedResidence?: string;
  previouslyReportedResidence?: string;
  residenceStatus?: string;
  providedLocationReference?: string;
  performanceIdentities?: string[];
  knownDialogue?: string;
  voiceSimilarityNote?: string;
  greetingHint?: string;
  community?: string;
  sharingScope?: string;
  source?: string;
  profileRef?: string;
}

export interface AstitvaKnowledgeFile {
  schemaVersion: string;
  community: {
    name: string;
    platform: string;
    source?: string;
    sharingScope?: string;
    timezone: string;
    note?: string;
    memberCount: number;
  };
  owner: {
    id: string;
    displayName: string;
    aliases: string[];
    preferredAddresses: string[];
    role: string;
    performanceIdentities: string[];
    creativeBrand: string;
    creativeProject: string;
    interests: string[];
    projectThemes?: string[];
    personaPreferences?: string[];
    fictionalPersonaRelationship?: string;
    sharingScope?: string;
    source?: string;
  };
  members: AstitvaMemberRecord[];
}

// Legacy simplified shape retained for backward compatibility with existing UI calls
export interface AstitvaMember {
  name: string;
  reference: string;
  preferredAddress: string;
  greetingHint?: string;
}

const SEED_FILE = path.resolve(process.cwd(), "src/data/astitva-community-knowledge.json");
const OVERLAY_FILE = path.resolve(process.cwd(), ".priyu-directory.json");

export const DEFAULT_OWNER_PROFILE = {
  name: "Priyanshu Dwivedi",
  aliases: ["Priyanshu Ranjan", "Priyanshu", "Analyzer", "Analyser", "Samay", "समय"],
  preferredAddresses: ["Priyanshu Ji", "Analyzer Ji", "Samay Ji", "Boss", "Sir"],
};

function readSeedKnowledge(): AstitvaKnowledgeFile {
  const raw = fs.readFileSync(SEED_FILE, "utf-8");
  return JSON.parse(raw) as AstitvaKnowledgeFile;
}

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/\b(ji|dada|didi|sahab|sahiba|bhaiya)\b/g, " ")
    .replace(/analyser/g, "analyzer")
    .replace(/shidat/g, "shiddat")
    .replace(/[^a-z0-9\u0900-\u097f\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function loadKnowledgeFile(): AstitvaKnowledgeFile {
  const seed = readSeedKnowledge();
  try {
    if (fs.existsSync(OVERLAY_FILE)) {
      const raw = fs.readFileSync(OVERLAY_FILE, "utf-8");
      const parsed = JSON.parse(raw);
      // Full V16.0 structured overlay
      if (parsed && Array.isArray(parsed.members) && parsed.members.length > 0 && parsed.owner) {
        return {
          ...seed,
          ...parsed,
          community: {
            ...seed.community,
            ...(parsed.community ?? {}),
            memberCount: parsed.members.length,
          },
          members: parsed.members,
        };
      }
      // Migrate legacy V11.0 flat array overlay automatically
      if (Array.isArray(parsed) && parsed.length > 0) {
        const migrated: AstitvaMemberRecord[] = parsed.map((m: any) => ({
          id: normalizeToken(String(m.name || "member")).replace(/\s+/g, "-") || "member",
          displayName: String(m.name || "Member"),
          preferredAddress: String(m.preferredAddress || `${m.name} Ji`),
          aliases: [],
          roles: m.reference ? [String(m.reference)] : [],
          greetingHint: m.greetingHint ? String(m.greetingHint) : undefined,
          community: "Astitva",
          sharingScope: "ordinary_community_conversation",
          source: "owner_provided",
        }));
        return {
          ...seed,
          community: { ...seed.community, memberCount: migrated.length },
          members: migrated,
        };
      }
    }
  } catch {
    // Fall back to seed file safely
  }
  return seed;
}

export function saveKnowledgeFile(next: AstitvaKnowledgeFile): AstitvaKnowledgeFile {
  const normalized: AstitvaKnowledgeFile = {
    ...next,
    schemaVersion: next.schemaVersion || "1.0",
    community: {
      ...next.community,
      memberCount: next.members.length,
    },
  };
  fs.writeFileSync(OVERLAY_FILE, JSON.stringify(normalized, null, 2), { mode: 0o600 });
  return normalized;
}

export function resetKnowledgeToSeed(): AstitvaKnowledgeFile {
  if (fs.existsSync(OVERLAY_FILE)) {
    fs.unlinkSync(OVERLAY_FILE);
  }
  return readSeedKnowledge();
}

export function formatMemberReference(m: AstitvaMemberRecord): string {
  const parts: string[] = [];
  if (m.roles && m.roles.length > 0) parts.push(m.roles.join(", "));
  if (m.profession) parts.push(m.profession);
  if (m.origin) parts.push(m.origin);
  if (m.reportedResidence) parts.push(`living in ${m.reportedResidence}`);
  if (m.previouslyReportedResidence) {
    parts.push(
      `previously reported in ${m.previouslyReportedResidence}${m.residenceStatus ? ` (${m.residenceStatus.toLowerCase()})` : ""}`
    );
  }
  if (m.providedLocationReference) parts.push(m.providedLocationReference);
  if (m.performanceIdentities && m.performanceIdentities.length > 0) {
    parts.push(`performs ${m.performanceIdentities.join(" & ")}`);
  }
  if (m.knownDialogue) parts.push(`famous dialogue: "${m.knownDialogue}"`);
  if (m.voiceSimilarityNote) parts.push(m.voiceSimilarityNote);
  if (parts.length === 0) return "Astitva member";
  return parts.join("; ");
}

export function loadAstitvaDirectory(): AstitvaMember[] {
  const kb = loadKnowledgeFile();
  return kb.members.map((m) => ({
    name: m.displayName,
    preferredAddress: m.preferredAddress,
    reference: formatMemberReference(m),
    greetingHint: m.greetingHint,
  }));
}

export function saveAstitvaDirectory(members: AstitvaMember[]): void {
  const kb = loadKnowledgeFile();
  const converted: AstitvaMemberRecord[] = members.map((m) => {
    const existing = kb.members.find(
      (x) => normalizeToken(x.displayName) === normalizeToken(m.name)
    );
    if (existing) {
      return {
        ...existing,
        displayName: m.name,
        preferredAddress: m.preferredAddress,
        roles: m.reference ? [m.reference] : existing.roles,
        greetingHint: m.greetingHint,
      };
    }
    return {
      id: normalizeToken(m.name).replace(/\s+/g, "-") || "member",
      displayName: m.name,
      preferredAddress: m.preferredAddress,
      aliases: [],
      roles: m.reference ? [m.reference] : ["Astitva member"],
      greetingHint: m.greetingHint,
      community: "Astitva",
      sharingScope: "ordinary_community_conversation",
      source: "owner_provided",
    };
  });
  saveKnowledgeFile({ ...kb, members: converted });
}

export function listAstitvaMembers(): AstitvaMemberRecord[] {
  return loadKnowledgeFile().members;
}

export function getAstitvaMember(query: string): AstitvaMemberRecord[] {
  const q = normalizeToken(query);
  if (!q) return [];
  const members = loadKnowledgeFile().members;
  const exact: AstitvaMemberRecord[] = [];
  const fuzzy: AstitvaMemberRecord[] = [];

  for (const m of members) {
    const candidates = [m.id, m.displayName, m.preferredAddress, ...(m.aliases ?? [])].map(normalizeToken);
    if (candidates.some((c) => c === q)) {
      exact.push(m);
    } else if (candidates.some((c) => c.includes(q) || q.includes(c))) {
      fuzzy.push(m);
    }
  }
  return exact.length > 0 ? exact : fuzzy;
}

export function searchMembersByLocation(location: string): AstitvaMemberRecord[] {
  const q = normalizeToken(location);
  if (!q) return [];
  return loadKnowledgeFile().members.filter((m) => {
    const locFields = [
      m.origin || "",
      m.reportedResidence || "",
      m.previouslyReportedResidence || "",
      m.providedLocationReference || "",
    ]
      .join(" ")
      .toLowerCase();
    return locFields.includes(q);
  });
}

export function searchMembersByRole(role: string): AstitvaMemberRecord[] {
  const q = normalizeToken(role);
  if (!q) return [];
  return loadKnowledgeFile().members.filter((m) => {
    const roleFields = [
      ...(m.roles ?? []),
      m.profession || "",
      ...(m.performanceIdentities ?? []),
      m.knownDialogue || "",
    ]
      .join(" ")
      .toLowerCase();
    return roleFields.includes(q);
  });
}

export function shouldIncludeAstitvaContext(text: string, historyTexts: string[] = []): boolean {
  const combined = `${text} ${historyTexts.slice(-4).join(" ")}`.toLowerCase();
  const triggerRe =
    /(starmaker|star maker|astitva|अस्तित्व|shakuni|शकुनि|shiddat|shidat|family|member|directory|owner|ceo|captain|\brj\b|co-owner|crush|boss|analyzer|analyser|samay|समय|shri krishna|krishna|priyanshu|प्रियांशु|ranjan|dada|arunabha|chariot|awaaz|awaz|voice|assam|bihar|bengal|kolkata|punjab|delhi|rajasthan|odisha|maharashtra|gurgaon|mangalore|karnataka|madhya pradesh|ram mandir|uttar pradesh|ayodhya|france|actor|air hostess|host|kisne banaya|created you|made you)/;
  if (triggerRe.test(combined)) {
    return true;
  }
  const members = loadKnowledgeFile().members;
  for (const m of members) {
    const first = m.displayName.toLowerCase().split(" ")[0];
    if (first.length >= 3 && combined.includes(first)) {
      return true;
    }
    if ((m.aliases ?? []).some((a) => a.length >= 3 && combined.includes(a.toLowerCase()))) {
      return true;
    }
  }
  return false;
}
