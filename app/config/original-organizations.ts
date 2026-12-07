type OriginalOrganization = {
  slug: string;
  legalName: string;
  aliases: readonly string[];
  country?: string;
  registration?: string;
};

// Names and references recovered from the Original public catalogue.
// These are draft values. GLOBAL registration and publication have their own approvals.
const records: Record<string, OriginalOrganization> = {
  alislah: {
    slug: "alislah",
    legalName: "AL ISLAH INTERNATIONAL",
    aliases: [],
    country: "BD",
    registration: "RL-1628",
  },
  srp: {
    slug: "srp",
    legalName: "S.R.P. International Ltd.",
    aliases: ["SRP INTERNATIONAL"],
    country: "BD",
    registration: "RL-33",
  },
  thawabet: {
    slug: "thawabet",
    legalName: "Thawabet Recruiting Agency",
    aliases: [],
    country: "BD",
    registration: "RL-1439",
  },
  mahmuda: {
    slug: "mahmuda",
    legalName: "Mahmuda Global",
    aliases: [],
  },
  ayman: {
    slug: "ayman",
    legalName: "AYMAN TOURS & TRAVELS",
    aliases: ["FLY AYMAN", "FLYAYMAN"],
  },
};

export function originalOrganization(slug: string | null | undefined) {
  return slug && Object.hasOwn(records, slug) ? records[slug] : undefined;
}
