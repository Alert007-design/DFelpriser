/**
 * Forbindelsen til Dansk Folkepartis nyhedsbrevssystem i Make (fra december 2026, afløser Klaviyo).
 *
 * Slået fra, medmindre alle fem værdier er sat: MAKE_API_URL, MAKE_BRUGER_ID, MAKE_API_KEY, MAKE_LIST_ID og
 * MAKE_KILDEFELT. Nøglen står aldrig i koden, i logs eller i fejlbeskeder, og e-mailadressen logges aldrig.
 * Kaldets format samles i makeIndhold(), så det kan rettes til efter DF's oplysninger uden at røre resten.
 */

const STI = "/api/public/v2/subscribers";
const TIMEOUT_MS = 8_000;

export interface MakeKonfig {
  url: string;
  bruger: string;
  noegle: string;
  liste: string;
  kildefelt: string;
}

export interface MakeTilmelding {
  email: string;
  fornavn?: string | null;
  efternavn?: string | null;
  postnummer?: string | null;
  kilde: string;
  prisEmne?: string[];
}

export class MakeFejl extends Error {
  constructor(
    besked: string,
    readonly status?: number,
  ) {
    super(besked);
  }
}

const env = (navn: string) => (process.env[navn] ?? "").trim();

/** Indstillingerne, hvis alle fem er sat; ellers null (Make slået fra). */
export function makeKonfig(): MakeKonfig | null {
  const k = {
    url: env("MAKE_API_URL").replace(/\/+$/, ""),
    bruger: env("MAKE_BRUGER_ID"),
    noegle: env("MAKE_API_KEY"),
    liste: env("MAKE_LIST_ID"),
    kildefelt: env("MAKE_KILDEFELT"),
  };
  return Object.values(k).every(Boolean) ? k : null;
}

/** Indholdet af kaldet. Felter uden værdi sendes ikke, så de ikke overskriver noget hos DF. */
export function makeIndhold(k: MakeKonfig, t: MakeTilmelding): Record<string, unknown> {
  const b: Record<string, unknown> = { email: t.email, list_id: k.liste, [k.kildefelt]: t.kilde };
  const fornavn = (t.fornavn ?? "").trim();
  const efternavn = (t.efternavn ?? "").trim();
  const zip = (t.postnummer ?? "").trim();
  if (fornavn) b.firstname = fornavn;
  if (efternavn) b.lastname = efternavn;
  if (zip) b.zip = zip;
  if (t.prisEmne && t.prisEmne.length > 0) b["Pris emne"] = t.prisEmne;
  return b;
}

/** Opretter eller opdaterer personen på DF's liste i Make. Kaster MakeFejl ved fejl. */
export async function makeTilmeld(k: MakeKonfig, t: MakeTilmelding, fetchFn: typeof fetch = fetch): Promise<void> {
  const svar = await fetchFn(`${k.url}${STI}`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${k.bruger}:${k.noegle}`).toString("base64")}`,
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify(makeIndhold(k, t)),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // Svarlegemet tages ikke med i fejlen: det kan indeholde e-mailadressen.
  if (!svar.ok) throw new MakeFejl(`Make ${STI} svarede HTTP ${svar.status}`, svar.status);
}
