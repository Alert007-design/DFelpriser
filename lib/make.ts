import type { KlaviyoKlient } from "./klaviyo";

/**
 * Overførsel til Dansk Folkepartis nyhedsbrevssystem Make (Subscribers API), som afløser Klaviyo (aftalt med
 * Kristian Krogh Bang 12/12-2026). Elpris-tjenesten bruger samme liste som dfpriser.dk (benzin).
 *
 * Slået til, når MAKE_API_USER, MAKE_API_KEY og MAKE_LIST_ID alle er sat. Nøglen giver adgang til alle DF's kontakter
 * og må kun bruges fra serveren; den står aldrig i koden, i logs eller i fejlbeskeder. E-mailadressen logges aldrig.
 *
 * Grænsefladen er den samme som Klaviyo-klientens, så resten af koden er uændret. Profilens id er e-mailadressen.
 * status=active sendes kun i abonner (ny tilmelding med samtykke); alle andre kald sendes uden status, så en
 * afmelding bevares. Make kan ikke fjerne enkelte felter: ved sletning tages personen af listen med bulkremove.
 */

export const MAKE_URL = "https://subscribers.dialogapi.no/api/public/v2";
/** Kristians testliste. Testruten virker kun mod den. */
export const MAKE_TESTLISTE = "13739";
const TIMEOUT_MS = 8_000;
const KILDE = "dfpriser.dk/el";

export class MakeFejl extends Error {
  constructor(
    besked: string,
    readonly status?: number,
  ) {
    super(besked);
  }
}

export interface MakeKonfig {
  bruger: string;
  noegle: string;
  liste: string;
}

const env = (navn: string) => (process.env[navn] ?? "").trim();

export function makeKonfig(): MakeKonfig | null {
  const bruger = env("MAKE_API_USER");
  const noegle = env("MAKE_API_KEY");
  const liste = env("MAKE_LIST_ID");
  return bruger && noegle && liste ? { bruger, noegle, liste } : null;
}

/** Små bogstaver og ingen mellemrum, som Make kræver. */
export function rensEmail(email: string): string {
  return email.trim().toLowerCase().replace(/\s+/g, "");
}

/** Fjerner tomme felter. Make skal ikke have tomme felter. */
export function udenTomme(body: Record<string, unknown>): Record<string, unknown> {
  const ud: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (v === undefined || v === null) continue;
    if (typeof v === "string" && v.trim() === "") continue;
    if (Array.isArray(v) && v.length === 0) continue;
    ud[k] = typeof v === "string" ? v.trim() : v;
  }
  return ud;
}

/** Finder et felt i svaret fra by_email, uanset om Make lægger det øverst eller i et underobjekt. */
export function feltVaerdi(obj: unknown, felt: string, dybde = 0): unknown {
  if (!obj || typeof obj !== "object" || dybde > 4) return undefined;
  const o = obj as Record<string, unknown>;
  if (felt in o) return o[felt];
  for (const v of Object.values(o)) {
    const fundet = feltVaerdi(v, felt, dybde + 1);
    if (fundet !== undefined) return fundet;
  }
  return undefined;
}

function somListe(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String).filter(Boolean);
  if (typeof v === "string" && v.trim()) return [v.trim()];
  return [];
}

export interface MakeHttp {
  gem(body: Record<string, unknown>, o?: { aktiv?: boolean }): Promise<void>;
  find(email: string): Promise<unknown | null>;
  fjernFraListe(email: string): Promise<void>;
}

export function makeHttp(k: MakeKonfig, fetchFn: typeof fetch = fetch): MakeHttp {
  const auth = `Basic ${Buffer.from(`${k.bruger}:${k.noegle}`).toString("base64")}`;
  const liste = encodeURIComponent(k.liste);
  const post = (sti: string, body: unknown) =>
    fetchFn(`${MAKE_URL}${sti}`, {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  // Svarlegemet tages ikke med i fejlen: det kan indeholde e-mailadressen.
  const fejl = (sti: string, s: number) => new MakeFejl(`Make ${sti.split("?")[0]} svarede HTTP ${s}`, s);

  return {
    async gem(body, o) {
      const sti = `/subscribers?subscriber_list_id[]=${liste}${o?.aktiv ? "&status=active" : ""}&tag=merge`;
      const svar = await post(sti, body);
      if (!svar.ok) throw fejl(sti, svar.status);
    },
    async find(email) {
      const sti = "/subscribers/by_email";
      const svar = await post(sti, { email: rensEmail(email) });
      if (svar.status === 404) return null;
      if (!svar.ok) throw fejl(sti, svar.status);
      const tekst = await svar.text();
      return tekst ? JSON.parse(tekst) : {};
    },
    async fjernFraListe(email) {
      const sti = `/subscribers/bulkremove?subscriber_list_id[]=${liste}`;
      const svar = await post(sti, [{ email: rensEmail(email) }]);
      if (!svar.ok) throw fejl(sti, svar.status);
    },
  };
}

/** Make-klienten med Klaviyo-klientens grænseflade, eller null hvis Make ikke er sat op. */
export function makeKlient(fetchFn: typeof fetch = fetch): KlaviyoKlient | null {
  const k = makeKonfig();
  if (!k) return null;
  const http = makeHttp(k, fetchFn);

  return {
    async hentProfil(email) {
      const p = await http.find(email);
      return p === null ? null : { id: rensEmail(email), prisEmne: somListe(feltVaerdi(p, "EXTRA7")) };
    },
    async importer({ email, postnummer, prisEmne, navn }) {
      const e = rensEmail(email);
      // Uden Pris emne er det en opdatering (skift af postnummer). Opdateringskaldet opretter personen, hvis den
      // ikke findes; derfor tjekkes det først.
      if (!prisEmne && (await http.find(e)) === null) return;
      await http.gem(udenTomme({ email: e, firstname: navn?.fornavn, lastname: navn?.efternavn, zip: postnummer, EXTRA7: prisEmne }));
    },
    async abonner(email) {
      await http.gem({ email: rensEmail(email), EXTRA6: KILDE }, { aktiv: true });
    },
    async saetPrisEmne(id, prisEmne) {
      await http.gem({ email: rensEmail(id), EXTRA7: prisEmne });
    },
    async fjernFelter() {
      // Make har ingen måde at tømme enkelte felter på. Personen tages i stedet af listen (fjernFraListe).
    },
    async fjernFraListe(id) {
      await http.fjernFraListe(id);
    },
  };
}
