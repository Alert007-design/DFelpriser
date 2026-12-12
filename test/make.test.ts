import { afterEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { KLAVIYO_FRA, klaviyoKlient, overfoerEn, postnummerTilKlaviyo, sletIKlaviyo } from "@/lib/klaviyo";
import { MAKE_URL } from "@/lib/make";
import { skiftPostnummer, slet } from "@/lib/tilmelding";
import { skiftToken, sletToken } from "@/lib/tokens";
import { indsaetTilmeldt, nyDb } from "./hjaelp";

const sov = async () => {};
const EFTER = new Date(KLAVIYO_FRA.getTime() + 60 * 60 * 1000);

afterEach(() => {
  for (const k of ["MAKE_API_USER", "MAKE_API_KEY", "MAKE_LIST_ID", "KLAVIYO_API_KEY", "KLAVIYO_LIST_ID"]) delete process.env[k];
});

function medMake() {
  process.env.MAKE_API_USER = "123";
  process.env.MAKE_API_KEY = "hemmelignoegle";
  process.env.MAKE_LIST_ID = "13739";
}

interface Kald {
  url: string;
  body: unknown;
  headers: Record<string, string>;
}

/** Falsk Make. `person` er svaret på by_email (undefined = 404). `status` gælder alle andre kald. */
function falskMake(o: { person?: unknown; status?: number } = {}) {
  const kald: Kald[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const k = { url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: init?.headers as Record<string, string> };
    kald.push(k);
    if (k.url.endsWith("/subscribers/by_email")) {
      return o.person === undefined ? new Response("{}", { status: 404 }) : Response.json(o.person);
    }
    return new Response("{}", { status: o.status ?? 200 });
  }) as typeof fetch;
  return { f, kald };
}

async function person(db: Db, email: string, o: { fornavn?: string; efternavn?: string; overfoert?: boolean } = {}) {
  const id = await indsaetTilmeldt(db, { email, postnummer: "2100", omraade: "DK2", fornavn: o.fornavn, efternavn: o.efternavn });
  await db.query(`update samtykker set givet = $2 where tilmeldt_id = $1`, [id, EFTER.toISOString()]);
  if (o.overfoert) await db.query(`update tilmeldte set klaviyo_overfoert = now() where id = $1`, [id]);
  return id;
}

const LISTE = `${MAKE_URL}/subscribers?subscriber_list_id[]=13739`;

describe("Make: overførsel ved bekræftelse", () => {
  it("slår op, opdaterer felter uden status og tilmelder med status=active og kilden dfpriser.dk/el", async () => {
    const db = await nyDb();
    const id = await person(db, "Anne@X.dk", { fornavn: "Anne", efternavn: "Hansen" });
    medMake();
    const { f, kald } = falskMake();
    expect(await overfoerEn(db, id, { klient: klaviyoKlient(f), sov })).toBe("overfoert");

    expect(kald.map((k) => k.url)).toEqual([`${MAKE_URL}/subscribers/by_email`, `${LISTE}&tag=merge`, `${LISTE}&status=active&tag=merge`]);
    expect(kald[0].body).toEqual({ email: "anne@x.dk" });
    expect(kald[1].body).toEqual({ email: "anne@x.dk", firstname: "Anne", lastname: "Hansen", zip: "2100", EXTRA7: ["EL priser"] });
    expect(kald[2].body).toEqual({ email: "anne@x.dk", EXTRA6: "dfpriser.dk/el" });
    expect(kald[2].headers.Authorization).toBe(`Basic ${Buffer.from("123:hemmelignoegle").toString("base64")}`);
    const [r] = await db.query<{ klaviyo_overfoert: unknown }>(`select klaviyo_overfoert from tilmeldte where id = $1`, [id]);
    expect(r.klaviyo_overfoert).not.toBeNull();
  });

  it("bevarer Benzin priser og sender ikke navn, når det mangler", async () => {
    const db = await nyDb();
    const id = await person(db, "b@x.dk");
    medMake();
    const { f, kald } = falskMake({ person: { email: "b@x.dk", EXTRA7: ["Benzin priser"] } });
    expect(await overfoerEn(db, id, { klient: klaviyoKlient(f), sov })).toBe("overfoert");
    expect(kald[1].body).toEqual({ email: "b@x.dk", zip: "2100", EXTRA7: ["Benzin priser", "EL priser"] });
  });

  it("en fejl fra Make markeres, og nøglen står ikke i loggen", async () => {
    const db = await nyDb();
    const id = await person(db, "c@x.dk");
    medMake();
    const { f } = falskMake({ status: 500 });
    const log: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => log.push(a.map(String).join(" "));
    try {
      expect(await overfoerEn(db, id, { klient: klaviyoKlient(f), sov, pauser: [] })).toBe("fejlet");
    } finally {
      console.error = orig;
    }
    expect(log.join("\n")).not.toContain("hemmelignoegle");
    expect(log.join("\n")).not.toContain("c@x.dk");
  });
});

describe("Make: skift af postnummer", () => {
  it("sender kun postnummeret uden status, når personen findes", async () => {
    const db = await nyDb();
    const id = await person(db, "d@x.dk", { overfoert: true });
    medMake();
    const { f, kald } = falskMake({ person: { EXTRA7: ["EL priser"] } });
    expect(await skiftPostnummer(db, skiftToken(id), "8000", (p) => postnummerTilKlaviyo(p, { klient: klaviyoKlient(f), sov }))).toBe("ok");
    expect(kald.map((k) => k.url)).toEqual([`${MAKE_URL}/subscribers/by_email`, `${LISTE}&tag=merge`]);
    expect(kald[1].body).toEqual({ email: "d@x.dk", zip: "8000" });
  });

  it("opretter ikke personen, hvis den ikke findes i Make", async () => {
    const db = await nyDb();
    const id = await person(db, "e@x.dk", { overfoert: true });
    medMake();
    const { f, kald } = falskMake();
    expect(await skiftPostnummer(db, skiftToken(id), "8000", (p) => postnummerTilKlaviyo(p, { klient: klaviyoKlient(f), sov }))).toBe("ok");
    expect(kald).toHaveLength(1);
  });
});

describe("Make: sletning", () => {
  it("kun EL priser: personen fjernes fra listen med bulkremove", async () => {
    const db = await nyDb();
    const id = await person(db, "f@x.dk", { overfoert: true });
    medMake();
    const { f, kald } = falskMake({ person: { EXTRA7: ["EL priser"] } });
    expect(await slet(db, sletToken(id), (p) => sletIKlaviyo(p, { klient: klaviyoKlient(f), sov }))).toBe("ok");
    const ud = kald.find((k) => k.url.includes("bulkremove"))!;
    expect(ud.url).toBe(`${MAKE_URL}/subscribers/bulkremove?subscriber_list_id[]=13739`);
    expect(ud.body).toEqual([{ email: "f@x.dk" }]);
    // Ingen kald med status=active ved sletning.
    expect(kald.some((k) => k.url.includes("status=active"))).toBe(false);
  });

  it("også Benzin priser: Pris emne sættes til Benzin priser alene, og personen bliver på listen", async () => {
    const db = await nyDb();
    const id = await person(db, "g@x.dk", { overfoert: true });
    medMake();
    const { f, kald } = falskMake({ person: { EXTRA7: ["Benzin priser", "EL priser"] } });
    expect(await slet(db, sletToken(id), (p) => sletIKlaviyo(p, { klient: klaviyoKlient(f), sov }))).toBe("ok");
    expect(kald.some((k) => k.url.includes("bulkremove"))).toBe(false);
    const opd = kald.find((k) => k.url === `${LISTE}&tag=merge`)!;
    expect(opd.body).toEqual({ email: "g@x.dk", EXTRA7: ["Benzin priser"] });
  });

  it("findes personen ikke i Make, sker der intet", async () => {
    const db = await nyDb();
    const id = await person(db, "h@x.dk", { overfoert: true });
    medMake();
    const { f, kald } = falskMake();
    expect(await slet(db, sletToken(id), (p) => sletIKlaviyo(p, { klient: klaviyoKlient(f), sov }))).toBe("ok");
    expect(kald).toHaveLength(1);
  });
});
