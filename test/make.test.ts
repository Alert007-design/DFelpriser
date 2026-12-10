import { afterEach, describe, expect, it } from "vitest";
import { makeKonfig } from "@/lib/make";
import { EL_PRISER, KLAVIYO_FRA, nyhedsKlient, overfoerEn, postnummerTilKlaviyo, sletIKlaviyo } from "@/lib/klaviyo";
import { indsaetTilmeldt, nyDb } from "./hjaelp";

const MAKE = ["MAKE_API_URL", "MAKE_BRUGER_ID", "MAKE_API_KEY", "MAKE_LIST_ID", "MAKE_KILDEFELT"];
const sov = async () => {};
const EFTER = new Date(KLAVIYO_FRA.getTime() + 60 * 60 * 1000);

afterEach(() => {
  for (const k of [...MAKE, "KLAVIYO_API_KEY", "KLAVIYO_LIST_ID"]) delete process.env[k];
});

function medMake() {
  process.env.MAKE_API_URL = "https://make.example";
  process.env.MAKE_BRUGER_ID = "bruger7";
  process.env.MAKE_API_KEY = "hemmelig-make-noegle";
  process.env.MAKE_LIST_ID = "L99";
  process.env.MAKE_KILDEFELT = "kilde";
}

interface Kald {
  url: string;
  metode: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

function falskFetch(status = 200) {
  const kald: Kald[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    kald.push({
      url: String(url),
      metode: init?.method ?? "GET",
      headers: init?.headers as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : {},
    });
    return new Response("{}", { status });
  }) as typeof fetch;
  return { f, kald };
}

describe("Make på el-siden", () => {
  it("er slukket, indtil alle fem værdier er sat", () => {
    expect(makeKonfig()).toBeNull();
    medMake();
    delete process.env.MAKE_KILDEFELT;
    expect(makeKonfig()).toBeNull();
  });

  it("bruger Make frem for Klaviyo, når begge er sat op", () => {
    process.env.KLAVIYO_API_KEY = "k";
    process.env.KLAVIYO_LIST_ID = "l";
    expect(nyhedsKlient()).not.toBeNull();
    medMake();
    const { f, kald } = falskFetch();
    return nyhedsKlient(f)!
      .importer({ email: "a@x.dk", postnummer: "2100" })
      .then(() => expect(kald.map((k) => k.url)).toEqual(["https://make.example/api/public/v2/subscribers"]));
  });

  it("en bekræftelse sender e-mail, navn, postnummer, kilde og Pris emne = EL priser i ét kald", async () => {
    medMake();
    const db = await nyDb();
    const id = await indsaetTilmeldt(db, { email: "a@x.dk", postnummer: "2100", fornavn: "Anne", efternavn: "Hansen" });
    await db.query(`update samtykker set givet = $2 where tilmeldt_id = $1`, [id, EFTER.toISOString()]);
    const { f, kald } = falskFetch();
    expect(await overfoerEn(db, id, { klient: nyhedsKlient(f), sov }, EFTER)).toBe("overfoert");
    expect(kald).toHaveLength(1);
    expect(kald[0].metode).toBe("POST");
    expect(kald[0].headers.Authorization).toBe(`Basic ${Buffer.from("bruger7:hemmelig-make-noegle").toString("base64")}`);
    expect(kald[0].body).toMatchObject({
      email: "a@x.dk",
      firstname: "Anne",
      lastname: "Hansen",
      zip: "2100",
      list_id: "L99",
      kilde: "dfpriser.dk/el",
      "Pris emne": [EL_PRISER],
    });
  });

  it("en fejl hos Make markeres og giver ikke en overført person", async () => {
    medMake();
    const db = await nyDb();
    const id = await indsaetTilmeldt(db, { email: "f@x.dk" });
    await db.query(`update samtykker set givet = $2 where tilmeldt_id = $1`, [id, EFTER.toISOString()]);
    const { f } = falskFetch(500);
    expect(await overfoerEn(db, id, { klient: nyhedsKlient(f), sov, pauser: [] }, EFTER)).toBe("fejlet");
    const [r] = await db.query<{ o: string | null; fe: string | null }>(`select klaviyo_overfoert as o, klaviyo_fejlet as fe from tilmeldte where id = $1`, [id]);
    expect(r.o).toBeNull();
    expect(r.fe).not.toBeNull();
  });

  it("skift af postnummer sender det nye postnummer til Make", async () => {
    medMake();
    const { f, kald } = falskFetch();
    await postnummerTilKlaviyo({ email: "a@x.dk", postnummer: "8000", overfoert: true }, { klient: nyhedsKlient(f), sov });
    expect(kald).toHaveLength(1);
    expect(kald[0].body).toMatchObject({ email: "a@x.dk", zip: "8000" });
  });

  it("sletning i Make er ikke bygget endnu: intet kald, og den logges til manuel behandling", async () => {
    medMake();
    const { f, kald } = falskFetch();
    const log: string[] = [];
    const gammel = console.error;
    console.error = (...a: unknown[]) => void log.push(a.map(String).join(" "));
    try {
      await sletIKlaviyo({ email: "a@x.dk", postnummer: "2100", overfoert: true }, { klient: nyhedsKlient(f), sov, pauser: [] });
    } finally {
      console.error = gammel;
    }
    expect(kald).toHaveLength(0);
    expect(log.join("\n")).toContain("manuelt i Make");
    expect(log.join("\n")).not.toContain("a@x.dk");
  });
});
